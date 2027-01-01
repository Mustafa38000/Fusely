/**
 * Background entry (Chromium service worker / Firefox event page).
 * All listeners are registered synchronously at top level.
 */
import { IS_FIREFOX, api } from '../shared/api';
import type { NativeError } from '../shared/correlator';
import type { ActionResult, InternalMessage, PopupState } from '../shared/messages';
import { streamRowCount, visibleMedia } from '../shared/media';
import { PROTOCOL_VERSION } from '../shared/protocol';
import { normalizeSettings } from '../shared/settings';
import { reflectConnection, setTabCount } from './badge';
import { bypass, initChromiumCapture, initFirefoxCapture, lastCapture } from './capture';
import { collectAndSend } from './collect';
import { EXTENSION_VERSION, actionTimeout, detectBrowser, tabInfo, userAgent } from './context';
import { createMenus, handleMenuClick, initMenus, sendSingleLink } from './menus';
import { native } from './native';
import { initRequestTracking } from './requests';
import { clearTab, getTabMedia, initSniffer, onTabMediaChanged } from './sniffer';
import { applyAppSettings, getConnection, getState, markConnected, markFailure, onConnectionChange, updateState } from './state';
import { isAllowedSender } from './sender';
import { downloadMedia, sendVideo, videoOptions } from './video';

declare const __FUSELY_EXTENSION_BUILD__: string;

export { isAllowedSender };

// ---- wiring -------------------------------------------------------------------

native.onResult((ok, err, reply) => {
  if (ok) {
    const app = reply?.app as { version?: string } | undefined;
    markConnected(app?.version);
  } else if (err) {
    markFailure(err);
  }
});
onConnectionChange(reflectConnection);

initRequestTracking();
initSniffer();
// An open popup follows the page: streams arriving while it's open, a navigation clearing the list.
onTabMediaChanged((tabId) => {
  api.runtime.sendMessage({ kind: 'mediaChanged', tabId }).catch(() => {});
});
if (IS_FIREFOX) initFirefoxCapture();
else initChromiumCapture();
initMenus();

// ---- hello / watchdog -----------------------------------------------------------

let installTypeOnce: Promise<string | undefined> | undefined;
/** `management.getSelf()` needs no permission (Chromium and Firefox). */
function installType(): Promise<string | undefined> {
  installTypeOnce ??= Promise.resolve()
    .then(() => api.management?.getSelf?.())
    .then((self) => self?.installType, () => undefined);
  return installTypeOnce;
}

function olderVersion(a: string, b: string): boolean {
  const parse = (v: string) => (v.split('-')[0] ?? '').split('.').map((n) => parseInt(n, 10) || 0);
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d < 0;
  }
  return false;
}

const RELOAD_ATTEMPT = 'fuselyExtensionReloadAttempt';

/** An unpacked extension from an older Fusely: reload from disk so the browser runs the new files. */
async function reloadWhenAppIsNewer(kind: string | undefined, appVersion: string | undefined, attemptKey: string): Promise<boolean> {
  if (IS_FIREFOX || !appVersion || kind !== 'development' || !olderVersion(EXTENSION_VERSION, appVersion)) return false;
  const { [RELOAD_ATTEMPT]: previous } = await api.storage.local.get(RELOAD_ATTEMPT) as
    Record<string, { build: string; at: number } | undefined>;
  if (previous?.build === attemptKey && Date.now() - previous.at < 300_000) return false;
  await api.storage.local.set({ [RELOAD_ATTEMPT]: { build: attemptKey, at: Date.now() } });
  if (native.busy) return false;
  api.runtime.reload();
  return true;
}

async function hello(noLaunch = true, forceSettings = false): Promise<void> {
  const kind = await installType();
  const reply = await native.request(
    { type: 'hello', protocol: PROTOCOL_VERSION, version: EXTENSION_VERSION, browser: detectBrowser(), userAgent: userAgent(), ...(kind ? { installType: kind } : {}) },
    { noLaunch, timeoutMs: noLaunch ? 4000 : 12000 },
  );
  // A browser page the app asked us to open (chrome://extensions and the like): browsers
  // ignore those on a command line, but the tabs API opens them.
  if (reply.openPage) {
    try {
      const opened = api.tabs?.create?.({ url: reply.openPage });
      if (opened && typeof (opened as unknown as Promise<unknown>).catch === 'function') {
        void (opened as unknown as Promise<unknown>).catch(() => {});
      }
    } catch {
      /* no tabs API: nothing we can do */
    }
  }
  // The app is newer than this unpacked extension: reload it before answering with old files.
  if (await reloadWhenAppIsNewer(kind, reply.app?.version, `version:${reply.app?.version ?? ''}`)) return;
  await applyAppSettings(reply.settings, reply.app?.version, forceSettings);
}
let heartbeatRunning = false;

async function reloadUpdatedUnpackedExtension(): Promise<boolean> {
  if (IS_FIREFOX || native.busy || typeof __FUSELY_EXTENSION_BUILD__ === 'undefined'
    || await installType() !== 'development') return false;
  try {
    const result = await fetch(api.runtime.getURL('fusely-build.txt'), { cache: 'no-store' });
    if (!result.ok) return false;
    const build = (await result.text()).trim();
    if (!/^[0-9a-f]{64}$/.test(build) || build === __FUSELY_EXTENSION_BUILD__) return false;
    const { [RELOAD_ATTEMPT]: previous } = await api.storage.local.get(RELOAD_ATTEMPT) as
      Record<string, { build: string; at: number } | undefined>;
    if (native.busy || (previous?.build === build && Date.now() - previous.at < 300_000)) return false;
    await api.storage.local.set({ [RELOAD_ATTEMPT]: { build, at: Date.now() } });
    if (native.busy) {
      await api.storage.local.remove(RELOAD_ATTEMPT);
      return false;
    }
    api.runtime.reload();
    return true;
  } catch {
    // The extension directory can briefly be unavailable while Fusely replaces its files.
    return false;
  }
}

async function helloQuietly(): Promise<void> {
  if (heartbeatRunning) return;
  heartbeatRunning = true;
  try {
    if (!(await reloadUpdatedUnpackedExtension())) await hello();
  } catch (error) {
    const e = error as NativeError;
    console.debug('[prism] hello failed:', e.code, e.message);
  } finally {
    heartbeatRunning = false;
  }
}

api.runtime.onInstalled.addListener(() => {
  void createMenus();
  helloQuietly();
});
api.runtime.onStartup.addListener(() => {
  void createMenus();
  helloQuietly();
});
api.alarms?.create('prism-watchdog', { periodInMinutes: 1 });
api.alarms?.onAlarm.addListener((a) => {
  if (a.name === 'prism-watchdog') helloQuietly();
});
// Worker (re)start: open the port right away so the first capture is warm.
helloQuietly();
// Settings reach a page at hello, which the watchdog does once a minute. Ask again when the user
// comes back to a tab, so a switch in the app (the video button's look) shows without the wait.
let lastTabHello = 0;
function helloOnFocus(): void {
  if (Date.now() - lastTabHello < 10_000) return;
  lastTabHello = Date.now();
  helloQuietly();
}
api.tabs?.onActivated?.addListener(helloOnFocus);
// Coming back from the Fusely window: pick up a switch made there at once.
api.windows?.onFocusChanged?.addListener(helloOnFocus);

// ---- internal messages ------------------------------------------------------------

async function handle(msg: InternalMessage, sender: chrome.runtime.MessageSender): Promise<unknown> {
  switch (msg.kind) {
    case 'bypass':
      bypass.record(msg.url, Date.now());
      return { ok: true };
    case 'videoOptions':
      return videoOptions(msg, sender.tab);
    case 'videoDownload':
      await sendVideo(msg.pageUrl, msg.title, msg.option, sender.tab);
      return { ok: true } satisfies ActionResult;
    case 'popupState': {
      const [state, media, tab] = await Promise.all([getState(), getTabMedia(msg.tabId), tabInfo(msg.tabId)]);
      const visible = visibleMedia(media);
      setTabCount(msg.tabId, streamRowCount(media));
      return { connection: getConnection(), media: visible, state, ...(tab?.url ? { tabUrl: tab.url } : {}) } satisfies PopupState;
    }
    case 'refreshStatus':
      try {
        const r = await native.request({ type: 'status' }, { noLaunch: true, timeoutMs: 2500 });
        markConnected(r.app?.version);
        // Also refresh settings in the background.
        helloQuietly();
      } catch {
        /* state already updated by onResult */
      }
      return getConnection();
    case 'downloadMedia':
      await downloadMedia(msg.tabId, msg.key);
      return { ok: true } satisfies ActionResult;
    case 'clearMedia':
      clearTab(msg.tabId);
      return { ok: true } satisfies ActionResult;
    case 'collect': {
      const count = await collectAndSend(msg.tabId, msg.mode, msg.frameId);
      return { ok: true, count } satisfies ActionResult;
    }
    case 'setPaused':
      await updateState({ paused: msg.paused });
      return { ok: true };
    case 'openApp':
      await native.request({ type: 'open', page: msg.page ?? 'main' }, { timeoutMs: 12000 });
      return { ok: true };
    case 'syncSettings':
      await hello(false, true);
      return { ok: true, state: await getState() };
    case 'saveSettings':
      await updateState({ settings: normalizeSettings(msg.settings), settingsSource: 'local' });
      return { ok: true, state: await getState() };
    default:
      return { ok: false, error: 'unknown message' };
  }
}

api.runtime.onMessage.addListener((msg: InternalMessage, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object' || !('kind' in msg)) return false;
  // Our own broadcast to the popup (Firefox delivers it to the background page too).
  if ((msg as { kind?: string }).kind === 'mediaChanged') return false;
  if (!isAllowedSender(msg.kind, sender, api.runtime.id, api.runtime.getURL(''))) {
    sendResponse({ ok: false, error: 'unauthorized sender' } satisfies ActionResult);
    return false;
  }
  handle(msg, sender).then(
    (r) => sendResponse(r),
    (e: Error & { code?: string }) => sendResponse({ ok: false, error: e.message, code: e.code } satisfies ActionResult & { code?: string }),
  );
  return true;
});

// ---- debugging / e2e hooks (service worker global) ------------------------------------
Object.assign(globalThis, {
  __prism: {
    native,
    lastCapture,
    bypass,
    getConnection,
    getTabMedia,
    collectAndSend,
    sendSingleLink,
    handleMenuClick,
    hello,
    actionTimeout,
  },
});
