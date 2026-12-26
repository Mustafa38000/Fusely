import { beforeEach, describe, expect, it } from "vitest";
import { makeListingSelector } from "../views/useListing";
import { handleEvent, useApp, transferEvent } from "./store";
import type { DownloadItem, Progress, Status } from "./types";

const item = (status: Status): DownloadItem => ({
  id: "a",
  kind: "http",
  url: "https://example.com/file.zip",
  fileName: "file.zip",
  saveDir: "/downloads",
  size: 1000,
  downloaded: 1000,
  status,
  category: "compressed",
  description: "",
  addedAt: 0,
  connections: 8,
  speedLimit: 0,
  trashed: false,
  position: 0,
  mirrors: [],
});
const progress = (downloaded: number): Progress => ({ id: "a", status: "downloading", downloaded, size: 1000, speed: 5000, connections: 8 });

describe("live progress (#41)", () => {
  beforeEach(() => useApp.setState({ items: { a: item("downloading") }, progress: {} }));

  it("drops the last transfer sample as soon as finalization begins", () => {
    handleEvent({ type: "progress", payload: [progress(0)] });
    handleEvent({ type: "itemUpdated", payload: item("processing") });
    expect(useApp.getState().progress.a).toBeUndefined();
    expect(useApp.getState().items.a.status).toBe("processing");
  });

  it("progress that arrives after the download finished doesn't bring it back", () => {
    handleEvent({ type: "progress", payload: [progress(900)] });
    expect(useApp.getState().progress.a?.downloaded).toBe(900);
    handleEvent({ type: "itemUpdated", payload: item("completed") });
    expect(useApp.getState().progress.a).toBeUndefined();
    // A late tick: the row must stay completed.
    handleEvent({ type: "progress", payload: [progress(1000)] });
    expect(useApp.getState().progress.a).toBeUndefined();
    expect(useApp.getState().items.a.status).toBe("completed");
  });

  it("a download started again shows its progress", () => {
    handleEvent({ type: "itemUpdated", payload: item("completed") });
    handleEvent({ type: "itemUpdated", payload: item("connecting") });
    handleEvent({ type: "progress", payload: [progress(10)] });
    expect(useApp.getState().progress.a?.downloaded).toBe(10);
  });

  it("the whole list sent again drops the progress of downloads that stopped", () => {
    handleEvent({ type: "progress", payload: [progress(500)] });
    handleEvent({ type: "itemsAdded", payload: [item("completed")] });
    expect(useApp.getState().progress.a).toBeUndefined();
    expect(useApp.getState().items.a.status).toBe("completed");
  });
});

describe("transfer window isolation", () => {
  it("only passes its own samples, item and deletion", () => {
    const mine = progress(128);
    const other = { ...mine, id: "b" };
    expect(transferEvent({ type: "progress", payload: [other, mine] }, "a"))
      .toEqual({ type: "progress", payload: [mine] });
    expect(transferEvent({ type: "progress", payload: [other] }, "a")).toBeUndefined();
    expect(transferEvent({ type: "itemsRemoved", payload: ["b"] }, "a")).toBeUndefined();
    expect(transferEvent({ type: "itemsAdded", payload: [item("completed")] }, "a")?.type).toBe("itemsAdded");
  });
  it("does not notify subscribers for stale progress", () => {
    handleEvent({ type: "itemUpdated", payload: item("completed") });
    const before = useApp.getState();
    handleEvent({ type: "progress", payload: [progress(99)] });
    expect(useApp.getState()).toBe(before);
  });
});

describe("listing performance", () => {
  it("reuses the normal listing on speed ticks and still respects live sorting", () => {
    const a = item("downloading");
    const b = { ...a, id: "b" };
    const state = { ...useApp.getState(), items: { a, b }, sort: { key: "added" as const, dir: 1 as const }, progress: { a: progress(1) } };
    const ids = makeListingSelector("all");
    const initial = ids(state);
    expect(ids({ ...state, progress: { a: progress(2) } })).toBe(initial);
    expect(ids({ ...state, search: "not-found" })).toEqual([]);
    const sorted = { ...state, sort: { key: "speed" as const, dir: -1 as const } };
    expect(ids(sorted)).toEqual(["a", "b"]);
    expect(ids({ ...sorted, progress: { b: { ...progress(3), id: "b" } } })).toEqual(["b", "a"]);
  });
});
