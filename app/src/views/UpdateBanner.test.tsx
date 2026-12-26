import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const check = vi.hoisted(() => vi.fn());
vi.mock("../lib/api", () => ({ api: { checkUpdate: check }, inTauri: false }));
vi.mock("../lib/i18n", () => ({ t: (s: string) => s }));
vi.mock("../lib/links", () => ({ openUrl: vi.fn() }));
vi.mock("../lib/store", () => ({ useApp: vi.fn() }));
vi.mock("../components/Modal", () => ({ Modal: () => null }));
vi.mock("../design/icons", () => ({ Icon: () => null }));
vi.mock("../lib/update-schedule", () => ({ scheduleUpdateChecks: vi.fn(), windowEnv: {} }));
import { AboutUpdates, checkForUpdates } from "./UpdateBanner";

describe("About > Updates", () => {
  beforeEach(() => check.mockReset());
  it("offers a manual check without requiring automatic checks", () => {
    const html = renderToStaticMarkup(<AboutUpdates />);
    expect(html).toContain("Check for updates");
    expect(html).toContain('role="status"');
    expect(check).not.toHaveBeenCalled();
  });
  it("coalesces clicks and permits another check when the first finishes", async () => {
    check.mockResolvedValue(null);
    await Promise.all([checkForUpdates(true), checkForUpdates(true)]);
    expect(check).toHaveBeenCalledTimes(1);
    await checkForUpdates(true);
    expect(check).toHaveBeenCalledTimes(2);
  });
  it("releases the busy state after a failed check", async () => {
    check.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(null);
    await checkForUpdates(true);
    await checkForUpdates(true);
    expect(check).toHaveBeenCalledTimes(2);
  });
});
