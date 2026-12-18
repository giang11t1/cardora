import { expect, test, type Locator } from "@playwright/test";
import { defaultPresentation } from "../src/lib/wedding-document";

const iframe = 'iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]';
async function touch(element: Locator, type: string, points: number[][], changed: number[][] = []) {
  return element.evaluate((target, args) => {
    const rect = target.getBoundingClientRect();
    const contacts = (values: number[][]) => values.map(([identifier, x, y]) => ({ identifier, target,
      clientX: rect.left + rect.width * x, clientY: rect.top + rect.height * y }));
    // Desktop WebKit has no constructible Touch; these exercise the same contact-list handlers.
    const event = Object.assign(new Event(args.type, { bubbles: true, cancelable: true }), { touches: contacts(args.points), changedTouches: contacts(args.changed) });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  }, { type, points, changed });
}
async function pinch(element: Locator) {
  await touch(element, "touchstart", [[1, .35, .4]]);
  await touch(element, "touchstart", [[1, .35, .4], [2, .65, .4]]);
  await touch(element, "touchmove", [[1, .2, .4], [2, .8, .4]]);
  await touch(element, "touchend", [[1, .2, .4]], [[2, .8, .4]]);
  await touch(element, "touchmove", [[1, .25, .5]]);
  await touch(element, "touchend", [], [[1, .25, .5]]);
}
async function doubleTap(element: Locator) {
  for (let index = 0; index < 2; index++) {
    await touch(element, "touchstart", [[1, .5, .5]]);
    await touch(element, "touchend", [], [[1, .5, .5]]);
  }
}

test("inline touch zoom/pan stays temporary and preserves normal gestures on all nine templates", async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const slug of ["hy-su", "the-eternity", "dear-love", "love-letter", "our-film", "just-married", "the-vow", "secret-garden", "amour"]) {
    await page.goto(`/demo/${slug}?autoPreview=true`);
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    const photo = page.locator(".module-gallery-open").first();
    await photo.scrollIntoViewIfNeeded();
    const frame = photo.locator(".gallery-touch-frame");
    const before = await photo.boundingBox();
    const draft = await page.evaluate(() => JSON.stringify(localStorage));
    expect(await touch(frame, "touchstart", [[1, .5, .5]])).toBe(false);
    expect(await touch(frame, "touchmove", [[1, .5, .2]])).toBe(false);
    await touch(frame, "touchcancel", [], [[1, .5, .2]]);
    await pinch(frame);
    await expect(frame).toHaveAttribute("data-view-zoom", "2");
    expect(await frame.evaluate((element) => getComputedStyle(element).touchAction)).toBe("none");
    expect(await photo.boundingBox()).toEqual(before);
    expect(await frame.locator(".module-photo").evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).a)).toBeCloseTo(2, 4);
    await expect(page.getByRole("dialog", { name: "Album ảnh cưới" })).toHaveCount(0);
    expect(await page.evaluate(() => JSON.stringify(localStorage))).toEqual(draft);
    const other = page.locator(".module-gallery-open").nth(1).locator(".gallery-touch-frame");
    await expect(other).toHaveAttribute("data-view-zoom", "1");
    await doubleTap(frame);
    await expect(frame).toHaveAttribute("data-view-zoom", "1");
    expect(await frame.evaluate((element) => getComputedStyle(element).touchAction)).toBe("pan-x pan-y");
    await doubleTap(frame);
    await expect(frame).toHaveAttribute("data-view-zoom", "2");
    await page.locator("#gallery").evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expect(frame).toHaveAttribute("data-view-zoom", "1");
  }
});

test("fullscreen pinch, bounded pan, 4x controls, swipe after reset and reopening", async ({ page }) => {
  await page.goto("/demo/dear-love?autoPreview=true");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await page.locator(".module-gallery-open").first().click();
  const dialog = page.getByRole("dialog", { name: "Album ảnh cưới" });
  let frame = dialog.locator(".gallery-touch-frame");
  await expect.poll(() => frame.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await pinch(frame);
  await expect(frame).toHaveAttribute("data-view-zoom", "2");
  await touch(frame, "touchstart", [[1, .2, .2], [2, .8, .2]]);
  await touch(frame, "touchmove", [[1, -.4, .2], [2, 1.4, .2]]);
  await touch(frame, "touchcancel", [], [[1, -.4, .2], [2, 1.4, .2]]);
  await expect(frame).toHaveAttribute("data-view-zoom", "4");
  await expect(dialog.getByRole("button", { name: "Phóng to ảnh" })).toBeDisabled();
  await doubleTap(frame);
  await expect(frame).toHaveAttribute("data-view-zoom", "1");
  await touch(frame, "touchstart", [[1, .8, .5]]);
  await touch(frame, "touchmove", [[1, .2, .5]]);
  await touch(frame, "touchend", [], [[1, .2, .5]]);
  await expect(dialog.locator(".gallery-dialog-toolbar")).toContainText("2 / 6");
  frame = dialog.locator(".gallery-touch-frame");
  await expect(frame).toHaveAttribute("data-view-zoom", "1");
  await dialog.getByRole("button", { name: "Đóng album ảnh" }).click();
  await page.locator(".module-gallery-open").first().click();
  await expect(dialog.locator(".gallery-touch-frame")).toHaveAttribute("data-view-zoom", "1");
});

test("direct iframe pinch opens nonmodal controls, cancels cleanly, and confirms/reloads independently", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/editor/dear-love");
  const photo = page.frameLocator(iframe).locator('[data-invitation-image-id="hero"]').first().locator("img");
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  const original = await photo.getAttribute("style");
  const before = await page.evaluate(() => localStorage.getItem("hy:presentation:dear-love:v1"));
  const begin = async () => {
    await touch(photo, "touchstart", [[1, .35, .4]]);
    await touch(photo, "touchstart", [[1, .35, .4], [2, .65, .4]]);
    const controls = page.getByRole("dialog", { name: "Căn chỉnh ảnh", exact: true });
    await expect(controls).toHaveAttribute("aria-modal", "false");
    await expect(controls.getByRole("button", { name: "Hoàn tất" })).toBeEnabled();
    const frame = page.frameLocator(iframe).locator('[data-editor-adjusting="true"]');
    await touch(frame, "touchmove", [[1, .2, .4], [2, .8, .4]]);
    await touch(frame, "touchend", [[1, .2, .4]], [[2, .8, .4]]);
    await touch(frame, "touchmove", [[1, .25, .5]]);
    await touch(frame, "touchend", [], [[1, .25, .5]]);
    return controls;
  };
  let controls = await begin();
  await expect(controls.locator("output")).toHaveText("200%");
  await expect.poll(() => photo.evaluate((img) => img.style.getPropertyPriority("width"))).toBe("important");
  expect(await page.evaluate(() => localStorage.getItem("hy:presentation:dear-love:v1"))).toEqual(before);
  await controls.getByRole("button", { name: "Hủy", exact: true }).click();
  await expect(photo).toHaveAttribute("style", original!);
  await expect(page.frameLocator(iframe).locator("[data-editor-adjusting]")).toHaveCount(0);
  controls = await begin();
  await controls.getByRole("button", { name: "Đặt lại", exact: true }).click();
  await expect(controls.locator("output")).toHaveText("100%");
  await controls.getByRole("slider", { name: "Thu phóng ảnh" }).fill("175");
  await controls.getByRole("button", { name: "Hoàn tất" }).click();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!).imageTransforms);
  expect(saved.hero.scale).toBe(1.75);
  expect(saved["gallery:photo-0"]).toBeUndefined();
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => {
    const frame = img.parentElement!;
    const cover = Math.max(frame.clientWidth / img.naturalWidth, frame.clientHeight / img.naturalHeight);
    return Number((parseFloat(img.style.width) / img.naturalWidth / cover).toFixed(2));
  })).toBe(1.75);
  await page.reload();
  await expect.poll(() => page.frameLocator(iframe).locator('[data-invitation-image-id="hero"] img').first().evaluate((img) => img.style.getPropertyPriority("width"))).toBe("important");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!).imageTransforms)).toEqual(saved);
});

test("direct gallery adjustment shares confirmed transforms across all templates and isolates cancellation", async ({ page }) => {
  test.setTimeout(120000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const slug of ["hy-su", "the-eternity", "dear-love", "love-letter", "our-film", "just-married", "the-vow", "secret-garden", "amour"]) {
    await page.goto(`/editor/${slug}`);
    await page.getByRole("button", { name: /Thay ảnh nhanh/ }).click();
    const start = async (index: number) => {
      await page.getByRole("button", { name: `Xem ảnh ${index} trong album`, exact: true }).click();
      const image = page.frameLocator(iframe).locator(`[data-gallery-image-id="photo-${index - 1}"] .module-photo`);
      await expect.poll(() => image.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
      await touch(image, "touchstart", [[1, .35, .4], [2, .65, .4]]);
      const controls = page.getByRole("dialog", { name: "Căn chỉnh ảnh", exact: true });
      await expect(controls).toHaveAttribute("aria-modal", "false");
      await touch(image, "touchmove", [[1, .2, .4], [2, .8, .4]]);
      await touch(image, "touchcancel", [], [[1, .2, .4], [2, .8, .4]]);
      await expect(controls.locator("output")).toHaveText("200%");
      return controls;
    };
    let controls = await start(1);
    await controls.getByRole("button", { name: "Hoàn tất" }).click();
    const saved = await page.evaluate((slug) => JSON.parse(localStorage.getItem(`hy:presentation:${slug}:v1`)!).imageTransforms, slug);
    expect(saved["gallery:photo-0"].scale).toBeCloseTo(2, 4);
    controls = await start(2);
    await controls.getByRole("button", { name: "Hủy", exact: true }).click();
    expect(await page.evaluate((slug) => JSON.parse(localStorage.getItem(`hy:presentation:${slug}:v1`)!).imageTransforms, slug)).toEqual(saved);
    await expect(page.frameLocator(iframe).locator(".gallery-touch-frame").first()).toHaveAttribute("data-view-zoom", "1");
  }
});

test("real Chromium contacts zoom inline images without browser zoom, then allow page and carousel scrolling", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "CDP real contact injection is Chromium-only; cross-browser Touch Event paths are covered above.");
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  const page = await context.newPage();
  const configuration = { ...defaultPresentation("dear-love"), gallerySettings: { ...defaultPresentation("dear-love").gallerySettings, layout: "carousel" } };
  await page.addInitScript((value) => localStorage.setItem("hy:presentation:dear-love:v1", JSON.stringify(value)), configuration);
  await page.goto("http://127.0.0.1:3100/demo/dear-love?autoPreview=true");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  const photo = page.locator(".module-gallery-open").first();
  await photo.scrollIntoViewIfNeeded();
  const frame = photo.locator(".gallery-touch-frame");
  const box = (await frame.boundingBox())!;
  const cdp = await context.newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", xs: number[]) => cdp.send("Input.dispatchTouchEvent", { type,
    touchPoints: xs.map((x, id) => ({ id, x: box.x + box.width * x, y: box.y + box.height / 2 })) });
  await send("touchStart", [.35, .65]);
  for (let step = 1; step <= 5; step++) { await send("touchMove", [.35 - .03 * step, .65 + .03 * step]); }
  await send("touchEnd", []);
  await expect(frame).toHaveAttribute("data-view-zoom", "2");
  expect(await page.evaluate(() => visualViewport!.scale)).toBe(1);
  await doubleTap(frame);
  await expect(frame).toHaveAttribute("data-view-zoom", "1");
  const strip = page.locator(".module-gallery-images");
  await send("touchStart", [.8]);
  for (let step = 1; step <= 5; step++) await send("touchMove", [.8 - .12 * step]);
  await send("touchEnd", []);
  await expect.poll(() => strip.evaluate((element) => element.scrollLeft)).toBeGreaterThan(20);
  const yBefore = await page.evaluate(() => scrollY);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ id: 0, x: 190, y: 650 }] });
  for (let step = 1; step <= 5; step++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ id: 0, x: 190, y: 650 - 50 * step }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(yBefore);
  await page.goto("http://127.0.0.1:3100/editor/dear-love");
  const hero = page.frameLocator(iframe).locator('[data-invitation-image-id="hero"] img').first();
  await expect.poll(() => hero.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  const directBox = await page.locator(iframe).evaluate((element: HTMLIFrameElement) => {
    const frame = element.contentDocument!.querySelector('[data-invitation-image-id="hero"] img')!.parentElement!;
    const rect = frame.getBoundingClientRect(), outer = element.getBoundingClientRect();
    const scale = outer.width / element.offsetWidth;
    return { x: outer.x + rect.x * scale, y: outer.y + rect.y * scale, width: rect.width * scale, height: rect.height * scale };
  });
  const editTouch = (type: "touchStart" | "touchMove" | "touchEnd", xs: number[]) => cdp.send("Input.dispatchTouchEvent", { type,
    touchPoints: xs.map((x, id) => ({ id, x: directBox.x + directBox.width * x, y: directBox.y + directBox.height * .3 })) });
  await editTouch("touchStart", [.35, .65]);
  const controls = page.getByRole("dialog", { name: "Căn chỉnh ảnh" });
  await expect(controls).toHaveAttribute("aria-modal", "false");
  for (let step = 1; step <= 5; step++) await editTouch("touchMove", [.35 - .03 * step, .65 + .03 * step]);
  await editTouch("touchEnd", []);
  await expect(controls.locator("output")).toHaveText("200%");
  await controls.getByRole("button", { name: "Hủy", exact: true }).click();
  await expect(page.frameLocator(iframe).locator("[data-editor-adjusting]")).toHaveCount(0);
  await context.close();
});
