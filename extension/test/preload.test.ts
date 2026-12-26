import { afterEach, describe, it, expect, vi } from 'vitest';
import type { VideoOptionsResult } from '../src/shared/messages';

const send = vi.fn();
vi.mock('../src/shared/api', () => ({ api: {}, sendInternal: send }));
vi.stubGlobal('location', new URL('https://www.youtube.com/watch?v=example'));
const { VideoButton } = await import('../src/content/video-button');

type Player = {
  enabled: boolean;
  visible: Set<HTMLVideoElement>;
  current: HTMLVideoElement;
  scheduleWarm: () => void;
  options: () => Promise<VideoOptionsResult>;
  menuOpen: boolean;
};

function player() {
  vi.stubGlobal('document', { title: 'Example', baseURI: location.href, hidden: false });
  const video = {
    isConnected: true, paused: false, ended: false, currentSrc: 'blob:https://www.youtube.com/abc',
    closest: () => ({}), getAttribute: () => null, querySelectorAll: () => [],
    getBoundingClientRect: () => ({ width: 1280, height: 720 }),
  } as unknown as HTMLVideoElement;
  const button = new VideoButton();
  button.setVideoSites(['youtube.com']);
  const p = button as unknown as Player;
  p.current = video;
  p.enabled = true;
  p.visible.add(video);
  return p;
}

afterEach(() => { vi.useRealTimers(); send.mockReset(); });

describe('playback before the first menu click', () => {
  it('warms formats on playback, coalesces events and reuses them on click', async () => {
    vi.useFakeTimers();
    const p = player();
    send.mockResolvedValue({ source: 'probe', options: [{ id: 'fmt:720' }] });
    p.scheduleWarm();
    p.scheduleWarm();
    await vi.advanceTimersByTimeAsync(300);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]).toMatchObject({ preload: true, kind: 'videoOptions' });
    p.menuOpen = true;
    expect((await p.options()).options[0]?.id).toBe('fmt:720');
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('does not probe a video paused during the debounce', async () => {
    vi.useFakeTimers();
    const p = player();
    p.scheduleWarm();
    Object.assign(p.current, { paused: true });
    await vi.advanceTimersByTimeAsync(300);
    expect(send).not.toHaveBeenCalled();
  });
  it('recovers on click if an in-flight speculative lookup fails', async () => {
    vi.useFakeTimers();
    const p = player();
    let finish!: (result: undefined) => void;
    send.mockReturnValueOnce(new Promise<undefined>(resolve => { finish = resolve; }))
      .mockResolvedValueOnce({ source: 'probe', options: [{ id: 'fmt:1080' }] });
    p.scheduleWarm();
    await vi.advanceTimersByTimeAsync(300);
    p.menuOpen = true;
    const click = p.options();
    finish(undefined);
    expect((await click).options[0]?.id).toBe('fmt:1080');
    expect(send.mock.calls[1]?.[0]).toMatchObject({ preload: false });
  });
});
