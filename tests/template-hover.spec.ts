import { expect, test } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { favoriteKey } from "../src/lib/template-preferences";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.Audio;
    let audioCount = 0;
    Object.defineProperty(window, "thumbnailAudioCount", { get: () => audioCount });
    window.Audio = class extends original {
      constructor(src?: string) { super(src); audioCount++; }
    };
  });
});

test("homepage and collection hover lazily render every template, silently, without moving the page", async ({ page }) => {
  test.setTimeout(90000);
  for (const path of ["/", "/templates"]) {
    await page.goto(path);
    await expect(page.locator(".template-hover-frame")).toHaveCount(0);
    for (const template of templates) {
      const card = page.locator(".template-card:visible").filter({ has: page.getByRole("link", { name: `Xem chi tiết mẫu ${template.name}`, exact: true }) });
      if (!(await card.count())) continue;
      await card.scrollIntoViewIfNeeded();
      await page.mouse.move(0, 0);
      await card.locator(".template-preview-thumbnail").hover();
      const y = await page.evaluate(() => window.scrollY);
      await expect(card.locator(".template-thumbnail-viewport")).toHaveClass(/is-ready/);
      await expect(page.locator(".template-hover-frame")).toHaveCount(1);
      const frame = page.frames().find((item) => new URL(item.url()).pathname === `/thumbnail/${template.slug}`)!;
      for (const selector of [".wedding-hero", ".wedding-calendar", "#events", ".story-section", ".wedding-gallery", "#rsvp", ".gift-section", ".wedding-closing"]) {
        await expect(frame.locator(selector)).toHaveCount(1);
      }
      await expect(frame.locator("audio, .wedding-music-toggle, .demo-toolbar, .demo-playback-controls, .wedding-motion-control, .editor-app")).toHaveCount(0);
      expect(await frame.evaluate(() => Reflect.get(window, "thumbnailAudioCount"))).toBe(0);
      await expect(frame.locator(".invitation-thumbnail-content")).toHaveAttribute("inert", "");
      await expect.poll(() => frame.evaluate(() => window.scrollY)).toBeGreaterThan(10);
      expect(await page.evaluate(() => window.scrollY)).toBe(y);
      await page.mouse.move(0, 0);
      await expect(page.locator(".template-hover-frame")).toHaveCount(0);
      expect(frame.isDetached()).toBe(true);
      await expect(card.locator(".template-cover")).toBeVisible();
    }
  }
});

test("brief hover cancels before mounting; reentry resets; visual zoom does not resize the grid", async ({ page }, testInfo) => {
  await page.goto("/templates");
  const card = page.locator(".template-card:visible").first();
  await card.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  const dimensions = await card.evaluate((element) => [element.clientWidth, element.clientHeight]);
  await card.hover();
  await page.waitForTimeout(100);
  await expect(page.locator(".template-hover-frame")).toHaveCount(0);
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
  await expect(page.locator(".template-hover-frame")).toHaveCount(0);
  await card.hover();
  await expect(card.locator(".template-thumbnail-viewport")).toHaveClass(/is-ready/);
  await expect.poll(() => card.locator(".template-thumbnail-viewport").evaluate((element) => getComputedStyle(element).transform)).toBe("matrix(1.03, 0, 0, 1.03, 0, 0)");
  await expect(card.locator(".template-image-wrap")).toHaveCSS("transform", "none");
  expect(await card.evaluate((element) => [element.clientWidth, element.clientHeight])).toEqual(dimensions);
  await page.screenshot({ path: testInfo.outputPath("template-hover-desktop.png") });
  await page.mouse.move(0, 0);
  await expect(page.locator(".template-hover-frame")).toHaveCount(0);
  await expect(card.locator(".template-thumbnail-viewport")).toHaveCSS("transform", "none");
  await card.hover();
  await expect(card.locator(".template-thumbnail-viewport")).toHaveClass(/is-ready/);
  const frame = page.frames().find((item) => item.url().includes("/thumbnail/"))!;
  expect(await frame.evaluate(() => window.scrollY)).toBeLessThan(50);
  await page.getByRole("button", { name: "Tối giản", exact: true }).click();
  await expect(page.locator(".template-hover-frame")).toHaveCount(0);
});

test("the full rendered document reaches its bottom and smoothly restarts at the cover", async ({ page }) => {
  test.setTimeout(90000);
  await page.clock.install();
  await page.goto("/templates");
  const card = page.locator(".template-card:visible").first();
  await card.hover();
  await expect(card.locator(".template-thumbnail-viewport")).toHaveClass(/is-ready/);
  const frame = page.frames().find((item) => item.url().includes("/thumbnail/"))!;
  const start = await frame.evaluate(() => window.scrollY);
  const scale = await card.locator("iframe").evaluate((element) => Number(element.style.zoom));
  await page.clock.runFor(1000);
  const moved = await frame.evaluate(() => window.scrollY) - start;
  expect(moved).toBeGreaterThan(75 / scale);
  expect(moved).toBeLessThan(85 / scale);
  for (let seconds = 0; seconds < 300 && await card.locator("iframe").getAttribute("data-scroll-phase") !== "restart"; seconds++) {
    await page.clock.runFor(1000);
  }
  await expect(card.locator("iframe")).toHaveAttribute("data-scroll-phase", "restart");
  const bottom = await frame.evaluate(() => window.scrollY);
  expect(bottom).toBeGreaterThan(1000);
  await page.clock.runFor(1300);
  expect(await frame.evaluate(() => window.scrollY)).toBeLessThan(bottom);
});

test("desktop thumbnail navigates to Detail while explicit preview and favorites remain available", async ({ page }) => {
  await page.goto("/templates");
  await page.getByRole("link", { name: "Xem chi tiết mẫu Dear Love", exact: true }).click();
  await expect(page).toHaveURL("/templates/dear-love");
  await page.goto("/templates");
  const card = page.locator(".template-card:visible").filter({ has: page.getByRole("link", { name: "Xem chi tiết mẫu Dear Love", exact: true }) });
  await card.getByRole("button", { name: "Xem trước", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Xem trước mẫu thiệp" })).toBeVisible();
  await expect(page.locator(".template-hover-frame")).toHaveCount(0);
  await page.getByRole("button", { name: "Đóng bản xem trước" }).click();
  await page.evaluate((key) => {
    localStorage.setItem(key, JSON.stringify(["dear-love"]));
    window.dispatchEvent(new Event("hy-studio-storage"));
  }, favoriteKey);
  await page.getByRole("button", { name: "Đã lưu", exact: true }).click();
  await expect(page.locator(".template-card:visible")).toHaveCount(1);
  await expect(page.locator(".template-card:visible .template-meta h3")).toHaveText("Dear Love");
});

test("rapid card switching keeps one renderer and blur cancels its lifecycle", async ({ page }) => {
  await page.goto("/templates");
  const cards = page.locator(".template-card:visible");
  await cards.nth(0).hover();
  await expect(cards.nth(0).locator(".template-thumbnail-viewport")).toHaveClass(/is-ready/);
  const first = page.frames().find((item) => item.url().includes("/thumbnail/"))!;
  await cards.nth(1).hover();
  await expect(cards.nth(1).locator(".template-thumbnail-viewport")).toHaveClass(/is-ready/);
  await expect(page.locator(".template-hover-frame")).toHaveCount(1);
  expect(first.isDetached()).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(page.locator(".template-hover-frame")).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(page.locator(".template-hover-frame")).toHaveCount(0);
});

test("reduced motion disables mounting and zoom, including when toggled during a preview", async ({ page }) => {
  await page.goto("/templates");
  const card = page.locator(".template-card:visible").first();
  await card.hover();
  await expect(card.locator(".template-thumbnail-viewport")).toHaveClass(/is-ready/);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator(".template-hover-frame")).toHaveCount(0);
  await page.mouse.move(0, 0);
  await card.hover();
  await page.waitForTimeout(400);
  await expect(page.locator(".template-hover-frame")).toHaveCount(0);
  expect(await card.locator(".template-image-wrap").evaluate((element) => getComputedStyle(element).transform)).toBe("none");
  await expect(card.locator(".template-thumbnail-viewport")).toHaveCSS("transform", "none");
});

test("shared cards retain 3:4 rounded frames across storefront, recommendations and saved templates", async ({ page }, testInfo) => {
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const path of ["/", "/templates", "/templates/dear-love"]) {
      await page.goto(path);
      const cards = page.locator(".template-card:visible");
      await expect(cards.first()).toBeVisible();
      const frames = await cards.locator(".template-image-wrap").evaluateAll((elements) => elements.map((element) => {
        const outer = element.getBoundingClientRect();
        const link = element.querySelector(".template-preview-thumbnail")!;
        const inner = link.getBoundingClientRect();
        const style = getComputedStyle(element);
        return { width: outer.width, height: outer.height, radius: style.borderRadius, overflow: style.overflow,
          innerRadius: getComputedStyle(link).borderRadius, inset: inner.left - outer.left };
      }));
      for (const frame of frames) {
        expect(frame.width / frame.height).toBeCloseTo(3 / 4, 2);
        expect(frame.height).toBeCloseTo(frames[0].height, 0);
        expect(frame.radius).toBe("16px");
        expect(frame.innerRadius).toBe("10px");
        expect(frame.overflow).toBe("hidden");
        expect(frame.inset).toBeGreaterThanOrEqual(10);
        expect(frame.inset).toBeLessThanOrEqual(11);
      }
      const columns = await cards.first().evaluate((element) => getComputedStyle(element.parentElement!).gridTemplateColumns.split(" ").length);
      if (width === 1440) expect(columns).toBe(3);
      if (width <= 390) expect(columns).toBe(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  }
  await page.goto("/templates");
  await page.evaluate((key) => {
    localStorage.setItem(key, JSON.stringify(["dear-love"]));
    window.dispatchEvent(new Event("hy-studio-storage"));
  }, favoriteKey);
  await page.getByRole("button", { name: "Đã lưu", exact: true }).click();
  await expect(page.locator(".template-card:visible")).toHaveCount(1);
  await expect(page.locator(".template-card:visible .template-image-wrap")).toHaveCSS("aspect-ratio", "3 / 4");
  await page.screenshot({ path: testInfo.outputPath("rounded-template-card-mobile.png") });
});

test("touch keeps static covers and the existing tap-to-open modal", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 375, height: 800 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto("/templates");
  const cover = page.getByRole("link", { name: "Xem chi tiết mẫu Dear Love", exact: true });
  await cover.tap();
  await expect(page.getByRole("dialog", { name: "Xem trước mẫu thiệp" })).toBeVisible();
  await expect(page.locator(".template-hover-frame")).toHaveCount(0);
  await expect(page).toHaveURL("/templates");
  await context.close();
});
