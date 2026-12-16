import { expect, test, type Frame, type Page } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { activeCount, observeAudio } from "./wedding-music-fixture";

async function preview(page: Page) {
  const iframe = page.locator(".detail-live-preview iframe");
  await expect(iframe).toBeVisible();
  const frame = await (await iframe.elementHandle())!.contentFrame();
  if (!frame) throw new Error("Missing Detail invitation");
  await expect(frame.locator(".floating-wishes")).toBeVisible();
  await expect(page.locator(".detail-live-controls, .detail-live-status")).toHaveCount(0);
  await expect(frame.locator(".wedding-animation-controls, .demo-auto-controls")).toHaveCount(0);
  return frame;
}

async function command(page: Page, value: string) {
  await page.locator(".detail-live-preview iframe").evaluate((element: HTMLIFrameElement, command) => {
    const url = new URL(element.src);
    element.contentWindow!.postMessage({
      channel: "hy-preview/v1", type: "command", session: url.searchParams.get("previewSession"),
      slug: url.pathname.split("/").pop(), command,
    }, location.origin);
  }, value);
}

async function scrollPosition(frame: Frame) { return frame.evaluate(() => scrollY); }

test.beforeEach(async ({ page }) => {
  await page.addInitScript(observeAudio);
});

for (const [index, template] of templates.entries()) {
  test(`${template.slug}: real pointer and Vietnamese input work inside the uncluttered phone preview`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: index % 2 ? 1440 : 390, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`/templates/${template.slug}`);
    const frame = await preview(page);
    const iframe = page.locator(".detail-live-preview iframe");
    const music = frame.locator(".wedding-music-toggle");
    await expect(music).toHaveCount(1);
    const phone = await iframe.boundingBox();
    const icon = await music.boundingBox();
    expect(icon!.x + icon!.width).toBeLessThanOrEqual(phone!.x + phone!.width);
    expect(icon!.y - phone!.y).toBeGreaterThanOrEqual(11);
    expect(icon!.y - phone!.y).toBeLessThanOrEqual(13);
    expect(phone!.x + phone!.width - icon!.x - icon!.width).toBeCloseTo(12, 0);
    const parentScroll = await page.evaluate(() => scrollY);
    await expect.poll(() => scrollPosition(frame), { timeout: 10000 }).toBeGreaterThan(5);
    expect(await page.evaluate(() => scrollY)).toBe(parentScroll);
    const trigger = frame.getByRole("button", { name: "Mở hộp lời chúc", exact: true });
    const triggerBounds = await trigger.boundingBox();
    expect(triggerBounds!.y).toBeGreaterThan(icon!.y + icon!.height);
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName, {
      x: triggerBounds!.x + triggerBounds!.width / 2, y: triggerBounds!.y + triggerBounds!.height / 2,
    })).toBe("IFRAME");
    await trigger.click();
    const form = frame.locator(".wish-compose[open]");
    await expect(form).toBeVisible();
    const bounds = await form.boundingBox();
    expect(bounds!.y).toBeGreaterThanOrEqual(phone!.y);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(phone!.y + phone!.height);
    const pausedAt = await scrollPosition(frame);
    const name = form.getByLabel("Tên trên lời chúc");
    const message = form.getByLabel("Lời chúc nổi");
    await name.click();
    await expect(name).toBeFocused();
    await name.pressSequentially("Linh ");
    await name.dispatchEvent("compositionstart");
    await name.fill("Linh Nguyễn");
    await name.dispatchEvent("compositionend", { data: "Nguyễn" });
    await message.click();
    await expect(message).toBeFocused();
    await message.pressSequentially("Happy Wedding! ");
    await message.dispatchEvent("compositionstart");
    await message.fill("Chúc hai bạn trăm năm hạnh phúc, mãi yêu thương nhau!");
    await message.dispatchEvent("compositionend", { data: "nhau!" });
    await message.press("Space");
    await page.waitForTimeout(300);
    expect(await scrollPosition(frame)).toBe(pausedAt);
    await expect(name).toHaveValue("Linh Nguyễn");
    await form.getByRole("button", { name: "Gửi lời chúc", exact: true }).click();
    await expect(form).toHaveCount(0);
    await expect(frame.locator(".floating-wish-bubble").last()).toContainText("Linh Nguyễn");
    await expect(frame.locator(".floating-wish-bubble").last()).toContainText("Chúc hai bạn trăm năm");
    await expect(frame.locator(".guestbook-entries")).toContainText("Linh Nguyễn");
    await expect.poll(() => scrollPosition(frame), { timeout: 7000 }).toBeGreaterThan(pausedAt + 5);
    expect(await frame.evaluate(() => Object.keys(localStorage).filter((key) => key.endsWith(":guestbook")))).toEqual([]);
    if (template.slug === "dear-love") await page.locator(".detail-live-preview:has(iframe):visible").screenshot({ path: testInfo.outputPath("detail-wishes.png") });
    expect(errors).toEqual([]);
  });
}

test("manual pause survives composer; music toggle does not stop scrolling or duplicate audio", async ({ page }) => {
  await page.goto("/templates/dear-love");
  const frame = await preview(page);
  const toggle = frame.locator(".wedding-music-toggle");
  await expect.poll(() => activeCount(page)).toBe(1);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => activeCount(page)).toBe(0);
  await expect.poll(() => scrollPosition(frame), { timeout: 10000 }).toBeGreaterThan(10);
  await toggle.click();
  await expect.poll(() => activeCount(page)).toBe(1);
  await frame.locator("main").dispatchEvent("touchstart");
  const paused = await scrollPosition(frame);
  await frame.getByRole("button", { name: "Mở hộp lời chúc", exact: true }).click();
  await frame.getByRole("button", { name: "Đóng hộp lời chúc", exact: true }).click();
  await page.waitForTimeout(400);
  expect(await scrollPosition(frame)).toBe(paused);
  expect(await activeCount(page)).toBe(1);
  expect(await page.evaluate(() => window.musicTestAudio?.length)).toBe(1);
});

test("preview loops, suspends offscreen and survives page lifecycle without toolbar controls", async ({ page }) => {
  await page.goto("/templates/dear-love");
  const frame = await preview(page);
  await expect.poll(() => scrollPosition(frame), { timeout: 10000 }).toBeGreaterThan(15);
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  await page.waitForTimeout(100);
  const hidden = await scrollPosition(frame);
  await page.waitForTimeout(300);
  expect(await scrollPosition(frame)).toBe(hidden);
  await page.locator(".detail-live-preview:has(iframe):visible").scrollIntoViewIfNeeded();
  await expect.poll(() => scrollPosition(frame)).toBeGreaterThan(hidden);
  await frame.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  const suspended = await scrollPosition(frame);
  await page.waitForTimeout(300);
  expect(await scrollPosition(frame)).toBe(suspended);
  await frame.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await expect.poll(() => scrollPosition(frame)).toBeGreaterThan(suspended);
  await command(page, "pause");
  await frame.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  const bottom = await scrollPosition(frame);
  await command(page, "play");
  await expect.poll(() => scrollPosition(frame), { timeout: 15000 }).toBeLessThan(bottom / 2);
  await expect.poll(() => scrollPosition(frame), { timeout: 8000 }).toBeLessThan(5);
  expect(frame.isDetached()).toBe(false);
  await expect(page.locator(".detail-live-preview iframe")).toHaveCount(1);
});

test("reduced motion keeps content and wishes usable without automatic scrolling", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/templates/secret-garden");
  const frame = await preview(page);
  const before = await scrollPosition(frame);
  await page.waitForTimeout(2300);
  expect(await scrollPosition(frame)).toBe(before);
  await frame.getByRole("button", { name: "Mở hộp lời chúc", exact: true }).click();
  await expect(frame.locator(".wish-compose[open]")).toBeVisible();
  await frame.getByRole("button", { name: "Đóng hộp lời chúc", exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("small phone sheet scrolls locally and closing it resumes the previous presentation", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/templates/dear-love");
  const frame = await preview(page);
  await expect.poll(() => scrollPosition(frame), { timeout: 10000 }).toBeGreaterThan(5);
  await frame.getByRole("button", { name: "Mở hộp lời chúc", exact: true }).click();
  const form = frame.locator(".wish-compose[open]");
  await expect(form).toBeVisible();
  const paused = await scrollPosition(frame);
  await form.getByLabel("Tên trên lời chúc").fill("Khách mời");
  await form.getByLabel("Lời chúc nổi").fill("Chúc mừng hạnh phúc!");
  await form.getByRole("button", { name: "Gửi lời chúc", exact: true }).scrollIntoViewIfNeeded();
  expect(await scrollPosition(frame)).toBe(paused);
  const bounds = await form.getByRole("button", { name: "Gửi lời chúc", exact: true }).boundingBox();
  const phone = await page.locator(".detail-live-preview iframe").boundingBox();
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(phone!.y + phone!.height);
  await form.getByRole("button", { name: "Đóng hộp lời chúc", exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect.poll(() => scrollPosition(frame)).toBeGreaterThan(paused + 5);
  await frame.getByRole("button", { name: "Mở hộp lời chúc", exact: true }).click();
  await expect(frame.locator(".wish-compose[open]")).toBeVisible();
  await page.locator(".detail-live-preview:has(iframe):visible").screenshot({ path: testInfo.outputPath("small-phone-wish-form.png") });
});
