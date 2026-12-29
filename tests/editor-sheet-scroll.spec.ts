import { expect, test, type Page } from "@playwright/test";

async function information(page: Page) {
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
}
const previewPosition = (page: Page) => page.locator(".editor-canvas-scroll").evaluate((element) => element.scrollTop);

for (const width of [320, 375, 390, 430]) test(`sheet content has independent scrolling and unobscured event actions at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/editor/dear-love");
  await information(page);
  if (width === 430) await page.locator(".editor-app").evaluate((element: HTMLElement) => element.style.setProperty("--editor-navigation-height", "98px"));
  const panel = page.locator(".editor-panel-content");
  const sheet = page.locator(".editor-toolpanel");
  const heading = page.locator(".editor-panel-heading");
  const nav = page.locator(".editor-toolrail");
  const top = await page.locator(".editor-topbar").boundingBox();
  const header = await heading.boundingBox();
  const preview = await previewPosition(page);
  await panel.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  expect(await heading.boundingBox()).toEqual(header);
  expect(await previewPosition(page)).toBe(preview);
  expect(await panel.evaluate((element) => {
    const children = Array.from(element.querySelectorAll<HTMLElement>("input, select, textarea, form, fieldset"));
    const bounds = element.getBoundingClientRect();
    return element.scrollWidth <= element.clientWidth && children.every((child) => {
      const rect = child.getBoundingClientRect();
      return !rect.width || (rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1);
    });
  })).toBe(true);
  const save = page.locator(".module-event-editor").last().getByRole("button", { name: "Lưu buổi lễ", exact: true });
  const bounds = (await save.boundingBox())!, content = (await panel.boundingBox())!, navigation = (await nav.boundingBox())!;
  expect(bounds.y).toBeGreaterThanOrEqual(content.y);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(content.y + content.height);
  expect(bounds.y + bounds.height).toBeLessThan(navigation.y);
  const panelScroll = await panel.evaluate((element) => element.scrollTop);
  await save.evaluate((element) => {
    const form = element.closest("form")!;
    const input = form.querySelector<HTMLInputElement>('input[maxlength="150"]')!;
    input.focus({ preventScroll: true });
  });
  await page.waitForTimeout(100);
  const focusedScroll = await panel.evaluate((element) => element.scrollTop);
  await page.locator(".module-event-editor").last().getByLabel("Tên sự kiện", { exact: true }).fill("Buổi lễ chỉnh sửa");
  await page.waitForTimeout(300);
  expect(await previewPosition(page)).toBe(preview);
  // Focus revelation may scroll intentionally; the subsequent form update must not reset it to the beginning.
  expect(await panel.evaluate((element) => element.scrollTop)).toBeGreaterThan(panelScroll / 2);
  expect(await panel.evaluate((element) => element.scrollTop)).toBe(focusedScroll);
  await page.locator(".editor-canvas-scroll").evaluate((element) => { element.scrollTop += 100; });
  expect(await panel.evaluate((element) => element.scrollTop)).toBe(focusedScroll);
  await save.click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!).weddingEvents.at(-1).title)).toBe("Buổi lễ chỉnh sửa");
  await page.getByRole("button", { name: "Mở rộng bảng công cụ" }).click();
  await expect(sheet).toHaveAttribute("data-sheet", "expanded");
  expect((await sheet.boundingBox())!.y).toBeGreaterThanOrEqual(top!.y + top!.height);
  await page.getByRole("button", { name: "Thu gọn bảng công cụ" }).click();
  await expect(sheet).toHaveAttribute("data-sheet", "medium");
  await page.getByRole("button", { name: "Thu gọn bảng công cụ" }).click();
  await expect(sheet).toHaveAttribute("data-sheet", "collapsed");
  await page.getByRole("button", { name: "Mở rộng bảng công cụ" }).click();
  await expect(sheet).toHaveAttribute("data-sheet", "medium");
  await expect(panel).toBeVisible();
});

test("all tools share one scroll body with fixed chrome and keyboard-aware sizing", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/editor/dear-love");
  for (const name of ["Trang bìa", "Thông tin", "Hình ảnh", "Tiện ích", "Âm nhạc", "Quà mừng cưới", "Lời chúc trực tiếp", "Hiệu ứng"]) {
    const primary = page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name, exact: true });
    if (["Trang bìa", "Thông tin", "Hình ảnh", "Tiện ích"].includes(name)) await primary.click();
    else {
      await page.getByRole("button", { name: "Thêm công cụ", exact: true }).click();
      await page.locator(".editor-more-tools-menu").getByRole("button", { name, exact: true }).click();
    }
    const panel = page.locator(".editor-panel-content");
    const header = await page.locator(".editor-panel-heading").boundingBox();
    const preview = await previewPosition(page);
    await panel.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    expect(await page.locator(".editor-panel-heading").boundingBox()).toEqual(header);
    expect(await previewPosition(page)).toBe(preview);
    expect(await panel.evaluate((element) => ({
      overflow: getComputedStyle(element).overflowY, overscroll: getComputedStyle(element).overscrollBehaviorY,
      fits: element.scrollWidth <= element.clientWidth,
      competing: Array.from(element.querySelectorAll<HTMLElement>("*")).filter((child) =>
        child.scrollHeight > child.clientHeight + 1 && ["auto", "scroll"].includes(getComputedStyle(child).overflowY)).length,
    }))).toEqual({ overflow: "auto", overscroll: "none", fits: true, competing: 0 });
  }
  await information(page);
  const input = page.locator(".module-event-editor").last().getByLabel("Ngày giờ buổi lễ");
  await input.focus();
  const preview = await previewPosition(page);
  await page.evaluate(() => {
    Object.defineProperty(visualViewport!, "height", { configurable: true, value: 460 });
    visualViewport!.dispatchEvent(new Event("resize"));
  });
  await expect.poll(() => page.locator(".editor-app").evaluate((element) => element.getBoundingClientRect().height)).toBe(460);
  await expect.poll(() => input.evaluate((element) => {
    const rect = element.getBoundingClientRect(), panel = element.closest(".editor-panel-content")!.getBoundingClientRect();
    return rect.top >= panel.top && rect.bottom <= panel.bottom;
  })).toBe(true);
  expect(await previewPosition(page)).toBe(preview);
  await expect(page.locator(".editor-toolrail")).toBeHidden();
  expect((await page.locator(".editor-toolpanel").boundingBox())!.y + (await page.locator(".editor-toolpanel").boundingBox())!.height).toBeLessThanOrEqual(460);
});

for (const width of [390, 1440]) test(`combined map preview keeps event-specific directions explicit at ${width}px`, async ({ page, context }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto("/editor/just-married");
  await information(page);
  const events = page.locator(".module-event-editor");
  const pages = context.pages().length;
  for (let index = 0; index < 2; index++) {
    const event = events.nth(index);
    await expect(event.getByText("Thử chỉ đường", { exact: true })).toHaveCount(0);
    await expect(event.getByRole("button", { name: "Xem trước bản đồ", exact: true })).toHaveCount(0);
    await event.getByLabel("Liên kết Google Maps").fill(`https://www.google.com/maps/search/?api=1&query=Venue${index}`);
    await event.getByRole("button", { name: "Xem bản đồ & chỉ đường", exact: true }).click();
    const preview = event.getByRole("region", { name: /^Bản đồ / });
    await expect(preview).toBeVisible();
    await expect(preview.getByRole("link", { name: "Chỉ đường", exact: true })).toHaveAttribute("href", `https://www.google.com/maps/search/?api=1&query=Venue${index}`);
    expect(context.pages().length).toBe(pages);
    expect(await event.locator('form > button').allTextContents()).toEqual(["Cập nhật bản đồ", "Xem bản đồ & chỉ đường", "Lưu buổi lễ"]);
    await expect(preview).toContainText(await event.getByLabel("Tên địa điểm").inputValue());
    await context.route(`https://www.google.com/maps/search/?api=1&query=Venue${index}`, (route) => route.fulfill({ body: "<p>Directions test</p>", contentType: "text/html" }));
    const external = context.waitForEvent("page");
    await preview.getByRole("link", { name: "Chỉ đường", exact: true }).click();
    const directions = await external;
    await expect.poll(() => directions.url()).toContain(`query=Venue${index}`);
    await directions.close();
    await event.getByRole("button", { name: "Xem bản đồ & chỉ đường", exact: true }).click();
    await expect(preview).toHaveCount(0);
  }
  const invalid = events.first();
  await invalid.getByLabel("Tên địa điểm").fill("");
  await invalid.getByRole("button", { name: "Xem bản đồ & chỉ đường", exact: true }).click();
  await expect(invalid.getByRole("alert")).toBeVisible();
  await expect(invalid.getByRole("region", { name: /^Bản đồ / })).toHaveCount(0);
});

test("legacy overscroll fallback blocks only outward single-contact motion", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const supports = CSS.supports.bind(CSS);
    CSS.supports = (property: string, value?: string) => property === "overscroll-behavior-y" ? false : value === undefined ? supports(property) : supports(property, value);
  });
  await page.goto("/editor/dear-love");
  await information(page);
  expect(await page.locator(".editor-panel-content").evaluate((element) => {
    element.scrollTop = 0;
    const send = (type: string, touches: { clientY: number }[]) => {
      const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches });
      element.dispatchEvent(event); return event.defaultPrevented;
    };
    send("touchstart", [{ clientY: 100 }]);
    const outward = send("touchmove", [{ clientY: 120 }]);
    const inward = send("touchmove", [{ clientY: 80 }]);
    const pinch = send("touchmove", [{ clientY: 70 }, { clientY: 100 }]);
    element.scrollTop = element.scrollHeight;
    send("touchstart", [{ clientY: 100 }]);
    const bottom = send("touchmove", [{ clientY: 80 }]);
    return { outward, inward, pinch, bottom };
  })).toEqual({ outward: true, inward: false, pinch: false, bottom: true });
});

test("real Android-style touch scroll remains inside the sheet at both boundaries", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "Native contact injection uses Chromium CDP.");
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("http://127.0.0.1:3100/editor/dear-love");
  await information(page);
  const cdp = await context.newCDPSession(page);
  const panel = page.locator(".editor-panel-content");
  const box = (await panel.boundingBox())!;
  const preview = await previewPosition(page);
  const swipe = async () => {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ id: 0, x: box.x + 10, y: box.y + box.height - 20 }] });
    for (let step = 1; step <= 5; step++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ id: 0, x: box.x + 10, y: box.y + box.height - 20 - step * 25 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  await swipe();
  await expect.poll(() => panel.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect(await previewPosition(page)).toBe(preview);
  await panel.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await swipe();
  expect(await previewPosition(page)).toBe(preview);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await context.close();
});
