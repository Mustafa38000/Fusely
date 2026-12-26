import { useEffect, useState } from "react";
import { create } from "zustand";
import { Icon } from "../design/icons";
import { Modal } from "../components/Modal";
import { api, inTauri, onAppEvent, type UpdateInfo, type UpdateState as AutoUpdate } from "../lib/api";
import { t } from "../lib/i18n";
import { openUrl } from "../lib/links";
import { useApp } from "../lib/store";
import { versionNewer } from "../lib/version";
import { scheduleUpdateChecks, windowEnv } from "../lib/update-schedule";
import "./update.css";

interface UpdateState {
  info: UpdateInfo | null;
  later: string | null;
  phase: "idle" | "checking" | "downloading" | "installing";
  progress: number;
  dialog: "available" | "confirm" | "error" | null;
  checked: boolean;
  error: string;
  /** What the updater does by itself: it checks every hour, downloads, and installs when no
   *  download is running. */
  auto: AutoUpdate | null;
  justUpdated: boolean;
}
const useUpdate = create<UpdateState>(() => ({
  info: null, later: null, phase: "idle", progress: 0, dialog: null, checked: false, error: "",
  auto: null, justUpdated: false,
}));
const LATER_KEY = "prism.updateLater";
let lastCheckAt = Date.now();
function postpone(version: string) {
  useUpdate.setState({ later: version });
  void api.appRunId().then(run => localStorage.setItem(LATER_KEY, JSON.stringify({ run, version }))).catch(() => {});
}

export async function checkForUpdates(manual = false): Promise<void> {
  if (useUpdate.getState().phase !== "idle") return;
  lastCheckAt = Date.now();
  useUpdate.setState({ phase: "checking", dialog: null, error: "" });
  try {
    const info = await api.checkUpdate();
    // Never offer a version that is not newer than the one running: an auto-update that already
    // installed it must not keep asking for it.
    const appVersion = useApp.getState().version;
    const effective = info && appVersion && !versionNewer(info.version, appVersion) ? null : info;
    useUpdate.setState({ info: effective, checked: true, ...(manual ? { later: null } : {}) });
    if (manual) { try { localStorage.removeItem(LATER_KEY); } catch { /* optional */ } }
  } catch (error) {
    if (manual) useUpdate.setState({ dialog: "error", error: String(error), checked: false });
  } finally {
    useUpdate.setState({ phase: "idle" });
  }
}
function offer() {
  const { info, phase } = useUpdate.getState();
  if (!info || phase !== "idle") return;
  if (!info.canInstall) { void openUrl("https://fusors.top"); return; }
  useUpdate.setState({ dialog: "confirm" });
}
async function install() {
  if (useUpdate.getState().phase !== "idle" || !useUpdate.getState().info?.canInstall) return;
  useUpdate.setState({ phase: "downloading", progress: 0, error: "" });
  let off: (() => void) | undefined;
  try {
    off = await onAppEvent<[number, number | null]>("update-progress", ([got, total]) => {
      useUpdate.setState({ progress: total ? Math.min(1, got / total) : 0, phase: total && got >= total ? "installing" : "downloading" });
    });
    await api.installUpdate();
    useUpdate.setState({ phase: "idle", dialog: null });
  } catch (error) {
    useUpdate.setState({ phase: "idle", dialog: "error", error: String(error) });
  } finally { off?.(); }
}

export function AboutUpdates({ children }: { children?: import("react").ReactNode } = {}) {
  const { info, phase, checked, error } = useUpdate();
  const busy = phase !== "idle";
  return <section className="fusely-updates" aria-label={t("Updates")}>
    <div className="fu-title"><Icon name="download" size={17} />{t("Updates")}</div>
    <div role="status">{phase === "checking" ? t("Checking for updates…") : error ? t("The last attempt failed. Please try again.") :
      info ? t("Fusely {version} is ready.", { version: info.version }) : checked ? t("Fusely is up to date") : t("Fusely checks for updates every hour and installs them by itself.")}</div>
    {children}
    <div className="fu-actions">
      <button type="button" className="btn fu-check" disabled={busy} onClick={() => void checkForUpdates(true)}>{t("Check for updates")}</button>
      {info && <button type="button" className="btn fu-primary" disabled={busy} onClick={offer}>{info.canInstall ? t("Update now") : t("Get the update")}</button>}
    </div>
  </section>;
}

let prompted = "";
export function UpdateBanner() {
  const enabled = useApp(s => s.settings?.general.checkUpdates ?? true);
  const { info, later, phase, progress, dialog, error, auto, justUpdated } = useUpdate();
  const [updatedSeen, setUpdatedSeen] = useState(false);
  // The updater works by itself: show what it is doing, and that a silent update happened.
  useEffect(() => {
    if (!inTauri) return;
    let live = true;
    const read = () => void api.updateState().then((s) => {
      if (!live) return;
      useUpdate.setState({ auto: s.phase ? s : null, justUpdated: s.justUpdated });
    }, () => undefined);
    read();
    const timer = setInterval(read, 15000);
    let off: (() => void) | undefined;
    void onAppEvent<AutoUpdate>("update-state", (s) => {
      if (live) useUpdate.setState({ auto: s.phase ? s : null });
    }).then((remove) => { off = remove; });
    return () => { live = false; clearInterval(timer); off?.(); };
  }, []);
  useEffect(() => {
    if (!inTauri) {
      if (enabled) return scheduleUpdateChecks(() => void checkForUpdates(), () => lastCheckAt, windowEnv);
      return;
    }
    let live = true;
    let received = false;
    void api.appRunId().then(run => {
      const saved = JSON.parse(localStorage.getItem(LATER_KEY) ?? "null");
      if (live && saved?.run === run && saved.version && !useUpdate.getState().checked) useUpdate.setState({ later: saved.version });
    }).catch(() => {});
    const remove = onAppEvent<UpdateInfo | null>("app-update-result", result => {
      received = true;
      const appVersion = useApp.getState().version;
      const effective = result && appVersion && !versionNewer(result.version, appVersion) ? null : result;
      if (live && !useUpdate.getState().dialog) useUpdate.setState({ info: effective, checked: true, error: "" });
    });
    void remove.then(() => api.availableUpdate()).then(result => {
      const appVersion = useApp.getState().version;
      const effective = result && appVersion && !versionNewer(result.version, appVersion) ? null : result;
      if (live && !received && !useUpdate.getState().checked) useUpdate.setState({ info: effective });
    }).catch(() => {});
    return () => { live = false; void remove.then(off => off()).catch(() => {}); };
  }, [enabled]);
  const busy = phase === "downloading" || phase === "installing";
  useEffect(() => {
    // The updater downloads and installs this version by itself: no dialog to answer.
    if (!info || phase !== "idle" || later === info.version || dialog || prompted === info.version || auto?.phase) return;
    const prompt = () => {
      if (document.hidden || !document.hasFocus() || prompted === info.version) return;
      prompted = info.version;
      useUpdate.setState({ dialog: "available" });
    };
    prompt();
    window.addEventListener("focus", prompt);
    document.addEventListener("visibilitychange", prompt);
    return () => {
      window.removeEventListener("focus", prompt);
      document.removeEventListener("visibilitychange", prompt);
    };
  }, [info, phase, later, dialog, auto]);
  const available = dialog === "available" && !!info;
  const failed = dialog === "error";
  const close = () => { if (available) postpone(info.version); if (!busy) useUpdate.setState({ dialog: null }); };
  const autoState = auto && auto.phase && auto.phase !== "idle" ? auto : null;
  return <>
    {justUpdated && !updatedSeen && useApp.getState().version && <div className="fu-banner fu-banner--done">
      <Icon name="status-completed" size={16}/><b>{t("Fusely was updated to {version}.", { version: useApp.getState().version })}</b>
      <button type="button" className="tb-btn" aria-label={t("Close")} onClick={() => setUpdatedSeen(true)}><Icon name="close" size={15}/></button>
    </div>}
    {autoState && <div className="fu-banner fu-banner--auto" role="status">
      <Icon name="download" size={16}/><b>{autoState.phase === "installing"
        ? t("Installing Fusely {version}…", { version: autoState.version })
        : autoState.phase === "ready"
          ? t("Fusely {version} is downloaded. It installs as soon as no download is running.", { version: autoState.version })
          : t("Downloading Fusely {version} in the background ({percent}%).", { version: autoState.version, percent: autoState.total ? Math.round(autoState.received / autoState.total * 100) : 0 })}</b>
    </div>}
    {info && later !== info.version && <div className="fu-banner">
      <Icon name="download" size={16}/><b>{t("Fusely {version} is ready.", { version: info.version })}</b>
      <button type="button" className="btn btn--sm fu-primary" disabled={phase !== "idle"} onClick={offer}>{info.canInstall ? t("Update now") : t("Get the update")}</button>
      <button type="button" className="tb-btn" aria-label={t("Remind me later")} onClick={() => postpone(info.version)}><Icon name="close" size={15}/></button>
    </div>}
    <Modal open={available} width={360} className="fu-dialog" title={t("Updates")} onClose={close}
      footer={<>
        <button type="button" className="btn fu-check" onClick={close}>{t("Remind me later")}</button>
        <button type="button" className="btn fu-primary" onClick={() => { if (!info?.canInstall) close(); offer(); }}>{info?.canInstall ? t("Update now") : t("Get the update")}</button>
      </>}>
      <p>{t("Fusely {version} is ready.", {version: info?.version ?? ""})}</p>
    </Modal>
    <Modal open={!!dialog && !available} className="fu-dialog" onClose={close} width={430}
      title={failed ? t("Update unsuccessful") : busy ? t("Updating Fusely") : t("Close Fusely and update?")}
      footer={busy ? undefined : <>
        <button type="button" className="btn fu-check" onClick={close}>{failed ? t("Close") : t("Cancel")}</button>
        <button type="button" className="btn fu-primary" onClick={() => failed ? void checkForUpdates(true) : void install()}>
          {failed ? t("Check again") : t("Close Fusely and update")}
        </button></>}>
      {failed ? <p role="alert">{error}</p> : busy ?
        <div role="status"><b>{phase === "installing" ? t("Verifying the installer…") : t("Downloading Fusely {version}. {percent}%", {version: info?.version ?? "", percent: Math.round(progress * 100)})}</b>
        <progress max={1} value={progress} /></div> :
        <p>{t("Fusely will download and verify version {version}, save your download progress, then close to let setup continue.", { version: info?.version ?? "" })}</p>}
    </Modal>
  </>;
}
