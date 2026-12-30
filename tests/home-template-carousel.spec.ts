import { expect, test } from "@playwright/test";
import { reunionEnabled, templates } from "../src/lib/catalog";

async function collection(page: import("@playwright/test").Page) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#collection .home-carousel-row:visible")).toBeVisible();
  const width = page.viewportSize()!.width;
  await expect(page.locator("#collection .home-carousel-row:visible")).toHaveAttribute("data-per-view", String(width >= 1024 ? 4 : width >= 640 ? 3 : width >= 375 ? 1.5 : 1.2));
  await expect(page.locator("#collection .home-carousel-row:visible")).toHaveAttribute("data-offset", /.+/);
  await page.evaluate(() => {
    const collection = document.querySelector("#collection")!;
    window.scrollTo({ top: window.scrollY + collection.getBoundingClientRect().top - 100, behavior: "instant" });
  });
  await page.mouse.move(0, 0);
  return page.locator("#collection .home-carousel-row:visible");
}

async function hoverCard(page: import("@playwright/test").Page, card: import("@playwright/test").Locator) {
  const bounds = (await card.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + 50);
}

for (const [width, count] of [[1440, 4], [820, 3], [390, 1.5], [375, 1.5], [374, 1.2], [320, 1.2]]) {
  test(`${width}px displays ${count} consistent cards without page overflow`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    const row = await collection(page);
    const slides = row.locator('.home-carousel-slide[aria-hidden="false"]');
    await expect.poll(() => slides.count()).toBeGreaterThanOrEqual(Math.ceil(count));
    expect(await slides.count()).toBeLessThanOrEqual(Math.ceil(count) + 1);
    const sizes = await slides.evaluateAll((elements) => elements.map((element) => {
      const card = element.querySelector(".template-card")!.getBoundingClientRect();
      const cover = element.querySelector(".template-cover")!.getBoundingClientRect();
      return { x: card.x, y: card.y, width: card.width, height: card.height, ratio: cover.width / cover.height };
    }));
    expect(Math.max(...sizes.map((item) => item.width)) - Math.min(...sizes.map((item) => item.width))).toBeLessThan(1);
    expect(Math.max(...sizes.map((item) => item.height)) - Math.min(...sizes.map((item) => item.height))).toBeLessThan(1);
    expect(new Set(sizes.map((item) => item.y)).size).toBe(1);
    sizes.forEach((size) => expect(size.ratio).toBeCloseTo(.75, 2));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const colors = await page.locator("#collection").evaluate((section) => ({
      width: section.getBoundingClientRect().width,
      heading: getComputedStyle(section.querySelector("h2")!).color,
      price: getComputedStyle(section.querySelector(".template-price > span")!).color,
      selected: getComputedStyle(section.querySelector('.filter-tabs button[aria-pressed="true"]')!).backgroundColor,
      gradient: getComputedStyle(section).backgroundImage,
    }));
    expect(colors.width).toBe(width);
    expect(colors.heading).toBe("rgb(255, 244, 229)");
    expect(colors.price).toBe("rgb(255, 244, 229)");
    expect(colors.selected).toBe("rgb(255, 244, 229)");
    expect(colors.gradient).toContain("linear-gradient");
    await expect(page.getByRole("heading", { name: "Mỗi lời mời, một dấu ấn riêng.", exact: true })).toBeVisible();
    const textFits = await slides.locator(".template-meta h3").evaluateAll((elements) => elements.every((element) => element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight));
    expect(textFits).toBe(true);
    if (width < 640) {
      const geometry = await slides.first().evaluate((element) => {
        const box = (selector: string) => element.querySelector(selector)!.getBoundingClientRect();
        const card = box(".template-image-wrap"), preview = box(".template-thumbnail-viewport"), cover = box(".template-cover");
        const badge = element.querySelector(".template-badge")?.getBoundingClientRect(), plan = box(".template-plan-badge"), actions = box(".template-actions");
        return { cardWidth: card.width, previewWidth: preview.width, previewHeight: preview.height, coverWidth: cover.width, coverHeight: cover.height,
          badgesSeparate: !badge || badge.right <= plan.left, badgesAbove: Math.max(badge?.bottom ?? 0, plan.bottom) <= preview.top,
          actionsBelow: actions.top >= preview.bottom };
      });
      expect(geometry.cardWidth).toBeGreaterThan(width / count - 22);
      expect(geometry.previewHeight).toBeCloseTo(geometry.previewWidth * 4 / 3, 0);
      expect(geometry.coverWidth).toBeCloseTo(geometry.previewWidth, 0);
      expect(geometry.coverHeight).toBeCloseTo(geometry.previewHeight, 0);
      expect(geometry.badgesSeparate).toBe(true);
      expect(geometry.badgesAbove).toBe(true);
      expect(geometry.actionsBelow).toBe(true);
      if (width === 390) await page.locator("#collection").screenshot({ path: testInfo.outputPath("mobile-showcase.png") });
    }
    await expect(page.getByRole("link", { name: "Khám phá tất cả mẫu thiệp", exact: true })).toHaveAttribute("href", "/templates");
  });
}

for (const width of [320, 390]) {
  test(`${width}px fractional cards loop without gaps and resume after touch release`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    const row = await collection(page);
    const total = await row.locator(".home-carousel-indicators button").count();
    await row.getByRole("button", { name: `Đến mẫu thiệp ${total}`, exact: true }).click();
    await expect(row).toHaveAttribute("data-moving", "false");
    await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
    await page.mouse.move(0, 0);
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 1000));
    await page.clock.runFor(100);
    const step = await row.locator(".home-carousel-track").evaluate((element) =>
      element.querySelector(".home-carousel-slide")!.getBoundingClientRect().width + parseFloat(getComputedStyle(element).columnGap));
    const initial = Number(await row.getAttribute("data-offset"));
    await page.clock.runFor((total - initial) * step / 18 * 1000 - 100);
    const before = Number(await row.getAttribute("data-offset"));
    await page.clock.runFor(200);
    const after = Number(await row.getAttribute("data-offset"));
    expect(after).toBeLessThan(.1);
    expect((after + total - before) * step).toBeCloseTo(3.6, 0);
    const viewport = row.locator(".home-carousel-viewport");
    const bounds = (await viewport.boundingBox())!;
    const slides = await row.locator('.home-carousel-slide[aria-hidden="false"]').evaluateAll((elements) => elements.map((element) => {
      const rect = element.getBoundingClientRect(); return { left: rect.left, right: rect.right };
    }));
    expect(slides[0].left).toBeLessThanOrEqual(bounds.x + 1);
    expect(slides.at(-1)!.right).toBeGreaterThanOrEqual(bounds.x + bounds.width - 1);
    await viewport.dispatchEvent("touchstart", { touches: [{ identifier: 1, clientX: 100, clientY: 100 }] });
    await expect(row).toHaveAttribute("data-autoplay", "false");
    const held = await row.getAttribute("data-offset");
    await page.clock.runFor(1000);
    expect(await row.getAttribute("data-offset")).toBe(held);
    await viewport.dispatchEvent("touchend", { changedTouches: [{ identifier: 1, clientX: 100, clientY: 100 }] });
    await expect(row).toHaveAttribute("data-autoplay", "true");
    await page.clock.runFor(100);
    expect((Number(await row.getAttribute("data-offset")) - Number(held)) * step).toBeGreaterThan(1);
  });
}

test("mobile reduced-motion navigation reaches the fractional final position", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 1000 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const row = await collection(page);
  const indicators = row.locator(".home-carousel-indicators button");
  const total = await indicators.count();
  await indicators.last().click();
  await expect(row.getByRole("button", { name: "Mẫu thiệp tiếp theo", exact: true })).toBeDisabled();
  await expect(indicators.last()).toHaveAttribute("aria-current", "true");
  const bounds = (await row.locator(".home-carousel-viewport").boundingBox())!;
  const last = await row.locator('.home-carousel-slide[aria-hidden="false"]').last().boundingBox();
  expect(last!.x + last!.width).toBeCloseTo(bounds.x + bounds.width, 0);
  await row.getByRole("button", { name: "Mẫu thiệp trước", exact: true }).click();
  await expect(row).toHaveAttribute("data-position", String(total - 3));
});

test("scrolls at constant speed and resumes immediately from the exact hovered position", async ({ page }) => {
  const row = await collection(page);
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  await page.clock.runFor(100);
  const x = () => row.locator(".home-carousel-track").evaluate((element) => new DOMMatrixReadOnly(getComputedStyle(element).transform).m41);
  const start = await x();
  await page.clock.runFor(1000);
  const first = await x();
  await page.clock.runFor(1000);
  const second = await x();
  expect(start - first).toBeCloseTo(18, 0);
  expect(first - second).toBeCloseTo(18, 0);
  await hoverCard(page, row.locator('.home-carousel-slide[aria-hidden="false"]').first());
  await expect(row).toHaveAttribute("data-autoplay", "false");
  const held = await x();
  await page.clock.runFor(5000);
  expect(await x()).toBe(held);
  await page.mouse.move(0, 0);
  await expect(row).toHaveAttribute("data-autoplay", "true");
  expect(await x()).toBe(held);
  await page.clock.runFor(100);
  expect(held - await x()).toBeGreaterThan(1);
  expect(held - await x()).toBeLessThan(3);
  await row.getByRole("button", { name: "Mẫu thiệp tiếp theo", exact: true }).focus();
  const focused = await x();
  await page.clock.runFor(8500);
  expect(await x()).toBe(focused);
  await page.locator("#faq").scrollIntoViewIfNeeded();
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await expect(row).toHaveAttribute("data-autoplay", "false");
  await page.clock.runFor(8500);
  expect(await x()).toBe(focused);
});

test("wide showcase uses a 1440px container with side arrows and intact neighboring sections", async ({ page }) => {
  await page.setViewportSize({ width: 1695, height: 1000 });
  const row = await collection(page);
  const content = await page.locator(".home-showcase-content").boundingBox();
  expect(content!.width).toBe(1440);
  const viewport = await row.locator(".home-carousel-viewport").boundingBox();
  const previous = await row.getByRole("button", { name: "Mẫu thiệp trước", exact: true }).boundingBox();
  const next = await row.getByRole("button", { name: "Mẫu thiệp tiếp theo", exact: true }).boundingBox();
  expect(previous!.x + previous!.width).toBeLessThan(viewport!.x);
  expect(next!.x).toBeGreaterThan(viewport!.x + viewport!.width);
  expect(await page.locator(".studio-hero").evaluate((element) => element.closest(".home-invitation-showcase"))).toBeNull();
  await expect(page.locator(".site-header:visible")).toBeVisible();
});

test("arrows wrap seamlessly in both directions and indicators select a card", async ({ page }) => {
  const row = await collection(page);
  await row.getByRole("button", { name: "Mẫu thiệp trước", exact: true }).focus();
  await row.getByRole("button", { name: "Mẫu thiệp trước", exact: true }).click();
  await expect(row).toHaveAttribute("data-position", String(templates.length - 1));
  await expect(row).toHaveAttribute("data-moving", "false");
  await row.getByRole("button", { name: "Mẫu thiệp tiếp theo", exact: true }).click();
  await expect(row).toHaveAttribute("data-position", "0");
  await expect(row).toHaveAttribute("data-moving", "false");
  await row.getByRole("button", { name: "Đến mẫu thiệp 3", exact: true }).click();
  await expect(row).toHaveAttribute("data-position", "2");
  await expect(row).toHaveAttribute("data-moving", "false");
  const track = await row.locator(".home-carousel-track").boundingBox();
  const slide = await row.locator('.home-carousel-slide[aria-hidden="false"]').first().boundingBox();
  expect(track).not.toBeNull();
  const viewport = await row.locator(".home-carousel-viewport").boundingBox();
  const offset = Number(await row.getAttribute("data-offset"));
  const gap = await row.locator(".home-carousel-track").evaluate((element) => parseFloat(getComputedStyle(element).columnGap));
  expect(Math.abs(slide!.x - (viewport!.x - (offset % 1) * (slide!.width + gap)))).toBeLessThan(2);
});

test("filters reset position, small collections disable autoplay and empty favorites stay usable", async ({ page }) => {
  const row = await collection(page);
  await row.getByRole("button", { name: "Mẫu thiệp tiếp theo", exact: true }).click();
  await expect(row).toHaveAttribute("data-position", "1");
  await page.locator("#collection").getByRole("button", { name: "Truyền thống", exact: true }).click();
  await expect(row).toHaveAttribute("data-position", "0");
  await expect(row).toHaveAttribute("data-loop", "false");
  await expect(row.getByRole("button", { name: "Mẫu thiệp tiếp theo", exact: true })).toBeDisabled();
  await expect(row.getByRole("button", { name: "Tạm dừng tự chuyển mẫu" })).toHaveCount(0);
  await page.locator("#collection").getByRole("button", { name: "Đã lưu", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Chưa tìm thấy mẫu phù hợp." })).toBeVisible();
  await expect(row).toHaveAttribute("data-position", "0");
  await page.getByRole("button", { name: "Xem lại bộ sưu tập", exact: true }).click();
  await expect(row).toHaveAttribute("data-loop", "true");
});

test("mobile swipe advances a single card without opening its preview", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const row = await collection(page);
  const viewport = row.locator(".home-carousel-viewport");
  await viewport.evaluate((element) => {
    const touch = (x: number, y: number) => new Touch({ identifier: 1, target: element, clientX: x, clientY: y });
    element.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: [touch(280, 150)] }));
    element.dispatchEvent(new TouchEvent("touchmove", { bubbles: true, touches: [touch(150, 155)] }));
    element.dispatchEvent(new TouchEvent("touchend", { bubbles: true, changedTouches: [touch(150, 155)] }));
  });
  await expect(row).toHaveAttribute("data-position", "1");
  await expect(row).toHaveAttribute("data-moving", "false");
  await expect(page.locator(".live-preview-modal[open]")).toHaveCount(0);
});

test("holding a touch and hiding the document suspend autoplay", async ({ page }) => {
  const row = await collection(page);
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  await page.clock.runFor(100);
  const offset = () => row.getAttribute("data-offset");
  const viewport = row.locator(".home-carousel-viewport");
  await viewport.evaluate((element) => {
    const touch = new Touch({ identifier: 1, target: element, clientX: 280, clientY: 150 });
    element.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: [touch] }));
  });
  await expect(row).toHaveAttribute("data-autoplay", "false");
  const held = await offset();
  await page.clock.runFor(8500);
  expect(await offset()).toBe(held);
  await viewport.evaluate((element) => element.dispatchEvent(new TouchEvent("touchcancel", { bubbles: true })));
  await expect(row).toHaveAttribute("data-autoplay", "true");
  expect(await offset()).toBe(held);
  await page.clock.runFor(100);
  expect(Number(await offset())).toBeGreaterThan(Number(held));
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(row).toHaveAttribute("data-autoplay", "false");
  const hidden = await offset();
  await page.clock.runFor(8500);
  expect(await offset()).toBe(hidden);
});

test("continuous motion crosses the loop boundary without a visual gap or jump", async ({ page }) => {
  const row = await collection(page);
  await row.getByRole("button", { name: `Đến mẫu thiệp ${templates.length}`, exact: true }).click();
  await expect(row).toHaveAttribute("data-moving", "false");
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await page.mouse.move(0, 0);
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  await page.clock.runFor(100);
  const step = await row.locator(".home-carousel-track").evaluate((element) => {
    const slide = element.querySelector(".home-carousel-slide")!;
    return slide.getBoundingClientRect().width + parseFloat(getComputedStyle(element).columnGap);
  });
  const initial = Number(await row.getAttribute("data-offset"));
  await page.clock.runFor((templates.length - initial) * step / 18 * 1000 - 100);
  const before = Number(await row.getAttribute("data-offset"));
  expect(before).toBeGreaterThan(templates.length - .1);
  await page.clock.runFor(200);
  const after = Number(await row.getAttribute("data-offset"));
  expect(after).toBeLessThan(.1);
  expect((after + templates.length - before) * step).toBeCloseTo(3.6, 0);
  const visible = await row.locator('.home-carousel-slide[aria-hidden="false"]').evaluateAll((elements) => elements.map((element) => {
    const bounds = element.getBoundingClientRect();
    return { left: bounds.left, right: bounds.right };
  }));
  const bounds = (await row.locator(".home-carousel-viewport").boundingBox())!;
  expect(visible[0].left).toBeLessThanOrEqual(bounds.x + 1);
  expect(visible.at(-1)!.right).toBeGreaterThanOrEqual(bounds.x + bounds.width - 1);
});

test("loop copies preserve swatches and the row height when crossing a boundary", async ({ page }) => {
  const row = await collection(page);
  const first = row.locator('.home-carousel-slide[aria-hidden="false"]').first();
  await hoverCard(page, first);
  const name = await first.locator(".template-meta h3").innerText();
  await first.locator(".theme-swatch").last().click();
  const href = await first.locator(".template-meta h3 a").getAttribute("href");
  const height = (await row.boundingBox())!.height;
  await row.getByRole("button", { name: `Đến mẫu thiệp ${templates.length}`, exact: true }).click();
  await expect(row).toHaveAttribute("data-moving", "false");
  const repeated = row.locator('.home-carousel-slide[aria-hidden="false"]').filter({ has: page.getByRole("heading", { name, exact: true }) });
  await expect(repeated.locator(".theme-swatch").last()).toHaveAttribute("aria-pressed", "true");
  await expect(repeated.locator(".template-meta h3 a")).toHaveAttribute("href", href!);
  await row.getByRole("button", { name: "Mẫu thiệp tiếp theo", exact: true }).click();
  await expect(row).toHaveAttribute("data-moving", "false");
  await expect(row).toHaveAttribute("data-position", "0");
  expect((await row.boundingBox())!.height).toBeCloseTo(height, 0);
  await expect(first.locator(".theme-swatch").last()).toHaveAttribute("aria-pressed", "true");
});

test("reduced motion disables autoplay and looping while preserving manual navigation", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const row = await collection(page);
  await expect(row).toHaveAttribute("data-loop", "false");
  await page.clock.install();
  await page.clock.runFor(8500);
  await expect(row).toHaveAttribute("data-position", "0");
  await row.getByRole("button", { name: "Mẫu thiệp tiếp theo", exact: true }).click();
  await expect(row).toHaveAttribute("data-position", "1");
  await expect(row).toHaveAttribute("data-moving", "false");
});

test("English controls, plan badges, swatches, preview and detail links are preserved", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cardora:application-locale", "en"));
  const row = await collection(page);
  await expect(row).toHaveAttribute("aria-label", "Invitation template collection");
  await expect(page.getByRole("heading", { name: "Every invitation, a signature of its own.", exact: true })).toBeVisible();
  await expect(row.getByRole("button", { name: "Next invitation", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Explore all invitations", exact: true })).toHaveAttribute("href", "/templates");
  const slide = row.locator('.home-carousel-slide[aria-hidden="false"]').first();
  const card = slide.locator(".template-card");
  await hoverCard(page, card);
  await expect(card.locator(".entitlement-label")).toBeVisible();
  const swatch = card.locator(".theme-swatch").last();
  await swatch.click();
  await expect(swatch).toHaveAttribute("aria-pressed", "true");
  const href = await card.locator(".template-meta h3 a").getAttribute("href");
  expect(href).toMatch(/^\/templates\/[^/]+/);
  await card.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.locator(".live-preview-modal[open] iframe")).toBeVisible();
  await page.getByRole("button", { name: "Close preview", exact: true }).click();
  await expect(swatch).toHaveAttribute("aria-pressed", "true");
});

test("all-template and category pages retain their full grids", async ({ page }) => {
  for (const path of ["/templates", "/templates/wedding", ...(reunionEnabled ? ["/templates/reunion"] : [])]) {
    await page.goto(path);
    await expect(page.locator(".templates-grid:visible")).toHaveCount(1);
    await expect(page.locator(".home-template-carousel")).toHaveCount(0);
  }
});
