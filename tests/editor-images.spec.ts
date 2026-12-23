import { expect, test } from "@playwright/test";
import { clickPreviewElement } from "./editor-preview-pointer";
import { templateAlbumLimit } from "../src/lib/wedding-document";

for (const width of [1450, 1800]) test(`one-column Hỷ Sự gallery stays visible while changing desktop columns at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 800 });
  await page.goto("/editor/hy-su");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hình ảnh" }).click();
  await page.getByRole("button", { name: "Máy tính" }).click();
  const settings = page.locator(".gallery-settings");
  const columns = settings.getByRole("group", { name: "Số cột trên máy tính" });
  const canvas = page.locator(".editor-canvas-scroll");
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  const gallery = frame.locator("#gallery");
  const sectionAnimation = frame.locator('[data-effect-section="gallery"] > .wedding-animated');
  const grid = gallery.locator(".module-gallery-images");
  await settings.getByRole("group", { name: "Bố cục album" }).getByRole("button", { name: "Lưới ảnh" }).click();
  await expect(settings.getByLabel("Tỷ lệ chung")).toHaveValue("");
  const zoom = await page.getByRole("button", { name: "Đặt lại thu phóng" }).textContent();
  expect(zoom).toBe(width === 1450 ? "76%" : "100%");
  for (const count of [1, 2, 3, 4, 1]) {
    await canvas.evaluate((element) => { element.scrollTop = 0; });
    await columns.getByRole("button", { name: String(count), exact: true }).click();
    await expect.poll(() => grid.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length)).toBe(count);
    await expect.poll(() => canvas.evaluate((element) => element.scrollTop)).toBeGreaterThan(500);
    await expect(sectionAnimation).toHaveAttribute("data-reveal", "true");
    await expect.poll(() => sectionAnimation.evaluate((element) => Number(getComputedStyle(element).opacity))).toBeGreaterThan(0.99);
    const first = grid.locator("[data-gallery-image-id]").first();
    await expect(first.locator("img")).toBeVisible();
    await expect.poll(() => first.evaluate((element) => Number(getComputedStyle(element.closest(".wedding-animated")!).opacity))).toBeGreaterThan(0.99);
    const dimensions = await first.locator(".module-photo").evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { width: rect.width, height: rect.height, ratio: Number.parseFloat(getComputedStyle(element).aspectRatio) };
    });
    expect(dimensions.width).toBeGreaterThan(0);
    expect(dimensions.height).toBeGreaterThan(0);
    expect(dimensions.width / dimensions.height).toBeCloseTo(dimensions.ratio, 2);
    await expect(page.getByRole("button", { name: "Đặt lại thu phóng" })).toHaveText(zoom!);
  }
  const images = grid.locator("[data-gallery-image-id]");
  await expect(images).toHaveCount(6);
  for (let index = 0; index < 6; index++) {
    await canvas.evaluate((workspace, imageIndex) => {
      const iframe = workspace.querySelector("iframe")!;
      const image = iframe.contentDocument!.querySelectorAll("[data-gallery-image-id]")[imageIndex];
      const scale = iframe.getBoundingClientRect().width / iframe.offsetWidth;
      workspace.scrollTop += iframe.getBoundingClientRect().top + image.getBoundingClientRect().top * scale - workspace.getBoundingClientRect().top;
    }, index);
    await expect(sectionAnimation).toHaveAttribute("data-reveal", "true");
    await expect.poll(() => images.nth(index).evaluate((element) => Number(getComputedStyle(element.closest(".wedding-animated")!).opacity))).toBeGreaterThan(0.99);
    const box = await images.nth(index).locator(".module-photo").boundingBox();
    expect(box?.width).toBeGreaterThan(0);
    expect(box?.height).toBeGreaterThan(0);
  }
  await page.getByRole("button", { name: "Điện thoại" }).click();
  await expect.poll(() => grid.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length)).toBe(2);
  await expect(columns.getByRole("button", { name: "1", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("one-column gallery reveals throughout the shared demo invitation", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 600 });
  await page.goto("/editor/hy-su");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hình ảnh" }).click();
  await page.locator(".gallery-settings").getByRole("group", { name: "Số cột trên máy tính" }).getByRole("button", { name: "1", exact: true }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:hy-su:v1")!).gallerySettings.columns)).toBe(1);
  await page.goto("/demo/hy-su?autoPreview=true");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  const gallery = page.locator("#gallery");
  const sectionAnimation = page.locator('[data-effect-section="gallery"] > .wedding-animated');
  const images = gallery.locator("[data-gallery-image-id]");
  await expect(images).toHaveCount(6);
  for (let index = 0; index < 6; index++) {
    await images.nth(index).evaluate((element) => window.scrollTo({ top: element.getBoundingClientRect().top + window.scrollY, behavior: "instant" }));
    await expect(sectionAnimation).toHaveAttribute("data-reveal", "true");
    await expect.poll(() => sectionAnimation.evaluate((element) => Number(getComputedStyle(element).opacity))).toBeGreaterThan(0.99);
    await expect.poll(() => images.nth(index).evaluate((element) => Number(getComputedStyle(element.closest(".wedding-animated")!).opacity))).toBeGreaterThan(0.99);
    await expect(images.nth(index).locator("img")).toBeVisible();
    const box = await images.nth(index).locator(".module-photo").boundingBox();
    expect(box?.width).toBeGreaterThan(0);
    expect(box?.height).toBeGreaterThan(0);
  }
  await images.last().click();
  await expect(page.getByRole("dialog", { name: "Album ảnh cưới" })).toBeVisible();
});

test("gallery settings use compact controls and select the corresponding preview image", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/editor/dear-love");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hình ảnh" }).click();
  const settings = page.locator(".gallery-settings");
  const sidebar = page.getByRole("complementary", { name: "Bảng công cụ" });
  await expect(sidebar.getByRole("button", { name: "Xem thử album & lightbox" })).toHaveCount(0);
  await expect(sidebar.getByText("Ảnh trong thiệp", { exact: true })).toHaveCount(0);
  await expect(sidebar.getByText("Thư viện ảnh của bạn", { exact: true })).toHaveCount(0);
  await expect(sidebar.locator(".image-upload-zone")).toHaveCount(0);
  const photos = settings.locator(".module-photo-editor");
  await expect(photos).toHaveCount(6);
  await expect(photos.first()).not.toHaveAttribute("open");
  await expect(photos.first().locator("summary img")).toBeVisible();
  await expect(settings.getByRole("heading", { name: `Ảnh trong album 6/${templateAlbumLimit("dear-love")}`, exact: true })).toBeVisible();
  const slideshow = settings.getByRole("checkbox", { name: /Cho phép khách bật trình chiếu/ });
  await slideshow.uncheck();
  const plus = settings.getByRole("button", { name: "Tăng thời gian mỗi ảnh" });
  await expect(plus).toBeDisabled();
  await slideshow.check();
  const seconds = settings.getByLabel("Giây mỗi ảnh");
  const before = Number(await seconds.textContent());
  await plus.click();
  await expect(seconds).toHaveText(String(before + 1));
  await settings.getByRole("group", { name: "Số cột trên máy tính" }).getByRole("button", { name: "2", exact: true }).click();
  await settings.getByRole("group", { name: "Bố cục album" }).getByRole("button", { name: "Băng chuyền" }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!).gallerySettings.layout)).toBe("carousel");
  await page.getByRole("button", { name: "Thu nhỏ", exact: true }).click();
  const zoom = await page.getByRole("button", { name: "Đặt lại thu phóng" }).textContent();
  const sidebarScroll = page.locator(".editor-panel-content");
  await photos.nth(1).locator("summary").scrollIntoViewIfNeeded();
  const sidebarPosition = await sidebarScroll.evaluate((element) => element.scrollTop);
  await photos.nth(1).locator("summary").click();
  const image = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]').locator('[data-gallery-image-id="photo-1"]');
  await expect(image).toHaveAttribute("data-editor-selected", "true");
  await expect(photos.nth(1)).toHaveAttribute("open");
  await expect(page.getByRole("button", { name: "Đặt lại thu phóng" })).toHaveText(zoom!);
  expect(await sidebarScroll.evaluate((element) => element.scrollTop)).toBe(sidebarPosition);
  expect(await settings.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.reload();
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hình ảnh" }).click();
  await expect(settings.getByRole("group", { name: "Số cột trên máy tính" }).getByRole("button", { name: "2", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(settings.getByRole("group", { name: "Bố cục album" }).getByRole("button", { name: "Băng chuyền" })).toHaveAttribute("aria-pressed", "true");
});

test("gallery selection, direct replacement, history and preview remain independent", async ({ page }) => {
  await page.goto("/editor/dear-love");
  const app = page.locator(".editor-app:visible");
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hình ảnh" }).click();
  await app.getByRole("button", { name: /Thay ảnh nhanh/ }).click();
  await app.getByRole("button", { name: "Xem ảnh 2 trong album" }).click();
  const second = frame.locator('[data-gallery-image-id="photo-1"]');
  await expect(second).toHaveAttribute("data-editor-selected", "true");
  await expect.poll(() => second.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return rect.top < window.innerHeight && rect.bottom > 0;
  })).toBe(true);

  const chooser = page.waitForEvent("filechooser");
  await app.getByRole("complementary", { name: "Thông tin thiệp" }).getByRole("button", { name: "Đổi ảnh" }).click();
  await (await chooser).setFiles("public/images/flowers.jpg");
  await expect.poll(() => page.evaluate(() => {
    const saved = localStorage.getItem("hy:presentation:dear-love:v1");
    return saved ? JSON.parse(saved).galleryImages[1].src : "";
  })).toMatch(/^local-image:/);
  const replaced = await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!).galleryImages);
  expect(replaced[0].src).toBe("/images/couple.jpg");
  expect(replaced[1].id).toBe("photo-1");
  expect(replaced[1].crop).toBe("cover");
  await expect(second.locator("img")).toHaveAttribute("src", /^blob:/);
  await app.getByRole("button", { name: "Hoàn tác", exact: true }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!).galleryImages[1].src)).toBe("/images/flowers.jpg");
  await app.getByRole("button", { name: "Làm lại", exact: true }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!).galleryImages[1].src)).toBe(replaced[1].src);
  await page.reload();
  const preview = await page.context().newPage();
  await preview.goto("/demo/dear-love?autoPreview=true");
  await preview.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await preview.locator('[data-gallery-image-id="photo-1"]').evaluate((element) => window.scrollTo({ top: element.getBoundingClientRect().top + window.scrollY, behavior: "instant" }));
  await expect(preview.locator('[data-gallery-image-id="photo-1"] img')).toHaveAttribute("src", /^blob:/);
  await preview.close();
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hình ảnh" }).click();
  await app.getByRole("button", { name: /Thay ảnh nhanh/ }).click();
  await app.getByRole("button", { name: "Xem ảnh 2 trong album" }).click();
  const invalidChooser = page.waitForEvent("filechooser");
  await app.getByRole("complementary", { name: "Thông tin thiệp" }).getByRole("button", { name: "Đổi ảnh" }).click();
  await (await invalidChooser).setFiles({ name: "invalid.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not an image") });
  await expect(app.getByText("Nội dung ảnh không khớp định dạng.")).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!).galleryImages[1].src)).toBe(replaced[1].src);
  await app.getByRole("complementary", { name: "Thông tin thiệp" }).getByRole("button", { name: "Khôi phục ảnh mặc định" }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!).galleryImages[1].src)).toBe("/images/flowers.jpg");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!).galleryImages[0].src)).toBe(replaced[0].src);
});

test("clicking a gallery image in the canvas selects the matching entry", async ({ page }) => {
  await page.goto("/editor/dear-love");
  const app = page.locator(".editor-app:visible");
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await app.getByRole("button", { name: /Thay ảnh nhanh/ }).click();
  await app.getByRole("button", { name: "Xem ảnh 3 trong album" }).click();
  const third = frame.locator('[data-gallery-image-id="photo-2"]');
  await expect(third).toHaveAttribute("data-editor-selected", "true");
  await clickPreviewElement(page, '[data-gallery-image-id="photo-2"]');
  await expect(app.getByRole("button", { name: "Xem ảnh 3 trong album" })).toHaveAttribute("aria-pressed", "true");
  await expect(frame.getByRole("dialog", { name: "Album ảnh cưới" })).toHaveCount(0);
});

test("gallery image selection is available in all nine templates", async ({ page }) => {
  for (const slug of ["hy-su", "the-eternity", "dear-love", "love-letter", "our-film", "just-married", "the-vow", "secret-garden", "amour"]) {
    await page.goto(`/editor/${slug}`);
    const app = page.locator(".editor-app:visible");
    const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
    await app.getByRole("button", { name: /Thay ảnh nhanh/ }).click();
    await app.getByRole("button", { name: "Xem ảnh 1 trong album" }).click();
    await expect(frame.locator('[data-gallery-image-id="photo-0"]')).toHaveAttribute("data-editor-selected", "true");
  }
});
