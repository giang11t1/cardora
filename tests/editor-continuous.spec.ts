import { expect, test } from "@playwright/test";
import { advancing, observeAudio } from "./wedding-music-fixture";

const slugs = ["hy-su", "the-eternity", "dear-love", "love-letter", "our-film", "just-married", "the-vow", "secret-garden", "amour"];
const title = 'iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]';

test("all shared editors render a content-sized continuous invitation", async ({ page }) => {
  for (const slug of slugs) {
    await page.goto(`/editor/${slug}`);
    const iframe = page.locator(title);
    const frame = page.frameLocator(title);
    await expect(frame.locator(".invitation-theme")).toHaveAttribute("data-continuous-editor", "true");
    await expect.poll(() => iframe.evaluate((element) => {
      const frame = element as HTMLIFrameElement;
      return Math.abs(frame.clientHeight - frame.contentDocument!.body.getBoundingClientRect().height);
    })).toBeLessThanOrEqual(1);
    expect(await iframe.evaluate((element) => element.clientHeight)).toBeGreaterThan(3000);
    expect(await iframe.evaluate((element) => {
      const child = (element as HTMLIFrameElement).contentWindow!;
      return child.document.documentElement.scrollHeight <= child.innerHeight + 1 && child.scrollY === 0;
    })).toBe(true);
    const scroll = page.locator(".editor-canvas-scroll");
    await scroll.evaluate((element) => element.scrollTo({ top: element.scrollHeight, behavior: "instant" }));
    await expect.poll(() => frame.locator(".wedding-closing").evaluate((element) => {
      const iframe = window.frameElement!;
      const workspace = iframe.closest(".editor-canvas-scroll")!;
      const scale = iframe.getBoundingClientRect().width / (iframe as HTMLElement).offsetWidth;
      const bottom = iframe.getBoundingClientRect().top + element.getBoundingClientRect().bottom * scale;
      return bottom <= workspace.getBoundingClientRect().bottom && bottom > workspace.getBoundingClientRect().top;
    })).toBe(true);
    await expect(page.locator(".editor-topbar")).toBeInViewport();
    await expect(page.locator(".editor-quick-toggle")).toBeInViewport();
  }
});

test("quick selection scrolls the workspace and exposes editing controls above the strip", async ({ page }) => {
  await page.goto("/editor/dear-love");
  const frame = page.frameLocator(title);
  await page.getByRole("button", { name: /Thay ảnh nhanh/ }).click();
  await page.getByRole("button", { name: "Xem ảnh 3 trong album" }).click();
  const target = frame.locator('[data-gallery-image-id="photo-2"]');
  await expect(target).toHaveAttribute("data-editor-selected", "true");
  await expect.poll(() => page.locator(".editor-canvas-scroll").evaluate((element) => element.scrollTop)).toBeGreaterThan(1000);
  await expect(target).toBeInViewport();
  await expect(frame.locator("#editor-image-toolbar")).toBeInViewport();
  expect(await frame.locator("html").evaluate(() => window.scrollY)).toBe(0);
  await target.click();
  await expect(frame.getByRole("dialog", { name: "Album ảnh cưới" })).toHaveCount(0);
  await page.getByRole("button", { name: "Mở lại thiệp từ đầu" }).click();
  await expect.poll(() => page.locator(".editor-canvas-scroll").evaluate((element) => element.scrollTop)).toBe(0);
});

test("mobile canvas fills the workspace without horizontal scrolling, including zoom", async ({ page }) => {
  for (const width of [320, 375, 430]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/editor/dear-love");
    const iframe = page.locator(title);
    await expect(page.frameLocator(title).locator(".invitation-theme")).toHaveAttribute("data-continuous-editor", "true");
    await expect.poll(() => iframe.evaluate((element) => element.getBoundingClientRect().width)).toBe(width);
    await page.getByRole("button", { name: "Phóng to", exact: true }).click();
    expect(await page.locator(".editor-canvas-scroll").evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test("workspace scrolling drives reveal and road progress while decorations follow its viewport", async ({ page }) => {
  await page.goto("/editor/just-married");
  const frame = page.frameLocator(title);
  await expect(frame.locator(".invitation-theme")).toHaveAttribute("data-continuous-editor", "true");
  await expect.poll(() => page.locator(title).evaluate((element) => element.clientHeight)).toBeGreaterThan(3000);
  const road = frame.locator('[data-testid="wedding-road"]');
  const car = road.locator('g[style*="offset-path"]');
  await expect(car).toBeAttached();
  const before = await car.evaluate((element) => getComputedStyle(element).offsetDistance);
  await road.scrollIntoViewIfNeeded();
  await expect(road).toBeInViewport();
  await expect.poll(() => car.evaluate((element) => getComputedStyle(element).offsetDistance)).not.toBe(before);
  await expect(road.locator(".road-hearts-active")).toBeAttached();
  await expect(frame.locator(".wedding-ambient")).toBeInViewport();
  expect(await frame.locator(".wedding-ambient").evaluate((element) => {
    const root = getComputedStyle(element.closest(".invitation-theme")!);
    return Math.abs(element.getBoundingClientRect().height - parseFloat(root.getPropertyValue("--editor-viewport-height")) ) < 1
      && getComputedStyle(element).pointerEvents === "none";
  })).toBe(true);
});

test("music controls remain clickable and playback survives workspace scrolling and tool changes", async ({ page }) => {
  await page.addInitScript(observeAudio);
  await page.goto("/editor/just-married");
  const frame = page.frameLocator(title);
  await expect(frame.locator(".invitation-theme")).toHaveAttribute("data-continuous-editor", "true");
  await expect.poll(() => page.evaluate(() => window.musicTestAudio?.some((audio) => audio.readyState >= 2))).toBe(true);
  const toggle = frame.locator(".wedding-music-toggle");
  await expect(toggle).toBeInViewport();
  if (await toggle.getAttribute("aria-pressed") === "true") {
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
  }
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await advancing(page);
  await page.getByRole("button", { name: /Thay ảnh nhanh/ }).click();
  await page.getByRole("button", { name: "Xem ảnh 3 trong album" }).click();
  await expect(toggle).toBeInViewport();
  await advancing(page);
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hiệu ứng", exact: true }).click();
  await advancing(page);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
});

test("calendar replay scrolls the workspace and personalization updates the canvas height", async ({ page }) => {
  await page.goto("/editor/dear-love");
  const frame = page.frameLocator(title);
  const iframe = page.locator(title);
  await expect(frame.locator(".invitation-theme")).toHaveAttribute("data-continuous-editor", "true");
  await expect.poll(() => iframe.evaluate((element) => element.clientHeight)).toBeGreaterThan(3000);
  const nav = page.getByRole("navigation", { name: "Công cụ thiết kế" });
  await nav.getByRole("button", { name: "Tiện ích", exact: true }).click();
  await page.getByRole("button", { name: "Chạy thử hiệu ứng lịch", exact: true }).click();
  await expect(frame.locator("#wedding-calendar")).toBeInViewport();
  expect(await frame.locator("html").evaluate(() => window.scrollY)).toBe(0);
  const before = await iframe.evaluate((element) => element.clientHeight);
  await nav.getByRole("button", { name: "Thông tin", exact: true }).click();
  await page.getByRole("button", { name: "Chọn mẫu & cá nhân hóa" }).click();
  await page.getByLabel("Lời cảm ơn", { exact: true }).uncheck();
  await expect(frame.locator(".wedding-closing")).toHaveCount(0);
  await expect.poll(() => iframe.evaluate((element) => element.clientHeight)).toBeLessThan(before);
});
