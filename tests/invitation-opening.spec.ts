import { expect, test } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { weddingForTemplate } from "../src/lib/wedding";
import { defaultPresentation } from "../src/lib/wedding-document";
import { activeCount, observeAudio } from "./wedding-music-fixture";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(observeAudio);
  await page.clock.setFixedTime(new Date("2026-12-01T10:00:00Z"));
});

for (const template of templates) {
  test(`${template.slug}: demo opens once and editor and detail render immediately`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`/demo/${template.slug}`);
    const opening = page.getByRole("region", { name: "Mở lời mời cưới" });
    await expect(opening).toBeVisible();
    const { groom, bride } = weddingForTemplate(template).couple;
    await expect(opening.getByRole("heading", { name: `${groom.name} & ${bride.name}` })).toBeVisible();
    await expect(opening).toContainText("18/12/2027");
    await expect(page.locator(".wedding-hero, #rsvp, .floating-wishes")).toHaveCount(0);
    await expect.poll(() => activeCount(page)).toBe(0);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe("hidden");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await opening.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await expect(opening).toHaveCount(0);
    await expect(page.locator(".wedding-hero")).toBeVisible();
    await expect.poll(() => activeCount(page)).toBe(1);
    await page.locator("#rsvp").scrollIntoViewIfNeeded();
    await page.locator("#rsvp").getByRole("checkbox").first().check();
    await expect(page.locator("#rsvp").getByRole("checkbox").first()).toBeChecked();
    await expect(opening).toHaveCount(0);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe("hidden");
    await page.goto(`/templates/${template.slug}`);
    const detail = page.frameLocator(".detail-live-preview:visible iframe");
    await expect(detail.locator(".wedding-hero")).toHaveCount(1);
    await expect(detail.locator(".wedding-opening")).toHaveCount(0);
    await page.goto(`/editor/${template.slug}`);
    const editor = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible');
    await expect(editor.locator(".wedding-hero")).toHaveCount(1);
    await expect(editor.locator(".wedding-opening")).toHaveCount(0);
  });
}

test("full preview requires opening, while quick preview and hover stay direct", async ({ page }) => {
  await page.goto("/");
  const card = page.locator(".template-card:visible").filter({ has: page.getByRole("link", { name: "Xem chi tiết mẫu Dear Love" }) });
  await card.hover();
  await expect(page.locator(".template-hover-frame")).toBeAttached();
  await card.getByRole("button", { name: "Xem trước", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Xem trước mẫu thiệp" });
  await expect(modal.frameLocator("iframe").locator(".wedding-hero")).toHaveCount(1);
  await expect(modal.frameLocator("iframe").locator(".wedding-opening")).toHaveCount(0);
  await page.goto("/editor/dear-love");
  const popupPromise = page.waitForEvent("popup");
  await page.locator(".editor-app:visible").getByRole("link", { name: "Xem trước" }).click();
  const popup = await popupPromise;
  await expect(popup.getByRole("button", { name: "Mở thiệp cưới" })).toBeVisible();
  await popup.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(popup.locator(".wedding-hero")).toBeVisible();
});

test("new sessions reopen and navigation releases scroll and audio", async ({ page }) => {
  await page.goto("/demo/dear-love");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator(".wedding-hero")).toBeVisible();
  await expect.poll(() => activeCount(page)).toBe(1);
  await page.reload();
  await expect(page.getByRole("button", { name: "Mở thiệp cưới" })).toBeVisible();
  await expect.poll(() => activeCount(page)).toBe(0);
  await page.goto("/");
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe("hidden");
  await expect.poll(() => activeCount(page)).toBe(0);
  await page.goto("/demo/hy-su");
  await expect(page.getByRole("button", { name: "Mở thiệp cưới" })).toBeVisible();
});

test("opening respects disabled music", async ({ page }) => {
  const settings = defaultPresentation("dear-love");
  await page.addInitScript((value) => localStorage.setItem("hy:presentation:dear-love:v1", JSON.stringify(value)), {
    ...settings, music: { ...settings.music, enabled: false },
  });
  await page.goto("/demo/dear-love");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator(".wedding-hero")).toBeVisible();
  await expect(page.locator(".wedding-music-toggle")).toHaveCount(0);
  expect(await page.evaluate(() => window.musicTestPlayCalls)).toBe(0);
});

test("manual music starts on opening and stays paused after a guest pauses it", async ({ page }) => {
  const settings = defaultPresentation("dear-love");
  await page.addInitScript((value) => localStorage.setItem("hy:presentation:dear-love:v1", JSON.stringify(value)), {
    ...settings, music: { ...settings.music, start: "manual" },
  });
  await page.goto("/demo/dear-love");
  await expect.poll(() => activeCount(page)).toBe(0);
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect.poll(() => activeCount(page)).toBe(1);
  await page.getByRole("button", { name: "Tắt nhạc nền" }).click();
  await expect.poll(() => activeCount(page)).toBe(0);
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(300);
  await expect.poll(() => activeCount(page)).toBe(0);
  await expect(page.locator(".wedding-opening")).toHaveCount(0);
});
