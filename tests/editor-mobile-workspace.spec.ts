import { expect, test } from "@playwright/test";
import { advancing, mockManagedMusic, observeAudio } from "./wedding-music-fixture";

const iframe = 'iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]';

for (const width of [320, 360, 375, 390, 414, 430, 768, 1440]) {
  test(`editor fits ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/editor/dear-love");
    const app = page.locator(".editor-app:visible");
    await expect(app.locator(iframe)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const header = await app.locator(".editor-topbar").boundingBox();
    const publish = await app.locator(".editor-publish-button").boundingBox();
    expect(publish!.x + publish!.width).toBeLessThanOrEqual(header!.x + header!.width + 1);
    if (width < 768) {
      const buttons = app.locator(".editor-toolrail > button:visible");
      await expect(buttons).toHaveCount(5);
      for (const box of await buttons.evaluateAll((elements) => elements.map((element) => { const r = element.getBoundingClientRect(); return { left: r.left, right: r.right, height: r.height }; }))) {
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(width);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
    } else await expect(app.locator(".editor-toolrail > button:visible")).toHaveCount(8);
  });
}

test("sheet controls, secondary tools and device switch preserve preview and scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/editor/dear-love");
  const app = page.locator(".editor-app:visible");
  const frame = app.locator(iframe);
  await expect.poll(() => frame.evaluate((element) => element.clientHeight)).toBeGreaterThan(2000);
  await frame.evaluate((element) => element.setAttribute("data-mounted", "yes"));
  const scroll = app.locator(".editor-canvas-scroll");
  await scroll.evaluate((element) => element.scrollTo({ top: 600, behavior: "instant" }));
  const before = await scroll.evaluate((element) => element.scrollTop);
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hình ảnh" }).click();
  const sheet = app.getByRole("complementary", { name: "Bảng công cụ" });
  await expect(sheet).toHaveAttribute("data-sheet", "medium");
  await expect(sheet.locator(".gallery-mobile-count")).toContainText("/");
  await expect(sheet.locator(".gallery-advanced-settings")).not.toHaveAttribute("open");
  await expect(sheet.locator(".gallery-photo-list")).toHaveCSS("grid-template-columns", /.+ .+/);
  await sheet.getByRole("button", { name: "Mở rộng bảng công cụ" }).click();
  await expect(sheet).toHaveAttribute("data-sheet", "expanded");
  await sheet.getByRole("button", { name: "Thu gọn bảng công cụ" }).click();
  await sheet.getByRole("button", { name: "Thu gọn bảng công cụ" }).click();
  await expect(sheet).toHaveAttribute("data-sheet", "collapsed");
  const handle = sheet.locator(".editor-sheet-handle");
  const handleBox = await handle.boundingBox();
  await page.mouse.move(handleBox!.x + handleBox!.width / 2, handleBox!.y + 8);
  await page.mouse.down();
  await page.mouse.move(handleBox!.x + handleBox!.width / 2, handleBox!.y - 80);
  await page.mouse.up();
  await expect(sheet).toHaveAttribute("data-sheet", "medium");
  await sheet.getByRole("button", { name: "Thu gọn bảng công cụ" }).click();
  await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBe(before);
  await app.getByRole("button", { name: "Thêm công cụ" }).click();
  await app.getByRole("button", { name: "Âm nhạc", exact: true }).click();
  await expect(sheet.getByRole("heading", { name: "Âm nhạc", exact: true })).toBeVisible();
  await sheet.getByRole("button", { name: "Đóng bảng công cụ" }).click();
  await app.getByRole("button", { name: "Máy tính", exact: true }).click();
  await expect.poll(() => frame.evaluate((element) => (element as HTMLIFrameElement).offsetWidth)).toBe(1000);
  await expect(frame).toHaveAttribute("data-mounted", "yes");
  expect(await app.locator(".editor-canvas-scroll").evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test("mobile preview image can be selected and replaced", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/editor/dear-love");
  const app = page.locator(".editor-app:visible");
  const frame = app.locator(iframe);
  await expect.poll(() => frame.evaluate((element) => element.clientHeight)).toBeGreaterThan(2000);
  const image = frame.contentFrame().locator("[data-invitation-image-id]").first();
  await image.click({ force: true });
  await expect(image).toHaveAttribute("data-editor-selected", "true");
  const chooser = page.waitForEvent("filechooser");
  await frame.contentFrame().getByRole("button", { name: "Đổi ảnh", exact: true }).click();
  const file = await chooser;
  expect(file.isMultiple()).toBe(false);
  await file.setFiles("public/images/couple.jpg");
  await expect(app.getByText("Đã tải ảnh thành công")).toBeVisible();
  await expect.poll(() => image.locator("img").evaluate((element: HTMLImageElement) => element.currentSrc.startsWith("blob:") && element.naturalWidth > 0 && element.naturalHeight > 0)).toBe(true);
  await page.reload();
  await expect.poll(() => image.locator("img").evaluate((element: HTMLImageElement) => element.currentSrc.startsWith("blob:") && element.naturalWidth > 0 && element.naturalHeight > 0)).toBe(true);
});

test("mobile album thumbnails keep their reorder controls", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/editor/dear-love");
  const app = page.locator(".editor-app:visible");
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hình ảnh" }).click();
  await app.getByRole("button", { name: "Mở rộng bảng công cụ" }).click();
  const first = app.locator(".gallery-photo-list .module-photo-editor").first();
  await first.locator("summary").click();
  await first.getByRole("button", { name: "Xuống" }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!).galleryImages[1].id)).toBe("photo-0");
});

test("music continues while mobile tools open and close", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(observeAudio);
  await mockManagedMusic(page, ["demo:ngay-dau-tien"]);
  await page.goto("/editor/just-married");
  const app = page.locator(".editor-app:visible");
  const frame = app.locator(iframe);
  const toggle = frame.contentFrame().locator(".wedding-music-toggle");
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-busy", "false");
  if (await toggle.getAttribute("aria-pressed") !== "true") await toggle.click();
  await advancing(page);
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin" }).click();
  await app.getByRole("button", { name: "Đóng bảng công cụ" }).click();
  await advancing(page);
});

test("mobile menu keeps save and publish available", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/editor/hy-su");
  const app = page.locator(".editor-app:visible");
  await app.getByLabel("Thao tác khác").click();
  await expect(app.getByRole("button", { name: "Lưu bản nháp", exact: true })).toBeVisible();
  await app.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
  await expect(app.locator(".editor-save-hint")).toBeVisible();
  await expect(app.locator(".editor-publish-button")).toBeVisible();
  await app.locator(".editor-publish-button").click();
  await expect(page).toHaveURL(/\/dang-nhap\?/);
});
