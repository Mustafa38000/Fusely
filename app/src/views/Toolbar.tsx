import { useEffect, useMemo, useRef, useState } from "react";
import { IconButton } from "../components/IconButton";
import { openMenuAt } from "../components/MenuHost";
import { Icon, type IconName } from "../design/icons";
import { actions } from "../lib/actions";
import { api } from "../lib/api";
import { formatBytes } from "../lib/format";
import { t, tk } from "../lib/i18n";
import { canPause, canResume, displayName } from "../lib/present";
import { useApp } from "../lib/store";
import { attempt, type MenuEntry, useUi } from "../lib/ui";

type MenuItem = Extract<MenuEntry, { label: string }>;
import { win } from "../lib/win";
import { IS_WINDOWS, keyLabel } from "../lib/platform";

/** Toolbar buttons Settings › Appearance can hide (#224, #222); Add URL, Resume, Pause and Delete
 *  always stay. */
export const TOOLBAR_TOOLS = [
  ["start-all", tk("Start all"), "start-all"],
  ["stop-all", tk("Stop all"), "stop-all"],
  ["remove-completed", tk("Remove completed from the list"), "delete-completed"],
  ["queue", tk("Start and stop queue"), "start-queue"],
  ["scheduler", tk("Scheduler"), "scheduler"],
  ["grabber", tk("Site grabber"), "grabber"],
  ["batch", tk("Batch download"), "batch"],
  ["limiter", tk("Speed limit"), "speed-limiter"],
  ["mini", tk("Mini window"), "mini-mode"],
] as const satisfies readonly (readonly [string, string, IconName])[];
export type ToolbarTool = (typeof TOOLBAR_TOOLS)[number][0];

export function Toolbar() {
  const selection = useApp((s) => s.selection);
  const items = useApp((s) => s.items);
  const sel = useMemo(() => selection.map((id) => items[id]).filter(Boolean), [items, selection]);
  const view = useApp((s) => s.view);
  const queues = useApp((s) => s.queues);
  const limiter = useApp((s) => s.settings?.downloads.speedLimiterEnabled ?? false);
  const limit = useApp((s) => s.settings?.downloads.speedLimit ?? 0);
  const noTray = useApp((s) => s.settings?.general.hideTrayIcon ?? false);
  const hiddenTools = useApp((s) => s.settings?.appearance.hiddenTools);
  const compact = useApp((s) => s.settings?.appearance.compactView ?? false);
  const { hasFinished, hasStartable, hasStoppable } = useMemo(() => {
    let hasFinished = false, hasStartable = false, hasStoppable = false;
    for (const i of Object.values(items)) {
      hasFinished ||= !i.trashed && i.status === "completed";
      hasStartable ||= !i.trashed && (i.status === "paused" || i.status === "failed" || i.status === "idle");
      hasStoppable ||= canPause(i.status);
      if (hasFinished && hasStartable && hasStoppable) break;
    }
    return { hasFinished, hasStartable, hasStoppable };
  }, [items]);
  const ui = useUi.getState;

  const queue = queues.find((q) => q.id === (view.kind === "queue" ? view.id : "main")) ?? queues[0];
  const anyResumable = sel.some((i) => canResume(i.status) || i.status === "queued");
  const anyPausable = sel.some((i) => canPause(i.status));
  // Buttons hidden in Settings › Appearance › Toolbar buttons (#224).
  const hidden = new Set(hiddenTools ?? []);
  const show = (id: ToolbarTool) => !hidden.has(id);
  const limitLabel = limiter ? t("Speed limiter on · {limit}", { limit: `${formatBytes(limit)}/s` }) : t("Speed limiter off");
  const toolbarActions: Record<ToolbarTool, MenuItem[]> = {
    "start-all": [{ label: t("Start all"), icon: "start-all", disabled: !hasStartable, onSelect: actions.resumeAll }],
    "stop-all": [{ label: t("Stop all"), icon: "stop-all", disabled: !hasStoppable, onSelect: actions.pauseAll }],
    "remove-completed": [{ label: t("Remove completed from the list"), icon: "delete-completed", disabled: !hasFinished, onSelect: () => void attempt(api.removeCompleted(), t("Could not remove completed downloads")) }],
    queue: [
      { label: queue ? t("Start {name}", { name: displayName(queue.name) }) : t("Start queue"), icon: "start-queue", disabled: !queue || queue.running, onSelect: () => { if (queue) void attempt(api.startQueue(queue.id)); } },
      { label: queue ? t("Stop {name}", { name: displayName(queue.name) }) : t("Stop queue"), icon: "stop-queue", disabled: !queue || !queue.running, onSelect: () => { if (queue) void attempt(api.stopQueue(queue.id)); } },
    ],
    scheduler: [{ label: t("Scheduler"), icon: "scheduler", onSelect: () => ui().openSheet({ kind: "scheduler", queueId: queue?.id }) }],
    grabber: [{ label: t("Site grabber"), icon: "grabber", onSelect: () => ui().openSheet({ kind: "grabber" }) }],
    batch: [{ label: t("Batch download"), icon: "batch", onSelect: () => ui().openDialog({ kind: "batch" }) }],
    limiter: [{ label: limitLabel, icon: "speed-limiter", checked: limiter, onSelect: () => void actions.toggleLimiter() }],
    mini: [{ label: t("Mini window"), icon: "mini-mode", onSelect: actions.toggleMini }],
  };
  const extra = TOOLBAR_TOOLS.flatMap(([id]) => show(id) ? toolbarActions[id] : []);

  return (
    <header className="toolbar" data-tauri-drag-region role="toolbar" aria-label={t("Download actions")}>
      <div className="toolbar__tools" data-tauri-drag-region>
        <button type="button" className="btn btn--primary" onClick={actions.openAddUrl} data-tip={t("Add a download address")} data-kbd="Ctrl N">
          <Icon name="plus" size={16} strokeWidth={2} />
          {t("Add URL")}
        </button>
        <IconButton icon="resume" label={t("Resume")} kbd="Space" disabled={!anyResumable} onClick={() => actions.resume(selection)} />
        <IconButton icon="pause" label={t("Pause")} kbd="Space" disabled={!anyPausable} onClick={() => actions.pause(selection)} />
        <IconButton icon="delete" label={t("Delete")} kbd="Del" disabled={!selection.length} onClick={() => actions.requestDelete(selection)} />
        {extra.length > 0 && (
          <>
            <span className="tb-sep toolbar__separator" />
            <div className="toolbar__extra" data-tauri-drag-region>
              {extra.map((item) => (
                <IconButton key={item.label} icon={item.icon ?? "more"} label={item.label ?? ""} disabled={item.disabled} pressed={item.checked} onClick={item.onSelect} />
              ))}
            </div>
            <IconButton icon="more" className="toolbar__overflow" label={t("More actions")} onClick={(e) => openMenuAt(e.currentTarget, extra)} />
          </>
        )}
      </div>
      <span className="spacer" data-tauri-drag-region />
      <SearchBox />
      {/* Without a tray icon its Quit is gone, so the window has one (#60). */}
      {!IS_WINDOWS && noTray && <IconButton icon="power" label={t("Quit Fusely")} onClick={() => void api.quit()} />}
      {/* Settings is the gear at the bottom of the sidebar; without the sidebar it's here. */}
      {compact && <IconButton icon="options" label={t("Settings")} kbd="Ctrl ," onClick={() => ui().openSheet({ kind: "settings" })} />}
      <Caption />
    </header>
  );
}

function SearchBox() {
  const search = useApp((s) => s.search);
  const focusTick = useUi((s) => s.searchFocus);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusTick) {
      ref.current?.focus();
      ref.current?.select();
    }
  }, [focusTick]);
  return (
    <label className="input search">
      <Icon name="search" size={15} />
      <input
        ref={ref}
        value={search}
        placeholder={t("Search")}
        aria-label={t("Search downloads")}
        onChange={(e) => useApp.getState().setSearch(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            useApp.getState().setSearch("");
            ref.current?.blur();
          }
          if (e.key === "ArrowDown") document.querySelector<HTMLElement>(".table__body")?.focus();
        }}
      />
      {search ? (
        <button type="button" className="search__clear" aria-label={t("Clear search")} onClick={() => useApp.getState().setSearch("")}>
          <Icon name="close" size={13} />
        </button>
      ) : (
        <span className="kbd">{keyLabel("Ctrl K")}</span>
      )}
    </label>
  );
}

function Caption() {
  const [max, setMax] = useState(false);
  useEffect(() => {
    let off: (() => void) | undefined;
    void win.isMaximized().then(setMax);
    void win.onResized(() => void win.isMaximized().then(setMax)).then((u) => (off = u));
    return () => off?.();
  }, []);
  return (
    <div className="caption">
      <button type="button" className="caption__btn" aria-label={t("Minimize")} onClick={() => void win.minimize()}>
        <Icon name="minimize" size={16} strokeWidth={1.25} />
      </button>
      <button type="button" className="caption__btn" aria-label={max ? t("Restore") : t("Maximize")} onClick={() => void win.toggleMaximize()}>
        <Icon name={max ? "restore" : "maximize"} size={14} strokeWidth={1.5} />
      </button>
      <button type="button" className="caption__btn caption__btn--close" aria-label={t("Close to tray")} onClick={() => void win.close()}>
        <Icon name="close" size={16} strokeWidth={1.4} />
      </button>
    </div>
  );
}
