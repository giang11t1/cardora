import { expect, test } from "@playwright/test";

for (const slug of ["the-eternity", "just-married"] as const) {
  test(`${slug} enables background controls only for a resolved image`, async ({ page }) => {
    await page.goto(`/editor/${slug}`);
    const app = page.locator(".editor-app:visible");
    const preview = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
    await expect(preview.locator(".invitation-theme")).toHaveAttribute("data-editor-preview-hydrated", "true");
    await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa", exact: true }).click();
    const panel = app.getByRole("region", { name: "Ảnh nền trang bìa" });
    const advanced = panel.locator("details");
    const controls = panel.locator('fieldset input, fieldset button, fieldset select, .hero-image-delete');
    const upload = panel.getByRole("button", { name: "Thay ảnh nền", exact: true });
    const image = preview.locator(".hero-background img");
    const checkDisabled = async () => {
      await expect(panel.getByText("Thêm ảnh nền để sử dụng các công cụ điều chỉnh ảnh.")).toBeVisible();
      await expect(upload).toBeEnabled();
      for (const control of await controls.all()) await expect(control).toBeDisabled();
      await expect(advanced).not.toHaveAttribute("open");
      await expect(advanced.locator("summary")).toHaveAttribute("aria-disabled", "true");
      await expect(advanced.locator("summary")).toHaveCSS("cursor", "not-allowed");
      await advanced.locator("summary").click();
      await expect(advanced).not.toHaveAttribute("open");
      await expect(preview.locator(".hero-background-overlay")).toHaveCount(0);
      await expect(image).toHaveCount(0);
      await expect(app.getByRole("region", { name: "Màu chủ đạo của thiệp" }).getByLabel("Mã màu HEX")).toBeEnabled();
    };
    const uploadImage = async () => {
      const chooser = page.waitForEvent("filechooser");
      await upload.click();
      await (await chooser).setFiles("public/images/flowers.jpg");
      await expect(image).toHaveAttribute("src", /^blob:/);
      await expect(panel.getByRole("slider", { name: "Vị trí ngang" })).toBeEnabled();
    };
    if (slug === "just-married") {
      await checkDisabled();
      await uploadImage();
    } else {
      await expect(image).toBeVisible();
      await expect(panel.getByRole("slider", { name: "Vị trí ngang" })).toBeEnabled();
    }
    await panel.getByRole("slider", { name: "Vị trí ngang" }).fill("75");
    await advanced.locator("summary").click();
    await expect(advanced).toHaveAttribute("open");
    await panel.getByRole("button", { name: "Xóa ảnh nền" }).click();
    await checkDisabled();
    await uploadImage();
    await expect(panel.getByRole("slider", { name: "Vị trí ngang" })).toHaveValue("75");
    await expect(image).toHaveCSS("object-position", "75% 50%");
    await uploadImage();
    await expect(panel.getByRole("slider", { name: "Vị trí ngang" })).toHaveValue("75");
    await panel.getByRole("button", { name: "Khôi phục mặc định" }).click();
    if (slug === "the-eternity") {
      await expect(image).toBeVisible();
      await expect(panel.getByRole("slider", { name: "Vị trí ngang" })).toBeEnabled();
    } else await checkDisabled();
  });
}
