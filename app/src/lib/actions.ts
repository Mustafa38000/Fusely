// User-level actions shared by the toolbar, context menu, keyboard shortcuts and dialogs.

import { api } from "./api";
import { t } from "./i18n";
import { canPause, canResume, isTorrentLink } from "./present";
import { hexEncode } from "./route";
import { useApp } from "./store";
import type { DownloadItem, Settings } from "./types";
import { attempt, toast, useUi } from "./ui";
import { copyText, pickFolder } from "./win";

const items = (ids: string[]) => ids.map((id) => useApp.getState().items[id]).filter(Boolean);

/** Shows these downloads as paused before the engine has stopped them, and returns the items as
 *  they were. Pausing takes a moment, and the button looked as if the click was lost. */
function showPaused(ids: string[]): DownloadItem[] {
  const st = useApp.getState();
  const before: DownloadItem[] = [];
  const next = { ...st.items };
  const progress = { ...st.progress };
  for (const id of ids) {
    const item = next[id];
    if (!item || !canPause(item.status)) continue;
    before.push(item);
    // The live tick can be ahead of the item (it updates 4 times a second, the item only when it
    // changes): keep its bytes, else the paused row showed an older percentage for a moment.
    const live = progress[id];
    next[id] = {
      ...item,
      status: "paused",
      downloaded: live?.downloaded ?? item.downloaded,
      size: live?.size ?? item.size,
    };
    delete progress[id];
  }
  if (before.length) useApp.setState({ items: next, progress });
  return before;
}

function putBack(before: DownloadItem[]) {
  if (!before.length) return;
  const st = useApp.getState();
  const next = { ...st.items };
  for (const item of before) if (next[item.id]?.status === "paused") next[item.id] = item;
  useApp.setState({ items: next });
}

/** A pause the user asked for: shown at once, undone if the engine refuses. */
function pauseNow(ids: string[], call: () => Promise<unknown>) {
  const before = showPaused(ids);
  void call().catch((e) => {
    putBack(before);
    toast(t("Could not pause"), { kind: "error", body: e instanceof Error ? e.message : String(e) });
  });
}

export const actions = {
  resume: (ids: string[]) => {
    const go = items(ids).filter((i) => canResume(i.status) || i.status === "queued").map((i) => i.id);
    if (go.length) void attempt(api.startItems(go), t("Could not resume"));
  },
  pause: (ids: string[]) => {
    const stop = items(ids).filter((i) => canPause(i.status)).map((i) => i.id);
    if (stop.length) pauseNow(stop, () => api.pauseItems(stop));
  },
  toggle: (ids: string[]) => {
    const list = items(ids);
    if (list.some((i) => canPause(i.status))) actions.pause(ids);
    else actions.resume(ids);
  },
  pauseAll: () => {
    const active = Object.values(useApp.getState().items).filter((i) => canPause(i.status)).map((i) => i.id);
    pauseNow(active, () => api.pauseAll());
  },
  /** Starts every paused, failed or not-yet-started download (#224). */
  resumeAll: () => void attempt(api.resumeAll(), t("Could not start downloads")),

  /** Delete honoring settings.general.confirmDelete; items in trash are deleted permanently. */
  requestDelete: (ids: string[], withFiles = false) => {
    if (!ids.length) return;
    const st = useApp.getState();
    const inTrash = st.view.kind === "trash";
    if (st.settings?.general.confirmDelete || withFiles || inTrash) {
      useUi.getState().openDialog({ kind: "delete", ids, trash: inTrash, withFiles });
      return;
    }
    void actions.delete(ids, false, !(st.settings?.general.useTrash ?? true));
  },
  delete: async (ids: string[], deleteFiles: boolean, permanent: boolean) => {
    await attempt(api.deleteItems(ids, deleteFiles, permanent), t("Could not delete"));
    useApp.getState().select([]);
  },
  restore: async (ids: string[]) => {
    const unfinished = items(ids).filter((i) => i.status !== "completed").length;
    try {
      await api.restoreItems(ids);
    } catch (e) {
      toast(t("Could not restore"), { kind: "error", body: e instanceof Error ? e.message : String(e) });
      return;
    }
    toast(ids.length > 1 ? t("{count} downloads restored", { count: ids.length }) : t("Download restored"), {
      kind: "success",
      body: unfinished ? t("Press Resume to continue where it stopped.") : undefined,
      ms: 3500,
    });
  },

  open: (id: string) => void attempt(api.openItem(id), t("Could not open the file")),
  reveal: (id: string) => void attempt(api.revealItem(id), t("Could not open the folder")),
  details: (id: string) => void attempt(api.openDetails(id), t("Could not open details")),
  /** "Download again": each selected download starts over from the beginning. */
  redownload: (ids: string[]) => {
    for (const id of ids) void attempt(api.redownload(id), t("Could not restart the download"));
  },
  copyLinks: async (ids: string[]) => {
    const urls = items(ids).map((i) => i.url);
    if (await copyText(urls.join("\n"))) toast(urls.length > 1 ? t("{count} links copied", { count: urls.length }) : t("Link copied"), { kind: "success", ms: 2200 });
  },
  /** "Move to folder…" (#163): finished files move on disk, not started ones get the folder. */
  moveToFolder: async (ids: string[]) => {
    const first = useApp.getState().items[ids[0]];
    const dir = await pickFolder(first?.saveDir ?? "");
    if (!dir) return;
    const r = await attempt(api.moveToFolder(ids, dir), t("Could not move the downloads"));
    if (!r) return;
    const [moved, kept] = r;
    if (kept) toast(t("{moved} moved, {kept} stayed", { moved, kept }), { body: t("Running and partly downloaded downloads, and torrents, stay in their folder."), ms: 6000 });
    else toast(moved > 1 ? t("{count} downloads moved", { count: moved }) : t("Download moved"), { kind: "success", ms: 2200 });
  },
  moveToQueue: (ids: string[], queueId: string | null) => void attempt(api.assignToQueue(ids, queueId), t("Could not move to queue")),
  moveInQueue: (ids: string[], delta: number) => void attempt(api.moveInQueue(ids, delta), t("Could not reorder")),

  /** Primary activation: open finished files, show details for everything else. */
  activate: (id: string) => {
    const it = useApp.getState().items[id];
    if (!it) return;
    if (it.status === "completed") actions.open(id);
    else actions.details(id);
  },

  addUrl: async (url: string) => {
    if (isTorrentLink(url)) {
      await attempt(api.openWindow("torrent", hexEncode(url.trim())), t("Could not open the torrent"));
      return true;
    }
    return (await attempt(api.addUrl({ url }), t("Could not add the address"))) !== undefined;
  },
  openAddUrl: () => void attempt(api.openWindow("addurl"), t("Could not open Add URL")),
  toggleLimiter: async () => {
    const on = await attempt(api.toggleSpeedLimiter(), t("Could not toggle the speed limiter"));
    if (on !== undefined) toast(on ? t("Speed limiter on") : t("Speed limiter off"), { ms: 1800 });
  },
  toggleMini: () => void attempt(api.toggleMini(), t("Could not open the mini window")),
};

/** Patch settings and apply the result locally (the core also broadcasts settingsChanged). */
export async function patchSettings(patch: DeepPartial<Settings>) {
  const s = await attempt(api.updateSettings(patch), t("Could not save settings"));
  if (s) useApp.getState().applySettings(s);
  return s;
}

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends (infer U)[] ? U[] : T[K] extends object ? DeepPartial<T[K]> : T[K] };
