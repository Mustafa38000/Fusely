import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { Icon } from "../design/icons";
import { api, type BrowserIntegration, type IntegrationStatus } from "../lib/api";
import { t } from "../lib/i18n";
import { useApp } from "../lib/store";
import { toast } from "../lib/ui";
import { copyText } from "../lib/win";

/** Browsers the guide offers, in display order (ids match `prism_native_host::Browser::id`). */
const ORDER = ["chrome", "edge", "brave", "opera", "vivaldi", "helium", "thorium", "chromium", "firefox", "zen", "waterfox"] as const;
const SHORT: Record<string, string> = {
  chrome: "Chrome",
  edge: "Edge",
  brave: "Brave",
  opera: "Opera",
  vivaldi: "Vivaldi",
  helium: "Helium",
  thorium: "Thorium",
  chromium: "Chromium",
  firefox: "Firefox",
  zen: "Zen",
  waterfox: "Waterfox",
};
const PAGE: Record<string, string> = {
  chrome: "chrome://extensions",
  edge: "edge://extensions",
  brave: "brave://extensions",
  opera: "opera://extensions",
  vivaldi: "vivaldi://extensions",
  helium: "chrome://extensions",
  thorium: "chrome://extensions",
  chromium: "chrome://extensions",
  firefox: "about:debugging#/runtime/this-firefox",
  zen: "about:debugging#/runtime/this-firefox",
  waterfox: "about:debugging#/runtime/this-firefox",
};
/** Firefox-based browsers: Firefox's extension, from Firefox Add-ons. */
const FIREFOX_FAMILY = ["firefox", "zen", "waterfox"];

const OS: "windows" | "mac" | "linux" = /Mac/i.test(navigator.userAgent) ? "mac" : /Linux/i.test(navigator.userAgent) ? "linux" : "windows";

/** Polls the integration status while mounted; `connected` turns true when the extension says hello. */
export function useExtensionStatus(intervalMs = 2000) {
  const [status, setStatus] = useState<IntegrationStatus | null>(null);
  useEffect(() => {
    let alive = true;
    const tick = () =>
      void api.integrationStatus().then(
        (s) => alive && setStatus(s),
        () => undefined,
      );
    tick();
    const timer = window.setInterval(tick, intervalMs);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [intervalMs]);
  return { status, connected: !!status?.extensionConnected };
}

function pickDefault(browsers: BrowserIntegration[]): string {
  const installed = ORDER.filter((id) => browsers.some((b) => b.browser === id && b.installed && b.supported !== false));
  return installed[0] ?? "chrome";
}

export function BrowserConnect({ status, connected, hideOwnStatus }: { status: IntegrationStatus | null; connected: boolean; hideOwnStatus?: boolean }) {
  const browsers = useMemo(() => {
    const installed = status?.browsers ?? [];
    const shown = ORDER.filter((id) => installed.some((b) => b.browser === id && b.installed && b.supported !== false));
    return shown.length ? shown : ["chrome", "edge", "firefox"];
  }, [status]);
  const [browser, setBrowser] = useState<string | null>(null);
  const current = browser ?? pickDefault(status?.browsers ?? []);
  const firefox = FIREFOX_FAMILY.includes(current);
  const [folder, setFolder] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setFolder(null);
    void api.extensionFolder(firefox).then((path) => { if (active) setFolder(path); }, () => {});
    return () => { active = false; };
  }, [firefox]);

  const address = PAGE[current];
  const browserName = SHORT[current] ?? current;
  const extensionPath = folder && firefox ? `${folder}${OS === "windows" ? "\\" : "/"}manifest.json` : folder;
  // Opens the browser straight on its extensions page. The browser ignores these pages on a
  // command line, so the extension opens the tab when it is connected; before the extension is
  // installed the address is copied instead, so the user can paste it.
  const openPage = async () => {
    try {
      await api.openBrowser(current, connected ? address : null);
      if (!connected) {
        const copied = await copyText(address);
        toast(copied ? t("Address copied") : t("Type {address}", { address }), {
          kind: copied ? "success" : undefined,
          body: t("Open {browser} and paste the address into its address bar.", { browser: browserName }),
        });
      }
    } catch {
      const copied = await copyText(address);
      toast(copied ? t("Address copied") : t("Type {address}", { address }), {
        kind: copied ? "success" : undefined,
        body: t("Open {browser} and paste the address into its address bar.", { browser: browserName }),
      });
    }
  };
  const copyExtension = async () => {
    if (extensionPath && await copyText(extensionPath)) toast(t("Extension path copied"), { kind: "success" });
  };

  return (
    <div className="bconnect">
      <div className="bconnect__pick" role="radiogroup" aria-label={t("Your browser")}>
        {browsers.map((id) => (
          <button key={id} type="button" role="radio" aria-checked={id === current} className={`bchip${id === current ? " on" : ""}`} onClick={() => setBrowser(id)}>
            <Icon name="browser" size={14} /> {SHORT[id] ?? id}
          </button>
        ))}
      </div>
      <ol className="bsteps">
        <li className="bstep">
          <span className="bstep__n">1</span>
          <div className="bstep__txt">
            <div className="bstep__t">{firefox ? t("Open the add-ons debugging page") : t("Open the extensions page")}</div>
            <p className="bstep__d"><code className="selectable">{address}</code></p>
          </div>
          <button type="button" className="btn btn--sm" onClick={() => void openPage()}>
            <Icon name="browser" size={14} /> {t("Open extensions page")}
          </button>
        </li>
        <li className="bstep">
          <span className="bstep__n">2</span>
          <div className="bstep__txt">
            <div className="bstep__t">{t("Load the Fusely extension")}</div>
            <p className="bstep__d">
              {firefox
                ? t("Choose Load Temporary Add-on and select the bundled manifest.json. Firefox unloads temporary add-ons when it restarts.")
                : t("Turn on Developer mode, click Load unpacked, and select the bundled Chromium folder.")}
            </p>
            {extensionPath && <code className="selectable">{extensionPath}</code>}
          </div>
          <button type="button" disabled={!extensionPath} className="btn btn--sm" onClick={() => void copyExtension()}>
            <Icon name="copy" size={14} /> {t("Copy path")}
          </button>
        </li>
      </ol>
      {(!hideOwnStatus || !connected) && (
        <div className={`bstatus${connected ? " bstatus--ok" : ""}`} role="status">
          {connected ? <Icon name="check" size={16} /> : <span className="bstatus__spin" aria-hidden="true" />}
          <b>{connected ? t("Extension connected") : t("Waiting for the extension…")}</b>
        </div>
      )}
    </div>
  );
}

const DISMISS_KEY = "prism.connectBanner.dismissed";
const OUTDATED_DISMISS_KEY = "prism.extensionOutdatedDismissed";

/**
 * Slim reminder above the download list until the extension has ever connected (for people who
 * skipped the onboarding step). Dismissable; the sidebar keeps a "Browser not connected" entry.
 */
export function ConnectBanner({ onOpen }: { onOpen: () => void }) {
  const { status } = useExtensionStatus(15_000);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === "1";
    } catch {
      return false;
    }
  });
  // An extension older than the app: after an update the browser keeps running the old files
  // of an unpacked extension until it is reloaded. Hidden per version pair once dismissed.
  const outdatedKey = status?.extensionOutdated ? `${status.extensionVersion}>${status.appVersion}` : "";
  const [outdatedDismissed, setOutdatedDismissed] = useState<string | null>(() => {
    try {
      return localStorage.getItem(OUTDATED_DISMISS_KEY);
    } catch {
      return null;
    }
  });
  const onboarded = useApp((st) => st.settings?.onboardingDone ?? true);
  const outdated = !!outdatedKey && outdatedDismissed !== outdatedKey;
  const show = outdated || (onboarded && !!status && !status.lastSeen && !dismissed);
  const dismiss = () => {
    if (outdated) {
      setOutdatedDismissed(outdatedKey);
      try {
        localStorage.setItem(OUTDATED_DISMISS_KEY, outdatedKey);
      } catch {
        /* private storage unavailable: hide for this session only */
      }
      return;
    }
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* private storage unavailable: hide for this session only */
    }
  };
  // Always rendered: the slot is a fixed row of the main grid (empty when hidden).
  return (
    <div className="cbanner-slot">
      <AnimatePresence initial={false}>
        {show && (
          <motion.div
            className="cbanner"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="cbanner__inner">
              <span className="cbanner__icon">
                <Icon name="browser" size={16} />
              </span>
              <span className="cbanner__txt">
                <b>{outdated ? t("Your browser still runs an older Fusely extension") : t("Browser integration")}</b>
              </span>
              <button type="button" className="btn btn--primary btn--sm" onClick={onOpen}>
                {outdated ? t("Show how") : t("Connect browser")}
              </button>
              <button type="button" className="tb-btn" aria-label={t("Hide this reminder")} data-tip={t("Hide")} onClick={dismiss}>
                <Icon name="close" size={14} />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
