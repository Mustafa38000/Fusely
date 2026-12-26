import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { t } from "../lib/i18n";
import { displayName, matchesFilter } from "../lib/present";
import { type AppState, useApp, visibleItems } from "../lib/store";
import { type StatusFilter, useUi } from "../lib/ui";

/** Ordered ids for the sidebar view + title-row status filter + search. */
export function listIds(s: AppState, filter: StatusFilter): string[] {
  const list = visibleItems(s);
  if (filter === "missing") return list.filter((i) => isMissing(s, i.id)).map((i) => i.id);
  return (filter === "all" ? list : list.filter((i) => matchesFilter(s.progress[i.id]?.status ?? i.status, filter))).map((i) => i.id);
}

/** A finished download whose file is no longer where it was saved (#225). */
export function isMissing(s: Pick<AppState, "missing" | "items" | "progress">, id: string): boolean {
  const item = s.items[id];
  return !!s.missing[id] && !!item && (s.progress[id]?.status ?? item.status) === "completed";
}

/** Same as listIds, re-rendering only when the ordered list actually changes. */
export function useVisibleIds(): string[] {
  const filter = useUi((s) => s.filter);
  const select = useMemo(() => makeListingSelector(filter), [filter]);
  return useApp(useShallow(select));
}

// A speed tick only changes ordering when sorting by a live metric or filtering by status.
export function makeListingSelector(filter: StatusFilter) {
  let previous: AppState | undefined;
  let ids: string[] = [];
  return (s: AppState) => {
    const live = filter !== "all" || s.sort.key === "progress" || s.sort.key === "speed" || s.sort.key === "eta";
    if (!previous || previous.items !== s.items || previous.view !== s.view ||
        previous.sort !== s.sort || previous.search !== s.search ||
        (filter === "missing" && previous.missing !== s.missing) || (live && previous.progress !== s.progress)) {
      ids = listIds(s, filter);
    }
    previous = s;
    return ids;
  };
}

/** Title for the current sidebar view. */
export function useViewTitle(): string {
  return useApp((s) => {
    const v = s.view;
    switch (v.kind) {
      case "all":
        return t("All downloads");
      case "trash":
        return t("Trash");
      case "status":
        return { unfinished: t("Unfinished"), finished: t("Finished"), active: t("Active"), failed: t("Failed") }[v.id];
      case "category":
        return displayName(s.categories.find((c) => c.id === v.id)?.name ?? t("Category"));
      case "queue":
        return displayName(s.queues.find((q) => q.id === v.id)?.name ?? t("Queue"));
      case "grabber":
        return s.grabberProjects.find((g) => g.id === v.id)?.name ?? t("Grabber project");
    }
  });
}
