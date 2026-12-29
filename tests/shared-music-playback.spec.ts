import { chromium, expect, test, type Page } from "@playwright/test";
import { musicLibrary, templateDefaultMusic } from "../src/config/music-library";
import { templates } from "../src/lib/catalog";
import { activeCount, advancing, mockManagedMusic, observeAudio } from "./wedding-music-fixture";

const managedDearMyLove = templateDefaultMusic["the-dear-my-love"];

test.beforeEach(async ({ page }) => {
  await mockManagedMusic(page, [...musicLibrary.map((track) => track.id), managedDearMyLove], [{
    ...musicLibrary.find((track) => track.id === "demo:ngay-chung-doi")!, id: managedDearMyLove,
  }]);
  await page.addInitScript(observeAudio);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.context().route(/https:\/\/(?:maps|www)\.google\.com\/maps/, (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>Maps fixture</title>" }));
});

async function audioHandle(page: Page) {
  await advancing(page);
  return page.evaluateHandle(() => window.musicTestAudio!.find((audio) => !audio.paused)!);
}

async function visibility(page: Page, hidden: boolean) {
  await page.evaluate((value) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => value ? "hidden" : "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

for (const template of templates) {
  test(`${template.slug}: opening and editor updates keep one native default player`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/demo/${template.slug}`);
    await expect(page.locator(".wedding-music-toggle")).toHaveAttribute("aria-busy", "false");
    expect(await activeCount(page)).toBe(0);
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    const demoAudio = await audioHandle(page);
    await expect.poll(() => demoAudio.evaluate((audio) => audio.currentTime)).toBeGreaterThan(2.5);
    expect(await demoAudio.evaluate((audio) => audio.loop)).toBe(true);
    expect(await page.evaluate(() => window.musicTestAudio!.length)).toBe(1);
    await page.goto(`/editor/${template.slug}`);
    await demoAudio.dispose();
    const nav = page.getByRole("navigation", { name: "Công cụ thiết kế" });
    await nav.getByRole("button", { name: "Thông tin", exact: true }).click();
    const audio = await audioHandle(page);
    const source = await audio.evaluate((audio) => audio.currentSrc);
    await audio.evaluate((audio) => { audio.currentTime = 8; });
    await page.getByLabel("Tên cô dâu", { exact: true }).fill("Updated Bride");
    const event = page.locator(".editor-app:visible .module-event-editor").first();
    await event.getByLabel("Liên kết Google Maps").fill("https://www.google.com/maps?q=Garden&g_st=ic");
    await event.getByRole("button", { name: "Cập nhật bản đồ", exact: true }).click();
    await expect(event.getByRole("status")).toHaveText("Đã cập nhật bản đồ");
    await nav.getByRole("button", { name: "Hình ảnh", exact: true }).click();
    await expect.poll(() => activeCount(page)).toBe(1);
    expect(await audio.evaluate((audio) => audio.currentSrc)).toBe(source);
    expect(await audio.evaluate((audio) => audio.currentTime)).toBeGreaterThanOrEqual(8);
    expect(await audio.evaluate((audio) => audio.paused)).toBe(false);
    expect(await page.evaluate(() => window.musicTestAudio!.filter((audio) => !audio.paused).length)).toBe(1);
    await audio.dispose();
  });
}

test("The Dear My Love: trusted preview/detail clicks share the iframe player and closing releases it", async ({ page }) => {
  let mediaRequests = 0;
  page.on("request", (request) => { if (request.url().includes("/api/music-library/audio?")) mediaRequests++; });
  await page.goto("/templates");
  const card = page.locator(".template-card:visible").filter({ has: page.locator('a[href="/templates/the-dear-my-love"]') }).first();
  await expect(card).toBeVisible();
  expect(mediaRequests).toBe(0);
  await card.getByRole("button", { name: "Xem trước", exact: true }).click();
  const audio = await audioHandle(page);
  await expect(page.locator(".live-preview-modal iframe")).toHaveAttribute("allow", /autoplay/);
  const frame = page.frameLocator(".live-preview-modal iframe");
  await expect(frame.locator(".wedding-music-toggle")).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => window.musicTestAudio!.length)).toBe(1);
  await page.getByRole("button", { name: "Đóng bản xem trước" }).click();
  await expect.poll(() => activeCount(page)).toBe(0);
  expect(await audio.evaluate((audio) => audio.getAttribute("src"))).toBeNull();
  await card.getByRole("button", { name: "Xem trước", exact: true }).click();
  const continuing = await audioHandle(page);
  await continuing.evaluate((audio) => { audio.currentTime = 7; });
  await page.locator(".live-preview-footer").getByRole("link", { name: "Xem chi tiết", exact: true }).click();
  await expect(page).toHaveURL("/templates/the-dear-my-love");
  await advancing(page);
  await expect(page.frameLocator("iframe:visible").first().locator(".wedding-music-toggle")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => activeCount(page)).toBe(1);
  expect(await continuing.evaluate((audio) => audio.paused)).toBe(false);
  expect(await continuing.evaluate((audio) => audio.currentTime)).toBeGreaterThanOrEqual(7);
  await page.frameLocator("iframe:visible").first().locator(".wedding-music-toggle").evaluate((button: HTMLButtonElement) => button.click());
  await page.locator('a[href="/"]:visible').first().click();
  await expect.poll(() => activeCount(page)).toBe(0);
  await continuing.dispose();
  await audio.dispose();
});

test("The Dear My Love: top-page Maps return, BFCache, looping and manual pause preserve position", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/editor/the-dear-my-love");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
  const audio = await audioHandle(page);
  await audio.evaluate((audio) => { audio.currentTime = 12; });
  const event = page.locator(".editor-app:visible .module-event-editor").first();
  await event.getByLabel("Liên kết Google Maps").fill("https://www.google.com/maps?q=Garden");
  await event.getByRole("button", { name: "Cập nhật bản đồ", exact: true }).click();
  await event.getByRole("button", { name: "Xem bản đồ & chỉ đường", exact: true }).click();
  const popup = page.waitForEvent("popup");
  await event.getByRole("link", { name: "Chỉ đường", exact: true }).click();
  const maps = await popup;
  await expect(maps).toHaveURL("https://www.google.com/maps?q=Garden");
  await maps.close();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  expect(await audio.evaluate((audio) => audio.paused)).toBe(false);
  await visibility(page, true);
  await expect.poll(() => activeCount(page)).toBe(0);
  const time = await audio.evaluate((audio) => audio.currentTime);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  await visibility(page, false);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await advancing(page);
  expect(await audio.evaluate((audio) => audio.currentTime)).toBeGreaterThanOrEqual(time);
  await audio.evaluate((audio) => { audio.currentTime = audio.duration - .25; });
  await expect.poll(() => audio.evaluate((audio) => audio.currentTime)).toBeLessThan(2);
  expect(await audio.evaluate((audio) => audio.paused)).toBe(false);
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  // Synthetic toggling tests manual pause only; it is never used to unlock playback.
  await frame.locator(".wedding-music-toggle").evaluate((button: HTMLButtonElement) => button.click());
  await expect.poll(() => activeCount(page)).toBe(0);
  await visibility(page, true);
  await visibility(page, false);
  await page.evaluate(() => { window.dispatchEvent(new Event("focus")); window.dispatchEvent(new Event("pageshow")); });
  expect(await audio.evaluate((audio) => audio.paused)).toBe(true);
  await page.reload();
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
  await advancing(page);
  await audio.dispose();
});

test("editor audition, preview device changes and manual pause never restart the background source", async ({ page }) => {
  await page.goto("/editor/moonlit-garden");
  const nav = page.getByRole("navigation", { name: "Công cụ thiết kế" });
  await nav.getByRole("button", { name: "Âm nhạc", exact: true }).click();
  const audio = await audioHandle(page);
  await audio.evaluate((audio) => { audio.currentTime = 15; });
  const settings = page.getByRole("region", { name: "Cài đặt nhạc nền" });
  const current = settings.locator(".hy-music-current");
  await current.getByRole("button", { name: /^Nghe thử:/ }).click();
  await expect.poll(() => audio.evaluate((audio) => audio.paused)).toBe(true);
  await expect.poll(() => activeCount(page)).toBe(1);
  await current.getByRole("button", { name: /^Dừng nghe thử:/ }).click();
  await expect.poll(() => audio.evaluate((audio) => audio.paused)).toBe(false);
  expect(await audio.evaluate((audio) => audio.currentTime)).toBeGreaterThanOrEqual(15);
  const source = await audio.evaluate((audio) => audio.currentSrc);
  await page.getByRole("button", { name: "Máy tính", exact: true }).click();
  await page.getByRole("button", { name: "Điện thoại", exact: true }).click();
  expect(await audio.evaluate((audio) => audio.currentSrc)).toBe(source);
  expect(await audio.evaluate((audio) => audio.currentTime)).toBeGreaterThanOrEqual(15);
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await frame.locator(".wedding-music-toggle").evaluate((button: HTMLButtonElement) => button.click());
  await expect.poll(() => activeCount(page)).toBe(0);
  await visibility(page, true);
  await visibility(page, false);
  await nav.getByRole("button", { name: "Thông tin", exact: true }).click();
  await page.getByLabel("Tên chú rể", { exact: true }).fill("Updated Groom");
  expect(await audio.evaluate((audio) => audio.paused)).toBe(true);
  await audio.dispose();
});

test("native autoplay rejection waits for a real trusted interaction without retry timers", async () => {
  const browser = await chromium.launch({ args: [
    "--autoplay-policy=document-user-activation-required",
    "--disable-features=PreloadMediaEngagementData,MediaEngagementBypassAutoplayPolicies",
  ] });
  try {
    const page = await browser.newPage();
    await page.addInitScript(observeAudio);
    // Locator/CDP evaluations can grant activation: first observe a genuine native rejection.
    const rejected = page.waitForEvent("console", (message) => message.text() === "Native media rejected: NotAllowedError");
    await page.goto("http://127.0.0.1:3100/templates/moonlit-garden");
    await rejected;
    const toggle = page.frameLocator("iframe:visible").first().locator(".wedding-music-toggle");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    const calls = await page.evaluate(() => window.musicTestPlayCalls);
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => window.musicTestPlayCalls)).toBe(calls);
    await toggle.click();
    await advancing(page);
    await toggle.click();
    await visibility(page, true);
    await visibility(page, false);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    expect(await activeCount(page)).toBe(0);
  } finally { await browser.close(); }
});

test("using a template starts its new editor player inside the original trusted click", async ({ page }) => {
  await page.addInitScript(() => {
    const NativeAudio = window.Audio;
    window.Audio = class extends NativeAudio {
      play() { this.dataset.trustedPlay ??= String(navigator.userActivation.isActive); return super.play(); }
    };
  });
  await page.goto("/templates/moonlit-garden");
  await page.getByRole("button", { name: "Dùng mẫu này", exact: true }).click();
  await expect(page).toHaveURL(/\/editor\/[0-9a-f-]{36}/);
  await advancing(page);
  const audio = await page.evaluateHandle(() => window.musicTestAudio!.find((audio) => !audio.paused)!);
  expect(await audio.evaluate((audio) => audio.dataset.trustedPlay)).toBe("true");
  await expect.poll(() => activeCount(page)).toBe(1);
  await audio.dispose();
});
