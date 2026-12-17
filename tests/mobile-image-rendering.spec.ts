import { expect, test, type FrameLocator, type Locator } from "@playwright/test";

const previewSelector = 'iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]';
const slugs = ["hy-su", "love-letter", "dear-love", "our-film", "just-married", "the-vow", "secret-garden", "amour", "the-eternity"];

async function renderedImage(image: Locator) {
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => {
    const rect = element.getBoundingClientRect();
    let node: HTMLElement | null = element;
    while (node) {
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility !== "visible" || Number(style.opacity) < 0.95) return false;
      node = node.parentElement;
    }
    return element.complete && element.naturalWidth > 0 && element.naturalHeight > 0 && rect.width > 10 && rect.height > 10;
  })).toBe(true);
}

async function scrollToImage(scroll: Locator, frame: FrameLocator, selector: string) {
  const top = await frame.locator(selector).first().evaluate((element) => element.getBoundingClientRect().top);
  await scroll.evaluate((element, position) => {
    const iframe = element.querySelector("iframe")!;
    const scale = iframe.getBoundingClientRect().width / iframe.offsetWidth;
    element.scrollTop = position * scale;
  }, top);
}

for (const width of [320, 375, 390, 414, 430]) {
  test(`mobile artwork and Just Married preview at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    const cards = page.locator(".studio-hero .hero-card-main:visible, .studio-hero .hero-card-secondary:visible");
    await expect(cards).toHaveCount(2);
    for (const card of await cards.all()) {
      const cover = card.locator(".template-cover");
      await expect.poll(() => cover.evaluate((element) => element.getBoundingClientRect().width)).toBeGreaterThan(50);
      await renderedImage(card.locator("img"));
    }
    if (width === 390) await testInfo.attach("homepage-mobile", { body: await page.screenshot(), contentType: "image/png" });

    await page.goto("/editor/just-married");
    const app = page.locator(".editor-app:visible");
    const iframe = app.locator(previewSelector);
    await expect.poll(() => iframe.evaluate((element) => element.clientHeight)).toBeGreaterThan(2000);
    const frame = iframe.contentFrame();
    const scroll = app.locator(".editor-canvas-scroll");
    const geometry = await iframe.evaluate((element: HTMLIFrameElement) => {
      const rect = element.getBoundingClientRect();
      const container = element.closest(".editor-canvas-scroll")!.getBoundingClientRect();
      const doc = element.contentDocument!;
      return { left: rect.left - container.left, right: rect.right - container.right, layout: doc.documentElement.clientWidth, inner: element.contentWindow!.innerWidth, scroll: doc.documentElement.scrollWidth };
    });
    expect(geometry.left).toBeGreaterThanOrEqual(-1);
    expect(geometry.right).toBeLessThanOrEqual(1);
    expect(geometry.layout).toBe(390);
    expect(geometry.inner).toBe(390);
    expect(geometry.scroll).toBeLessThanOrEqual(391);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    await scrollToImage(scroll, frame, ".story-section");
    const stories = frame.locator(".love-timeline img");
    await expect(stories).toHaveCount(3);
    for (const image of await stories.all()) await renderedImage(image);
    if (width === 390) await testInfo.attach("story-mobile", { body: await page.screenshot(), contentType: "image/png" });
    await iframe.evaluate((element) => element.setAttribute("data-test-mounted", "yes"));
    await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hình ảnh" }).click();
    await app.getByRole("button", { name: "Mở rộng bảng công cụ" }).click();
    await app.getByRole("button", { name: "Thu gọn bảng công cụ" }).click();
    await app.getByRole("button", { name: "Đóng bảng công cụ" }).click();
    await expect(iframe).toHaveAttribute("data-test-mounted", "yes");
    await renderedImage(stories.first());
  });
}

test("preview viewport tracks scroll and the mobile sheet", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/editor/just-married");
  const app = page.locator(".editor-app:visible");
  const iframe = app.locator(previewSelector);
  await expect.poll(() => iframe.evaluate((element) => element.clientHeight)).toBeGreaterThan(2000);
  const frame = iframe.contentFrame();
  const theme = frame.locator('.invitation-theme[data-continuous-editor="true"]');
  await expect.poll(() => theme.evaluate((element) => parseFloat((element as HTMLElement).style.getPropertyValue("--editor-viewport-height")))).toBeGreaterThan(100);
  const before = await theme.evaluate((element) => parseFloat((element as HTMLElement).style.getPropertyValue("--editor-viewport-height")));
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin" }).click();
  await app.getByRole("button", { name: "Mở rộng bảng công cụ" }).click();
  await expect.poll(() => theme.evaluate((element) => parseFloat((element as HTMLElement).style.getPropertyValue("--editor-viewport-height")))).toBeLessThan(before);
  await app.getByRole("button", { name: "Đóng bảng công cụ" }).click();
  const scroll = app.locator(".editor-canvas-scroll");
  await scrollToImage(scroll, frame, ".wedding-road-scene");
  const car = frame.locator(".wedding-road-scene g[style*='offset-distance']");
  await expect.poll(() => car.evaluate((element) => parseFloat((element as SVGElement).style.offsetDistance))).toBeGreaterThan(0);
  const distance = await car.evaluate((element) => parseFloat((element as SVGElement).style.offsetDistance));
  await scroll.evaluate((element) => { element.scrollTop += 200; });
  await expect.poll(() => car.evaluate((element) => parseFloat((element as SVGElement).style.offsetDistance))).toBeGreaterThan(distance);
});

test("story remains visible when intersection callbacks are delayed", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    window.IntersectionObserver = class implements IntersectionObserver {
      readonly root = null;
      readonly rootMargin = "0px";
      readonly thresholds = [0];
      disconnect() {}
      observe() {}
      unobserve() {}
      takeRecords(): IntersectionObserverEntry[] { return []; }
    };
  });
  await page.goto("/demo/just-married?autoPreview=true");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator(".wedding-opening")).toHaveCount(0);
  const image = page.locator(".story-section img").first();
  await image.evaluate((element) => window.scrollTo({ top: element.getBoundingClientRect().top + window.scrollY, behavior: "instant" }));
  await renderedImage(image);
});

for (const slug of slugs) {
  test(`${slug} renders its editor images`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/editor/${slug}`);
    const app = page.locator(".editor-app:visible");
    const iframe = app.locator(previewSelector);
    await expect.poll(() => iframe.evaluate((element) => element.clientHeight)).toBeGreaterThan(2000);
    const frame = iframe.contentFrame();
    await scrollToImage(app.locator(".editor-canvas-scroll"), frame, ".story-section");
    await renderedImage(frame.locator(".story-section img").first());
    expect(await iframe.evaluate((element: HTMLIFrameElement) => element.contentDocument!.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  });
}
