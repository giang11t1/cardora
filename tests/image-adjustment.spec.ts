import { expect, test, type Page } from "@playwright/test";
import { clickPreviewElement } from "./editor-preview-pointer";
import { templates } from "../src/lib/catalog";
import { weddingForTemplate } from "../src/lib/wedding";
import { defaultPresentation, resolveWeddingDocument } from "../src/lib/wedding-document";

const iframe = 'iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]';
async function select(page: Page, index = 1) {
  await page.getByRole("button", { name: /Thay ảnh nhanh/ }).click();
  await page.getByRole("button", { name: `Xem ảnh ${index} trong album`, exact: true }).click();
  const photo = page.frameLocator(iframe).locator(`[data-gallery-image-id="photo-${index - 1}"]`);
  await expect(photo).toHaveAttribute("data-editor-selected", "true");
  await expect.poll(() => photo.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  return photo;
}
async function adjust(page: Page) {
  await page.frameLocator(iframe).getByRole("button", { name: "Căn chỉnh ảnh", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Căn chỉnh ảnh", exact: true });
  await expect(dialog.getByRole("button", { name: "Hoàn tất" })).toBeEnabled();
  return dialog;
}

test("crop, drag, cancel, reset, replacement, reload and preview sizes preserve independent transforms", async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/editor/dear-love");
  const photo = await select(page);
  await page.locator(".gallery-settings").getByLabel("Tỷ lệ chung").selectOption("1.5");
  const chooser = page.waitForEvent("filechooser");
  await page.frameLocator(iframe).getByRole("button", { name: "Đổi ảnh", exact: true }).click();
  await (await chooser).setFiles("public/images/flowers.jpg");
  await expect(photo.locator("img")).toHaveAttribute("src", /^blob:/);
  let dialog = await adjust(page);
  const slider = dialog.getByRole("slider", { name: "Thu phóng ảnh" });
  await slider.fill("200");
  await expect(dialog.locator("output")).toHaveText("200%");
  await dialog.screenshot({ path: testInfo.outputPath("desktop-image-adjustment.png") });
  const crop = dialog.locator(".image-adjustment-frame");
  const rect = (await crop.boundingBox())!;
  const scroll = await page.locator(".editor-canvas-scroll").evaluate((element) => element.scrollTop);
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2 + 40, { steps: 8 });
  await page.mouse.up();
  await page.mouse.wheel(0, -100);
  await expect.poll(() => slider.inputValue()).not.toBe("200");
  expect(await page.locator(".editor-canvas-scroll").evaluate((element) => element.scrollTop)).toBe(scroll);
  await dialog.getByRole("button", { name: "Hoàn tất" }).click();
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!).imageTransforms);
  await expect.poll(async () => (await stored())?.["gallery:photo-0"]?.scale).toBeGreaterThan(2);
  const applied = (await stored())["gallery:photo-0"];
  expect(applied.positionY).not.toBe(0);
  await expect.poll(() => photo.locator("img").evaluate((img) => img.style.getPropertyPriority("width"))).toBe("important");
  dialog = await adjust(page);
  await dialog.getByRole("button", { name: "Đặt lại", exact: true }).click();
  await expect(dialog.locator("output")).toHaveText("100%");
  await dialog.getByRole("button", { name: "Hủy", exact: true }).click();
  expect((await stored())["gallery:photo-0"]).toEqual(applied);
  await page.getByRole("button", { name: "Xem ảnh 2 trong album", exact: true }).click();
  dialog = await adjust(page);
  await dialog.getByRole("button", { name: "Vừa khung" }).click();
  await dialog.getByRole("button", { name: "Hoàn tất" }).click();
  expect((await stored())["gallery:photo-1"].fit).toBe("contain");
  expect((await stored())["gallery:photo-0"]).toEqual(applied);
  await page.getByRole("button", { name: "Máy tính", exact: true }).click();
  await page.getByRole("button", { name: "Điện thoại", exact: true }).click();
  await page.reload();
  expect((await stored())["gallery:photo-0"]).toEqual(applied);
  await select(page);
  dialog = await adjust(page);
  await expect(dialog.locator("output")).toHaveText(`${Math.round(applied.scale * 100)}%`);
  await dialog.getByRole("button", { name: "Hủy", exact: true }).click();
  const preview = await page.context().newPage();
  await preview.emulateMedia({ reducedMotion: "reduce" });
  await preview.goto("/demo/dear-love?autoPreview=true");
  await preview.getByRole("button", { name: "Mở thiệp cưới" }).click();
  const rendered = preview.locator('[data-gallery-image-id="photo-0"] img');
  await preview.locator('[data-gallery-image-id="photo-0"]').evaluate((element) => window.scrollTo({ top: element.getBoundingClientRect().top + window.scrollY, behavior: "instant" }));
  await expect.poll(() => rendered.evaluate((img) => img.style.getPropertyPriority("width"))).toBe("important");
  await expect(preview.getByRole("button", { name: "Căn chỉnh ảnh" })).toHaveCount(0);
  await preview.close();
  dialog = await adjust(page);
  const replacing = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: "Đổi ảnh", exact: true }).click();
  await (await replacing).setFiles("public/images/couple.jpg");
  await expect.poll(async () => (await stored())?.["gallery:photo-0"]).toBeUndefined();
});

test("desktop double-click adjusts rather than replacing or opening the album", async ({ page }) => {
  await page.goto("/editor/hy-su");
  await select(page);
  await clickPreviewElement(page, '[data-gallery-image-id="photo-0"]');
  // Two genuine clicks exercise the iframe's existing capture selection handler.
  await clickPreviewElement(page, '[data-gallery-image-id="photo-0"]');
  await expect(page.getByRole("dialog", { name: "Căn chỉnh ảnh" })).toBeVisible();
  await expect(page.frameLocator(iframe).getByRole("dialog", { name: "Album ảnh cưới" })).toHaveCount(0);
});

test("all nine templates apply shared crops without changing their gallery frames", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const slug of ["hy-su", "the-eternity", "dear-love", "love-letter", "our-film", "just-married", "the-vow", "secret-garden", "amour"]) {
    await page.goto(`/editor/${slug}`);
    const photo = await select(page);
    const before = await photo.locator(".module-photo").evaluate((element) => ({ width: element.clientWidth, height: element.clientHeight }));
    const dialog = await adjust(page);
    await dialog.getByRole("slider", { name: "Thu phóng ảnh" }).fill("150");
    await dialog.getByRole("button", { name: "Hoàn tất" }).click();
    await expect.poll(() => photo.locator("img").evaluate((img) => img.style.getPropertyPriority("width"))).toBe("important");
    const after = await photo.locator(".module-photo").evaluate((element) => ({ width: element.clientWidth, height: element.clientHeight }));
    expect(after).toEqual(before);
    const geometry = await photo.locator("img").evaluate((img: HTMLImageElement) => ({ ratio: Number.parseFloat(img.style.width) / Number.parseFloat(img.style.height), natural: img.naturalWidth / img.naturalHeight }));
    expect(geometry.ratio).toBeCloseTo(geometry.natural, 5);
  }
});

test("mobile double tap, two-pointer pinch and one-pointer drag isolate gestures", async ({ browser }, testInfo) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto("http://127.0.0.1:3100/editor/dear-love");
  await page.emulateMedia({ reducedMotion: "reduce" });
  const photo = page.frameLocator(iframe).locator('[data-invitation-image-id="hero"]').first();
  await expect.poll(() => photo.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  const point = await page.locator(iframe).evaluate((element: HTMLIFrameElement) => {
    const image = element.contentDocument!.querySelector('[data-invitation-image-id="hero"]')!;
    const rect = image.getBoundingClientRect();
    const outer = element.getBoundingClientRect();
    const scale = outer.width / element.offsetWidth;
    return { x: outer.x + (rect.x + rect.width / 2) * scale, y: outer.y + (rect.y + rect.height / 2) * scale };
  });
  await page.touchscreen.tap(point.x, point.y);
  await expect(photo).toHaveAttribute("data-editor-selected", "true");
  await expect(page.getByRole("dialog", { name: "Căn chỉnh ảnh" })).toHaveCount(0);
  await page.touchscreen.tap(point.x, point.y);
  const dialog = page.getByRole("dialog", { name: "Căn chỉnh ảnh" });
  await expect(dialog.getByRole("button", { name: "Hoàn tất" })).toBeEnabled();
  const frame = dialog.locator(".image-adjustment-frame");
  expect(await frame.evaluate((element) => getComputedStyle(element).touchAction)).toBe("none");
  await frame.evaluate((element) => {
    // Synthetic pointers cannot acquire native capture; gesture math still receives two contacts.
    element.setPointerCapture = () => {};
    const rect = element.getBoundingClientRect();
    const send = (type: string, pointerId: number, x: number, y: number) => element.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: "touch", pointerId, clientX: rect.x + x, clientY: rect.y + y }));
    send("pointerdown", 1, 60, 60); send("pointerdown", 2, 120, 60);
    send("pointermove", 2, 180, 60); send("pointerup", 2, 180, 60);
    send("pointermove", 1, 70, 80); send("pointerup", 1, 70, 80);
  });
  await expect(dialog.locator("output")).toHaveText("200%");
  await dialog.screenshot({ path: testInfo.outputPath("mobile-image-adjustment.png") });
  await dialog.getByRole("button", { name: "Hoàn tất" }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!).imageTransforms.hero.scale)).toBe(2);
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe("hidden");
  const replacing = page.waitForEvent("filechooser");
  await page.frameLocator(iframe).getByRole("button", { name: "Đổi ảnh", exact: true }).click();
  await (await replacing).setFiles("public/images/couple.jpg");
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!).imageTransforms.hero)).toBeUndefined();
  await expect(photo.locator("img")).toHaveAttribute("src", /^blob:/);
  await expect.poll(() => photo.locator("img").evaluate((img) => img.style.getPropertyPriority("width"))).toBe("");
  await context.close();
});

test("saved presentation renders transforms for all shared image types without editor controls", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const template = templates.find((item) => item.slug === "dear-love")!;
  const wedding = weddingForTemplate(template);
  const presentation = resolveWeddingDocument(wedding, defaultPresentation(template.slug), template.slug);
  const ids = ["hero", "bride", "groom", "story-0", "gallery:photo-0", `venue:${presentation.weddingEvents[0].id}`, "gift:bride:avatar", "gift:bride:qr"];
  const transform = { scale: 1.7, positionX: 0.2, positionY: -0.1, fit: "cover" };
  const configuration = {
    ...presentation, imageTransforms: Object.fromEntries(ids.map((id) => [id, transform])),
    venueSettings: { ...presentation.venueSettings, photos: true },
    weddingEvents: presentation.weddingEvents.map((event) => ({ ...event, image: "/images/couple.jpg" })),
    giftSettings: { ...presentation.giftSettings, enabled: true, animation: false, recipients: { ...presentation.giftSettings.recipients, bride: { ...presentation.giftSettings.recipients.bride, enabled: true, avatar: "/images/couple.jpg", qrImage: "/images/couple.jpg" } } },
  };
  await page.addInitScript((configuration) => {
    localStorage.setItem("hy:presentation:dear-love:v1", JSON.stringify(configuration));
  }, configuration);
  await page.goto("/demo/dear-love?autoPreview=true");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  for (const id of ids.filter((id) => !id.startsWith("gift:"))) {
    const image = page.locator(id.startsWith("gallery:") ? `[data-gallery-image-id="${id.slice(8)}"] img` : `[data-invitation-image-id="${id}"] img`).first();
    await page.locator(id.startsWith("gallery:") ? `[data-gallery-image-id="${id.slice(8)}"]` : `[data-invitation-image-id="${id}"]`).first().evaluate((element) => window.scrollTo({ top: element.getBoundingClientRect().top + window.scrollY, behavior: "instant" }));
    await expect.poll(() => image.evaluate((img) => img.style.getPropertyPriority("width"))).toBe("important");
    const dimensions = await image.evaluate((img: HTMLImageElement) => ({ ratio: img.width / img.height, natural: img.naturalWidth / img.naturalHeight }));
    expect(dimensions.ratio).toBeCloseTo(dimensions.natural, 1);
  }
  await page.getByRole("button", { name: "Chạm để mở hộp quà" }).click();
  for (const id of ids.filter((id) => id.startsWith("gift:"))) {
    await expect.poll(() => page.locator(`[data-invitation-image-id="${id}"] img`).evaluate((img) => img.style.getPropertyPriority("width"))).toBe("important");
  }
  await expect(page.getByRole("button", { name: "Căn chỉnh ảnh" })).toHaveCount(0);
});
