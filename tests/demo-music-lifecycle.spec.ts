import { expect, test, type Page } from "@playwright/test";
import { musicLibrary } from "../src/config/music-library";
import { templates } from "../src/lib/catalog";
import { activeCount, advancing, mockManagedMusic, observeAudio } from "./wedding-music-fixture";

declare global {
  interface Window {
    demoAudioEvents: { type: string; time: number; paused: boolean; stack: string; activation: boolean }[];
    demoMusicStates: boolean[];
    releaseDemoPlay?: () => void;
  }
}

test.beforeEach(async ({ page }) => {
  await mockManagedMusic(page, musicLibrary.map((track) => track.id));
  await page.addInitScript(observeAudio);
  await page.addInitScript(() => {
    window.demoAudioEvents = [];
    window.demoMusicStates = [];
    window.addEventListener("hy-demo-music-state", (event) => {
      window.demoMusicStates.push((event as CustomEvent<boolean>).detail);
    });
    const NativeAudio = window.Audio;
    window.Audio = class extends NativeAudio {
      record(type: string) {
        window.demoAudioEvents.push({ type, time: this.currentTime, paused: this.paused,
          stack: new Error().stack ?? "", activation: navigator.userActivation.isActive });
      }
      play() { this.record("play"); return super.play(); }
      pause() { this.record("pause"); return super.pause(); }
      load() { this.record("load"); return super.load(); }
    };
  });
});

async function openDemo(page: Page) {
  await page.goto("/demo/dear-love");
  await expect(page.getByRole("button", { name: "Mở thiệp cưới" })).toBeVisible();
  await expect.poll(() => page.locator(".wedding-music-toggle").getAttribute("aria-busy")).toBe("false");
  expect(await activeCount(page)).toBe(0);
  expect(await page.evaluate(() => window.musicTestPlayCalls)).toBe(0);
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await advancing(page);
  await expect(page.locator(".wedding-opening")).toHaveCount(0);
}

test("opening uses one native play call and animation completion does not pause it", async ({ page }) => {
  await openDemo(page);
  await page.waitForTimeout(1500);
  const events = await page.evaluate(() => window.demoAudioEvents);
  expect(events.filter((event) => event.type === "play"), JSON.stringify(events, null, 2)).toHaveLength(1);
  expect(events.filter((event) => event.type === "pause" && !event.paused), JSON.stringify(events, null, 2)).toEqual([]);
  const states = await page.evaluate(() => window.demoMusicStates);
  expect(states.slice(states.indexOf(true))).not.toContain(false);
});

test("a delayed source keeps opening intent without repeated play calls", async ({ page }) => {
  await page.route("**/api/music-library", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.fallback();
  });
  await page.goto("/demo/dear-love");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await advancing(page);
  const events = await page.evaluate(() => window.demoAudioEvents);
  expect(events.filter((event) => event.type === "play")).toHaveLength(1);
  expect(events.find((event) => event.type === "play")?.activation).toBe(true);
});

test("scroll-controller cleanup cannot suspend active Demo music", async ({ page }) => {
  await openDemo(page);
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent("hy-demo-music-command", { detail: "suspend" }));
  });
  await page.waitForTimeout(300);
  expect(await activeCount(page)).toBe(1);
  await expect(page.locator(".wedding-music-toggle")).toHaveAttribute("aria-pressed", "true");
});

test("reopening a manually paused Demo starts a clean session", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Tắt nhạc nền", exact: true }).click();
  await expect.poll(() => activeCount(page)).toBe(0);
  await page.getByRole("link", { name: "Quay lại", exact: true }).click();
  await page.goto("/demo/dear-love");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await advancing(page);
});

async function visibility(page: Page, hidden: boolean) {
  await page.evaluate((value) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => value ? "hidden" : "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

test("manual pause survives interactions, foreground events and duplicate opening commands", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Tắt nhạc nền", exact: true }).click();
  await expect.poll(() => activeCount(page)).toBe(0);
  const calls = await page.evaluate(() => window.musicTestPlayCalls);
  await visibility(page, true);
  await visibility(page, false);
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new CustomEvent("hy-demo-music-command", { detail: "opening" }));
    window.scrollBy(0, 300);
  });
  await page.locator(".wedding-hero").click({ position: { x: 10, y: 10 } });
  expect(await activeCount(page)).toBe(0);
  expect(await page.evaluate(() => window.musicTestPlayCalls)).toBe(calls);
  await page.getByRole("button", { name: "Bật nhạc nền", exact: true }).click();
  await advancing(page);
  await visibility(page, true);
  await expect.poll(() => activeCount(page)).toBe(0);
  await visibility(page, false);
  await advancing(page);
  const audio = await page.evaluateHandle(() => window.musicTestAudio!.find((item) => !item.paused)!);
  await page.getByRole("link", { name: "Quay lại", exact: true }).click();
  await expect.poll(() => audio.evaluate((item) => item.paused)).toBe(true);
  await page.locator('a[href="/"]:visible').first().click();
  await expect(page).toHaveURL("/");
  await expect.poll(() => activeCount(page)).toBe(0);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("hy-demo-music-command", { detail: "opening" })));
  expect(await activeCount(page)).toBe(0);
  await audio.dispose();
});

for (const error of ["NotAllowedError", "AbortError"]) {
  test(`${error}: no foreground retry loop, interaction recovers the same player`, async ({ page }) => {
    await page.addInitScript((name) => {
      const NativeAudio = window.Audio;
      let rejected = false;
      window.Audio = class extends NativeAudio {
        play() {
          if (!rejected) {
            rejected = true;
            return Promise.reject(new DOMException("Test rejection", name));
          }
          return super.play();
        }
      };
    }, error);
    await page.goto("/demo/dear-love");
    await expect(page.locator(".wedding-music-toggle")).toHaveAttribute("aria-busy", "false");
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await expect(page.locator(".wedding-opening")).toHaveCount(0);
    await expect(page.locator(".wedding-music-toggle")).toHaveAttribute("aria-busy", "false");
    if (error === "NotAllowedError") {
      await page.evaluate(() => {
        for (let i = 0; i < 5; i++) window.dispatchEvent(new Event("focus"));
      });
      expect(await activeCount(page)).toBe(0);
      await expect(page.locator(".hy-music-sr-only")).toContainText("Trình duyệt chặn tự phát");
    }
    await page.locator(".wedding-hero").click({ position: { x: 10, y: 10 } });
    await advancing(page);
    expect(await page.evaluate(() => window.musicTestAudio!.length)).toBe(1);
  });
}

test("native Demo audio and icon remain uninterrupted for 120 seconds", async ({ page }) => {
  test.setTimeout(160_000);
  await openDemo(page);
  const audio = await page.evaluateHandle(() => window.musicTestAudio!.find((item) => !item.paused)!);
  const progress = await audio.evaluateHandle((item) => {
    const result = { seconds: 0, pauses: 0 };
    let previous = item.currentTime;
    item.addEventListener("timeupdate", () => {
      let elapsed = item.currentTime - previous;
      if (elapsed < 0 && item.loop) elapsed += item.duration;
      // Native timeupdate events may be coalesced; do not discard genuine playback progress.
      if (elapsed >= 0) result.seconds += elapsed;
      previous = item.currentTime;
    });
    item.addEventListener("pause", () => { result.pauses++; });
    return result;
  });
  const index = await page.evaluate(() => window.demoMusicStates.length);
  const calls = await page.evaluate(() => window.musicTestPlayCalls);
  await page.locator(".wedding-hero").click({ position: { x: 10, y: 10 } });
  await page.evaluate(() => window.scrollBy(0, 300));
  await page.waitForTimeout(120_000);
  expect((await progress.jsonValue()).pauses).toBe(0);
  expect((await progress.jsonValue()).seconds).toBeGreaterThan(110);
  expect(await audio.evaluate((item) => item.paused)).toBe(false);
  expect(await page.evaluate(() => window.musicTestPlayCalls)).toBe(calls);
  expect(await page.evaluate((start) => window.demoMusicStates.slice(start), index)).not.toContain(false);
  await expect(page.locator(".wedding-music-toggle")).toHaveAttribute("aria-pressed", "true");
  await progress.dispose();
  await audio.dispose();
});

test.describe("mobile Demo", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("touch opening starts one player and animation does not interrupt it", async ({ page }) => {
    await openDemo(page);
    expect(await page.evaluate(() => window.musicTestPlayCalls)).toBe(1);
    await expect(page.locator(".wedding-music-toggle")).toHaveAttribute("aria-pressed", "true");
  });
});

for (const template of templates) {
  test(`${template.slug}: Demo starts once with its configured default`, async ({ page }) => {
    await page.goto(`/demo/${template.slug}`);
    await expect(page.locator(".wedding-music-toggle")).toHaveAttribute("aria-busy", "false");
    expect(await activeCount(page)).toBe(0);
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await advancing(page);
    await expect(page.locator(".wedding-opening")).toHaveCount(0);
    expect(await page.evaluate(() => window.musicTestPlayCalls)).toBe(1);
  });
}

test("Quick Preview to Demo navigation releases the previous track", async ({ page }) => {
  await page.goto("/templates");
  const card = page.locator(".template-card:visible").filter({
    has: page.getByRole("link", { name: "Xem chi tiết mẫu Dear Love", exact: true }),
  });
  await card.getByRole("button", { name: "Xem trước", exact: true }).click();
  await advancing(page);
  const oldAudio = await page.evaluateHandle(() => window.musicTestAudio!.find((item) => !item.paused)!);
  await page.getByRole("button", { name: "Đóng bản xem trước" }).click();
  await expect.poll(() => activeCount(page)).toBe(0);
  expect(await oldAudio.evaluate((item) => item.paused)).toBe(true);
  await oldAudio.dispose();
  await openDemo(page);
  expect(await activeCount(page)).toBe(1);
});

test("a stale native play completion cannot alter resumed Demo playback", async ({ page }) => {
  await page.addInitScript(() => {
    const NativeAudio = window.Audio;
    let delayed = false;
    window.Audio = class extends NativeAudio {
      async play() {
        await super.play();
        if (!delayed) {
          delayed = true;
          await new Promise<void>((resolve) => { window.releaseDemoPlay = resolve; });
        }
      }
    };
  });
  await openDemo(page);
  await visibility(page, true);
  await expect.poll(() => activeCount(page)).toBe(0);
  await visibility(page, false);
  await advancing(page);
  await page.evaluate(() => window.releaseDemoPlay?.());
  await page.waitForTimeout(300);
  expect(await activeCount(page)).toBe(1);
  await expect(page.locator(".wedding-music-toggle")).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => window.musicTestPlayCalls)).toBe(2);
});
