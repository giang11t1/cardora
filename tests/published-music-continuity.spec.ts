import { expect, test } from "@playwright/test";

declare global {
  interface Window {
    continuityAudio: HTMLAudioElement[];
    continuityEvents: { type: string; time: number; paused: boolean; source: string; stack?: string }[];
  }
}

test("real published audio continues after opening and respects invitation lifecycle", async ({ page }) => {
  test.skip(process.env.CARDORA_TEST_REAL_MUSIC !== "yes", "Requires the existing invitation and its active, authorized local music library.");
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    window.continuityAudio = [];
    window.continuityEvents = [];
    const NativeAudio = window.Audio;
    window.Audio = class extends NativeAudio {
      constructor(src?: string) {
        super(src);
        window.continuityAudio.push(this);
        for (const name of ["play", "playing", "pause", "ended", "error", "waiting"]) {
          this.addEventListener(name, () => this.record(name));
        }
      }
      record(type: string) {
        window.continuityEvents.push({ type, time: this.currentTime, paused: this.paused, source: this.currentSrc || this.src,
          stack: type === "call:pause" ? new Error().stack : undefined });
      }
      play() { this.record("call:play"); return super.play(); }
      pause() { this.record("call:pause"); return super.pause(); }
      load() { this.record("call:load"); return super.load(); }
    };
  });
  const response = await page.goto("/w/dinh-quan-ngoc-anh");
  expect(response?.ok()).toBe(true);
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect.poll(() => page.evaluate(() => window.continuityAudio.some((audio) => !audio.paused && audio.currentTime > 0.1)), { timeout: 20_000 }).toBe(true);
  const started = Date.now();
  const initial = await page.evaluate(() => {
    const audio = window.continuityAudio.find((item) => !item.paused)!;
    return { time: audio.currentTime, source: audio.currentSrc, eventIndex: window.continuityEvents.length };
  });
  expect(new URL(initial.source).pathname).toBe("/api/music-library/audio");
  await page.waitForTimeout(3000);
  const early = await page.evaluate(() => window.continuityEvents.slice().filter((event) => event.type === "call:pause" && !event.paused));
  expect(early, JSON.stringify(early, null, 2)).toEqual([]);
  await page.getByRole("button", { name: "Chạm để mở hộp quà" }).click();
  await expect(page.getByRole("dialog", { name: "Hộp quà mừng cưới" })).toBeVisible();
  await page.getByRole("button", { name: "Đóng hộp quà" }).click();
  await page.evaluate(() => window.scrollBy(0, 300));
  await page.waitForTimeout(Math.max(0, 31_000 - (Date.now() - started)));
  const after = await page.evaluate((eventIndex) => ({
    audio: window.continuityAudio.filter((item) => !item.paused).map((item) => ({ time: item.currentTime, source: item.currentSrc })),
    interruptions: window.continuityEvents.slice(eventIndex).filter((event) => (event.type === "call:pause" && !event.paused) || event.type === "ended" || event.type === "error"),
  }), initial.eventIndex);
  expect(after.interruptions).toEqual([]);
  expect(after.audio).toHaveLength(1);
  expect(after.audio[0].source).toBe(initial.source);
  expect(after.audio[0].time - initial.time).toBeGreaterThan(29);
  const toggle = page.locator(".wedding-music-toggle");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => page.evaluate(() => window.continuityAudio.every((audio) => audio.paused))).toBe(true);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => page.evaluate(() => window.continuityAudio.some((audio) => !audio.paused))).toBe(true);
  await toggle.click();
  await expect.poll(() => page.evaluate(() => window.continuityAudio.every((audio) => audio.paused))).toBe(true);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.continuityAudio.every((audio) => audio.paused))).toBe(true);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect.poll(() => page.evaluate(() => window.continuityAudio.some((audio) => !audio.paused))).toBe(true);
  await page.evaluate(() => history.pushState(null, "", "/templates"));
  await expect.poll(() => page.evaluate(() => window.continuityAudio.every((audio) => audio.paused))).toBe(true);
});
