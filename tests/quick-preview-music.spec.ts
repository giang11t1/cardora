import { expect, test, type Frame, type Page } from "@playwright/test";
import { activeCount, advancing, mockManagedMusic, observeAudio } from "./wedding-music-fixture";
import { musicLibrary } from "../src/config/music-library";

declare global {
  interface Window { blockQuickPreviewMusic?: boolean }
}

test.beforeEach(async ({ page }) => {
  await mockManagedMusic(page, musicLibrary.map((track) => track.id));
  await page.addInitScript(observeAudio);
});

async function openPreview(page: Page, name = "Dear Love") {
  const card = page.locator(".template-card:visible").filter({
    has: page.getByRole("link", { name: `Xem chi tiết mẫu ${name}`, exact: true }),
  });
  await card.getByRole("button", { name: "Xem trước", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Xem trước mẫu thiệp" });
  const iframe = modal.locator("iframe");
  await expect(iframe).toHaveAttribute("allow", "autoplay");
  await expect(modal.getByRole("button", { name: "Phát lại từ đầu" })).toBeEnabled();
  const frame = await (await iframe.elementHandle())?.contentFrame();
  if (!frame) throw new Error("Quick Preview iframe did not load");
  return { modal, frame };
}

async function closePreview(page: Page) {
  await page.getByRole("button", { name: "Đóng bản xem trước" }).click();
  await expect(page.getByRole("dialog", { name: "Xem trước mẫu thiệp" })).toHaveCount(0);
  await expect.poll(() => activeCount(page)).toBe(0);
}

async function toggle(frame: Frame, playing: boolean) {
  const button = frame.locator(".wedding-music-toggle");
  await expect(button).toHaveAttribute("aria-pressed", String(playing));
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(!playing));
}

for (const path of ["/", "/templates"]) {
  test(`Quick Preview plays on ${path}, pauses manually, and releases on close`, async ({ page }) => {
    await page.goto(path);
    await expect.poll(() => activeCount(page)).toBe(0);
    const { frame } = await openPreview(page);
    await advancing(page);
    const audio = await page.evaluateHandle(() => window.musicTestAudio!.find((item) => !item.paused)!);
    const calls = await page.evaluate(() => window.musicTestPlayCalls);
    await frame.locator("main").click({ position: { x: 10, y: 10 } });
    await frame.evaluate(() => window.scrollBy(0, 300));
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.musicTestPlayCalls)).toBe(calls);
    await toggle(frame, true);
    await expect.poll(() => activeCount(page)).toBe(0);
    await frame.locator("main").click({ position: { x: 10, y: 10 } });
    await expect.poll(() => activeCount(page)).toBe(0);
    await toggle(frame, false);
    await advancing(page);
    await closePreview(page);
    expect(await audio.evaluate((item) => item.paused)).toBe(true);
    await audio.dispose();
    const reopened = await openPreview(page);
    await advancing(page);
    await expect(reopened.frame.locator(".wedding-music-toggle")).toHaveAttribute("aria-pressed", "true");
    await closePreview(page);
  });
}

test("switching previews releases the old player and never overlaps", async ({ page }) => {
  await page.goto("/templates");
  await openPreview(page);
  await advancing(page);
  const oldAudio = await page.evaluateHandle(() => window.musicTestAudio!.find((item) => !item.paused)!);
  await closePreview(page);
  await openPreview(page, "Hỷ Sự");
  await advancing(page);
  expect(await oldAudio.evaluate((audio) => audio.paused)).toBe(true);
  expect(await activeCount(page)).toBe(1);
  await closePreview(page);
  await oldAudio.dispose();
});

test("blocked autoplay recovers on an interaction inside the preview", async ({ page }) => {
  await page.addInitScript(() => {
    window.blockQuickPreviewMusic = true;
    const NativeAudio = window.Audio;
    window.Audio = class extends NativeAudio {
      play() {
        return window.blockQuickPreviewMusic
          ? Promise.reject(new DOMException("Blocked", "NotAllowedError"))
          : super.play();
      }
    };
  });
  await page.goto("/templates");
  const { frame } = await openPreview(page);
  await expect(frame.locator(".hy-music-sr-only")).toContainText("Trình duyệt chặn tự phát");
  await expect(frame.locator(".wedding-music-toggle")).toHaveAttribute("aria-pressed", "false");
  await frame.evaluate(() => { window.blockQuickPreviewMusic = false; });
  await frame.locator("main").click({ position: { x: 10, y: 10 } });
  await advancing(page);
  await closePreview(page);
});

test("a Quick Preview iframe without an active modal cannot play or recover", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    const frame = document.createElement("iframe");
    frame.src = `/demo/dear-love?embed=true&quickPreview=true&previewSession=${crypto.randomUUID()}`;
    frame.allow = "autoplay";
    frame.width = "390";
    frame.height = "844";
    frame.style.cssText = "position:fixed;top:0;left:0;z-index:2147483647";
    document.body.append(frame);
  });
  const frame = page.frameLocator('iframe[src*="quickPreview=true"]');
  await expect(frame.locator(".wedding-music-toggle")).toBeAttached();
  await frame.locator(".wedding-music-toggle").click();
  await page.waitForTimeout(500);
  expect(await activeCount(page)).toBe(0);
});

test.describe("mobile Quick Preview", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("opens and plays with touch, then stops when closed", async ({ page }) => {
    await page.goto("/templates");
    await openPreview(page);
    await advancing(page);
    await closePreview(page);
  });
});

test("Quick Preview keeps the same native audio playing for 60 seconds", async ({ page }) => {
  test.setTimeout(100_000);
  await page.goto("/templates");
  const { frame } = await openPreview(page);
  await advancing(page);
  const audio = await page.evaluateHandle(() => window.musicTestAudio!.find((item) => !item.paused)!);
  const progress = await audio.evaluateHandle((item) => {
    const result = { seconds: 0, pauses: 0 };
    let previous = item.currentTime;
    item.addEventListener("timeupdate", () => {
      let elapsed = item.currentTime - previous;
      if (elapsed < 0 && item.loop) elapsed += item.duration;
      if (elapsed >= 0 && elapsed < 2) result.seconds += elapsed;
      previous = item.currentTime;
    });
    item.addEventListener("pause", () => { result.pauses++; });
    return result;
  });
  const calls = await page.evaluate(() => window.musicTestPlayCalls);
  await page.waitForTimeout(60_000);
  expect(await audio.evaluate((item) => !item.paused)).toBe(true);
  expect(await progress.jsonValue()).toMatchObject({ pauses: 0 });
  expect((await progress.jsonValue()).seconds).toBeGreaterThan(50);
  expect(await activeCount(page)).toBe(1);
  expect(await page.evaluate(() => window.musicTestPlayCalls)).toBe(calls);
  await expect(frame.locator(".wedding-music-toggle")).toHaveAttribute("aria-pressed", "true");
  await closePreview(page);
  await progress.dispose();
  await audio.dispose();
});
