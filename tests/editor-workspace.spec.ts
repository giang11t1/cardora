import { expect, test } from "@playwright/test";

test("full-screen workspace retains drafts and exposes the real invitation preview", async ({ page }) => {
  await page.goto("/editor/dear-love");
  const app = page.locator(".editor-app:visible");
  await expect(page.locator(".site-header:visible, .site-footer:visible")).toHaveCount(0);
  expect(await app.evaluate((element) => element.clientHeight)).toBe(1000);
  await expect(app.locator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]')).toBeVisible();
  const name = app.getByLabel("Tên thiệp");
  await name.fill("Ngày vui của chúng mình");
  await name.blur();
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa" }).click();
  await app.getByRole("button", { name: "Thêm lời nhắn" }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:artwork:dear-love:v1") ?? "null")?.layers.length)).toBe(6);
  await page.reload();
  await expect(app.getByLabel("Tên thiệp")).toHaveValue("Ngày vui của chúng mình");
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa" }).click();
  await expect(app.getByRole("button", { name: "Chọn lớp Lời nhắn mới" })).toBeVisible();
});

test("quick gallery replacement preserves crop and the publish dialog never claims payment", async ({ page }) => {
  await page.goto("/editor/dear-love");
  const app = page.locator(".editor-app:visible");
  await app.getByRole("button", { name: /Thay ảnh nhanh/ }).click();
  await app.locator(".quick-image").filter({ has: page.getByRole("button", { name: "Xem ảnh 1 trong album", exact: true }) }).locator('input[type="file"]').setInputFiles("public/images/flowers.jpg");
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1") ?? "null")?.galleryImages?.[0]?.src)).toMatch(/^local-image:/);
  const image = await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!).galleryImages[0]);
  expect(image.id).toBe("photo-0");
  expect(image.crop).toBe("cover");
  await app.getByRole("button", { name: "Xuất bản" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Thanh toán chưa khả dụng");
  await expect(dialog.getByRole("button", { name: "Thanh toán chưa khả dụng" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Đóng", exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test("a locally uploaded image does not show a sync warning banner", async ({ page }) => {
  await page.goto("/editor/dear-love");
  const app = page.locator(".editor-app:visible");
  await expect(app.locator(".editor-media-warning")).toHaveCount(0);
  await app.getByRole("button", { name: /Thay ảnh nhanh/ }).click();
  await app.locator(".quick-image").filter({ has: page.getByRole("button", { name: "Xem ảnh 1 trong album", exact: true }) }).locator('input[type="file"]').setInputFiles("public/images/flowers.jpg");
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1") ?? "null")?.galleryImages?.[0]?.src)).toMatch(/^local-image:/);
  await expect(app.getByText("Đã tải ảnh thành công")).toBeVisible();
  await expect(app.locator(".editor-media-warning")).toHaveCount(0);
  await app.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
  await expect(app.locator(".editor-notice")).toContainText("Các thiết lập được lưu trên thiết bị.");
});

test("saving a draft with a missing local asset warns without discarding it", async ({ page }) => {
  const image = "local-image:11111111-1111-4111-8111-111111111111";
  await page.goto("/editor/dear-love");
  await page.evaluate((id) => localStorage.setItem("hy:invitation-images:dear-love:v1", JSON.stringify({ bride: id })), image);
  await page.reload();
  const app = page.locator(".editor-app:visible");
  await expect(app.locator(".editor-media-warning")).toHaveCount(0);
  await app.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
  await expect(app.locator(".editor-notice")).toContainText("thiếu ảnh hoặc nhạc");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hy:invitation-images:dear-love:v1")!).bride)).toBe(image);
});

test("mobile workspace uses an expandable sheet and stays within the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/editor/dear-love");
  const app = page.locator(".editor-app:visible");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await expect(app.getByRole("complementary", { name: "Bảng công cụ" })).toHaveAttribute("data-sheet", "collapsed");
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hình ảnh" }).click();
  await expect(app.getByRole("complementary", { name: "Bảng công cụ" })).toBeVisible();
  await app.getByRole("button", { name: "Thu gọn bảng công cụ" }).click();
  await expect(app.getByRole("complementary", { name: "Bảng công cụ" })).toHaveAttribute("data-sheet", "collapsed");
});

test("animation presets apply to the selected section or all sections", async ({ page }) => {
  await page.goto("/editor/dear-love");
  const app = page.locator(".editor-app:visible");
  const settings = app.getByRole("region", { name: "Hiệu ứng và nhạc cưới" });
  await settings.getByRole("combobox", { name: "Phần thiệp" }).selectOption("story");
  await settings.getByRole("button", { name: /Vòng xoay/ }).click();
  await settings.getByRole("button", { name: "Áp dụng", exact: true }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!).sections.story.preset)).toBe("rotate-in");
  await settings.getByRole("button", { name: /Không hiệu ứng/ }).click();
  await settings.getByLabel("Áp dụng cho").selectOption("all");
  await settings.getByRole("button", { name: "Áp dụng", exact: true }).click();
  expect(await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!).sections).every((item) => !(item as { enabled: boolean }).enabled))).toBe(true);
});

test("unsaved invitation information is retained while switching tools and blocks publication", async ({ page }) => {
  await page.goto("/editor/dear-love");
  const app = page.locator(".editor-app:visible");
  const nav = app.getByRole("navigation", { name: "Công cụ thiết kế" });
  await nav.getByRole("button", { name: "Thông tin" }).click();
  await app.getByLabel("Tên cô dâu", { exact: true }).fill("Thanh Vân");
  await nav.getByRole("button", { name: "Âm nhạc" }).click();
  await app.getByRole("button", { name: "Xuất bản" }).click();
  await expect(app.getByText("Hãy lưu thông tin buổi lễ trước khi tiếp tục.")).toBeVisible();
  await expect(app.getByLabel("Tên cô dâu", { exact: true })).toHaveValue("Thanh Vân");
  await app.getByRole("button", { name: "Lưu bản nháp" }).click();
  await page.reload();
  await nav.getByRole("button", { name: "Thông tin" }).click();
  await expect(app.getByLabel("Tên cô dâu", { exact: true })).toHaveValue("Thanh Vân");
});
