import { expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { musicLibrary, type MusicTrack } from "../src/config/music-library";

export async function mockManagedMusic(page: Page, ids: string[], additional: MusicTrack[] = []) {
  const tracks = [...musicLibrary, ...additional].filter((track) => ids.includes(track.id)).map((track) => ({
    ...track, publication: "allowed", audioUrl: `/api/music-library/audio?id=${encodeURIComponent(track.id)}`,
  }));
  await page.route("**/api/music-library", (route) => route.fulfill({ json: tracks }));
  const audio = await readFile("public/music/demo/ngay-chung-doi.wav");
  await page.route("**/api/music-library/audio?*", (route) => {
    const range = /^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range ?? "");
    if (!range) return route.fulfill({ contentType: "audio/wav", body: audio });
    const start = Number(range[1]);
    const end = range[2] ? Math.min(Number(range[2]), audio.length - 1) : audio.length - 1;
    return route.fulfill({ status: 206, contentType: "audio/wav", headers: {
      "Accept-Ranges": "bytes", "Content-Range": `bytes ${start}-${end}/${audio.length}`,
    }, body: audio.subarray(start, end + 1) });
  });
}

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
    // WebKit can run the init script twice in the same frame.
    constructor(src?: string) { super(src); if (!host.musicTestAudio!.includes(this)) host.musicTestAudio!.push(this); }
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
