import { describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => {
  const calls = { read: 0, gone: false, accept: true };
  let handler: (item: Partial<chrome.downloads.DownloadItem>, suggest: () => void) => boolean;
  const downloads = {
    onDeterminingFilename: { addListener: (fn: typeof handler) => { handler = fn; } },
    cancel: vi.fn((_id: number, cb: () => void) => cb()),
    erase: vi.fn((_query: unknown, cb: () => void) => cb()),
    search: vi.fn(async () => []),
  };
  const runtime = { id: 'test', get lastError() { calls.read++; return calls.gone ? { message: 'Invalid downloadId' } : undefined; } };
  return { calls, downloads, runtime, fire: (suggest: () => void) => handler({
    id: 7, url: 'https://example.org/file.ipsw', filename: 'file.ipsw', incognito: false,
  }, suggest) };
});
vi.mock('../src/shared/api', () => ({ api: { downloads: m.downloads, runtime: m.runtime }, IS_FIREFOX: false }));
vi.mock('../src/background/context', () => ({
  CAPTURE_TIMEOUT_MS: 1200, CAPTURE_DEADLINE_MARGIN_MS: 100,
  cookieHeaderFor: async () => '', tabInfo: async () => undefined, userAgent: () => 'test',
}));
vi.mock('../src/background/badge', () => ({showUnreachable: vi.fn()}));
vi.mock('../src/background/native', () => ({ native: { request: async () => ({ accepted: m.calls.accept }) } }));
vi.mock('../src/background/requests', () => ({ requestByUrl: () => undefined }));
vi.mock('../src/background/state', async () => {
  const { DEFAULT_SETTINGS } = await import('../src/shared/settings');
  return { getState: async () => ({ paused: false, settings: DEFAULT_SETTINGS }) };
});
import { initChromiumCapture } from '../src/background/capture';

describe('asynchronous Chromium capture', () => {
  it('does not call suggest on cancelled IDs, reads callback errors and releases declined captures', async () => {
    initChromiumCapture();
    const suggest = vi.fn();
    m.fire(suggest);
    await vi.waitFor(() => expect(m.downloads.erase).toHaveBeenCalledTimes(1));
    expect(m.calls.read).toBe(2);
    expect(suggest).not.toHaveBeenCalled();
    m.calls.gone = true;
    m.fire(suggest);
    await vi.waitFor(() => expect(m.downloads.search).toHaveBeenCalledTimes(1));
    expect(m.calls.read).toBe(3);
    expect(m.downloads.erase).toHaveBeenCalledTimes(1);
    expect(suggest).not.toHaveBeenCalled();
    m.calls.accept = false;
    m.fire(suggest);
    await vi.waitFor(() => expect(suggest).toHaveBeenCalledTimes(1));
    expect(m.downloads.cancel).toHaveBeenCalledTimes(2);
  });
});

