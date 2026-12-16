import { expect, type Page } from "@playwright/test";

declare global {
  interface Window { musicTestAudio?: HTMLAudioElement[]; musicTestPlayCalls?: number }
}

// Observe real native media elements, including detached frames. No play/load mocks.
export function observeAudio() {
  const host = window.top ?? window;
  host.musicTestAudio ??= [];
  host.musicTestPlayCalls ??= 0;
  const NativeAudio = window.Audio;
  window.Audio = class extends NativeAudio {
    constructor(src?: string) { super(src); host.musicTestAudio!.push(this); }
    play() {
      host.musicTestPlayCalls!++;
      const request = super.play();
      void request.catch((error: unknown) => { if (error instanceof DOMException) console.debug(`Native media rejected: ${error.name}`); });
      return request;
    }
  };
}
export const activeCount = (page: Page) => page.evaluate(() => window.musicTestAudio!.filter((audio) => !audio.paused).length);
export const audioState = (page: Page) => page.evaluate(() => {
  const audio = window.musicTestAudio!.find((item) => !item.paused);
  return audio ? { time: audio.currentTime, duration: audio.duration, volume: audio.volume, loop: audio.loop, muted: audio.muted, src: audio.currentSrc, error: audio.error?.message } : null;
});
export async function advancing(page: Page) {
  await expect.poll(() => activeCount(page)).toBe(1);
  await expect.poll(async () => (await audioState(page))?.time ?? 0).toBeGreaterThan(0.1);
  const before = (await audioState(page))!.time;
  await expect.poll(async () => (await audioState(page))?.time ?? 0).toBeGreaterThan(before + 0.15);
}
