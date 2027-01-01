import { useEffect, useState, type ReactNode } from "react";
import { create } from "zustand";
import { Icon } from "../design/icons";
import { api, inTauri, onAppEvent, type UpdateInfo, type UpdateState as AutoUpdate } from "../lib/api";
import { t } from "../lib/i18n";
import { useApp } from "../lib/store";
import { versionNewer } from "../lib/version";
import { scheduleUpdateChecks, windowEnv } from "../lib/update-schedule";
import "./update.css";

interface UpdateStore {
  info: UpdateInfo | null;
  /** A manual "Check for updates" runs. */
  checking: boolean;
  checked: boolean;
  error: string;
  /** What the updater does by itself: downloads, then installs while no download is running. */
  auto: AutoUpdate | null;
  justUpdated: boolean;
}
const useUpdate = create<UpdateStore>(() => ({
  info: null, checking: false, checked: false, error: "", auto: null, justUpdated: false,
}));
let lastCheckAt = Date.now();

function liveAuto(state: AutoUpdate | null): AutoUpdate | null {
  return state && state.phase && state.phase !== "idle" ? state : null;
}

function readState() {
  if (!inTauri) return;
  void api.updateState().then((s) => {
    useUpdate.setState((st) => ({
      auto: liveAuto(s),
      // The "was updated" note is returned once; keep it until the user closes the banner.
      justUpdated: st.justUpdated || s.justUpdated,
    }));
  }, () => undefined);
}

export async function checkForUpdates(manual = false): Promise<void> {
  if (useUpdate.getState().checking) return;
  lastCheckAt = Date.now();
  useUpdate.setState({ checking: true, error: "" });
  try {
    const info = await api.checkUpdate();
    // Never offer a version that is not newer than the one running.
    const appVersion = useApp.getState().version;
    const effective = info && appVersion && !versionNewer(info.version, appVersion) ? null : info;
    useUpdate.setState({ info: effective, checked: true });
    // The app starts the download at once; read the state a moment later to show progress.
    readState();
    window.setTimeout(readState, 700);
  } catch (error) {
    if (manual) useUpdate.setState({ error: String(error), checked: false });
  } finally {
    useUpdate.setState({ checking: false });
  }
}

function StatusLine({ text }: { text: string }) {
  return <div role="status">{text}</div>;
}

export function AboutUpdates({ children }: { children?: ReactNode } = {}) {
  const { info, checking, checked, error, auto } = useUpdate();
  const state = liveAuto(auto);
  const version = state?.version || info?.version || "";
  const percent = state?.total ? Math.min(100, Math.round((state.received / state.total) * 100)) : 0;
  const busy = checking || !!state;
  const text = checking
    ? t("Checking for updates…")
    : state?.phase === "downloading"
      ? t("Downloading Fusely {version} in the background ({percent}%).", { version, percent })
      : state?.phase === "ready"
        ? t("Fusely {version} is downloaded. It installs as soon as no download is running.", { version })
        : state?.phase === "installing"
          ? t("Installing Fusely {version}…", { version })
          : error
            ? t("The last attempt failed. Please try again.")
            : info
              ? t("Fusely {version} is ready.", { version: info.version })
              : checked
                ? t("Fusely is up to date")
                : t("Fusely checks for updates every hour and installs them by itself.");
  return (
    <section className="fusely-updates" aria-label={t("Updates")}>
      <div className="fu-title">
        <Icon name="download" size={17} />
        {t("Updates")}
      </div>
      <StatusLine text={text} />
      {state?.phase === "downloading" && (
        <progress max={1} value={state.total ? state.received / state.total : 0} aria-label={t("Progress")} />
      )}
      {children}
      <div className="fu-actions">
        <button type="button" className="btn fu-check" disabled={busy} onClick={() => void checkForUpdates(true)}>
          {t("Check for updates")}
        </button>
      </div>
    </section>
  );
}

export function UpdateBanner() {
  const enabled = useApp((s) => s.settings?.general.checkUpdates ?? true);
  const { auto, justUpdated } = useUpdate();
  const [updatedSeen, setUpdatedSeen] = useState(false);
  // The updater works by itself: show what it is doing, and that a silent update happened.
  useEffect(() => {
    if (!inTauri) return;
    readState();
    const timer = setInterval(readState, 15000);
    let off: (() => void) | undefined;
    void onAppEvent<AutoUpdate>("update-state", (s) => {
      useUpdate.setState((st) => ({
        auto: liveAuto(s),
        justUpdated: st.justUpdated || s.justUpdated,
      }));
    }).then((remove) => {
      off = remove;
    });
    return () => {
      clearInterval(timer);
      off?.();
    };
  }, []);
  useEffect(() => {
    if (!inTauri) {
      if (enabled) return scheduleUpdateChecks(() => void checkForUpdates(), () => lastCheckAt, windowEnv);
      return;
    }
    let live = true;
    const remove = onAppEvent<UpdateInfo | null>("app-update-result", (result) => {
      const appVersion = useApp.getState().version;
      const effective = result && appVersion && !versionNewer(result.version, appVersion) ? null : result;
      if (live) useUpdate.setState({ info: effective, checked: true, error: "" });
    });
    void remove
      .then(() => api.availableUpdate())
      .then((result) => {
        const appVersion = useApp.getState().version;
        const effective = result && appVersion && !versionNewer(result.version, appVersion) ? null : result;
        if (live && effective) useUpdate.setState({ info: effective });
      })
      .catch(() => {});
    return () => {
      live = false;
      void remove.then((off) => off()).catch(() => {});
    };
  }, [enabled]);
  const state = liveAuto(auto);
  const percent = state?.total ? Math.min(100, Math.round((state.received / state.total) * 100)) : 0;
  return (
    <>
      {justUpdated && !updatedSeen && useApp.getState().version && (
        <div className="fu-banner fu-banner--done">
          <Icon name="status-completed" size={16} />
          <b>{t("Fusely was updated to {version}.", { version: useApp.getState().version })}</b>
          <button type="button" className="tb-btn" aria-label={t("Close")} onClick={() => setUpdatedSeen(true)}>
            <Icon name="close" size={15} />
          </button>
        </div>
      )}
      {state && (
        <div className="fu-banner fu-banner--auto" role="status">
          <Icon name="download" size={16} />
          <b>
            {state.phase === "installing"
              ? t("Installing Fusely {version}…", { version: state.version })
              : state.phase === "ready"
                ? t("Fusely {version} is downloaded. It installs as soon as no download is running.", { version: state.version })
                : t("Downloading Fusely {version} in the background ({percent}%).", { version: state.version, percent })}
          </b>
          {state.phase === "downloading" && (
            <progress max={1} value={state.total ? state.received / state.total : 0} aria-label={t("Progress")} />
          )}
        </div>
      )}
    </>
  );
}
