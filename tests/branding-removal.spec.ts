import { expect, test } from "@playwright/test";
import { templates } from "../src/lib/catalog";

const editorFrame = 'iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]';

test("all nine fresh invitations show Cardora branding in the editor canvas", async ({ page }) => {
  test.setTimeout(120000);
  for (const template of templates) {
    await page.goto(`/editor/${template.slug}`);
    await expect(page.frameLocator(editorFrame).locator(".wedding-footer")).toContainText("Cardora");
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích", exact: true }).click();
    await expect(page.getByRole("checkbox", { name: "Ẩn thương hiệu Cardora" })).not.toBeChecked();
  }
});

for (const route of ["template", "invitation"] as const) {
  test(`${route} editor persists branding and recalculates both plan displays`, async ({ page }) => {
    if (route === "template") await page.goto("/editor/hy-su");
    else {
      await page.goto("/templates/hy-su");
      await page.locator(".detail-actions:visible").getByRole("button", { name: "Dùng mẫu này" }).click();
      await expect(page).toHaveURL(/\/editor\/[0-9a-f-]{36}/);
    }
    const indicator = page.locator(".editor-minimum-plan");
    const nav = page.getByRole("navigation", { name: "Công cụ thiết kế" });
    const frame = page.frameLocator(editorFrame);
    const footer = frame.locator(".wedding-footer");
    await expect(indicator).toContainText("Basic");
    await expect(footer).toContainText("Cardora");
    await nav.getByRole("button", { name: "Tiện ích", exact: true }).click();
    const toggle = page.getByRole("checkbox", { name: "Ẩn thương hiệu Cardora" });
    await toggle.check();
    await expect(indicator).toContainText("Premium");
    await expect(footer.getByText("Cardora")).toHaveCount(0);
    await indicator.locator("summary").click();
    await expect(indicator.getByRole("note")).toContainText("Ẩn thương hiệu");
    const previewUrl = await page.getByRole("link", { name: "Xem trước", exact: true }).getAttribute("href");
    expect(previewUrl).toBeTruthy();
    const preview = await page.context().newPage();
    await preview.goto(previewUrl!);
    await preview.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await expect(preview.locator("main#main-content")).toBeVisible();
    await expect(preview.locator(".wedding-footer").getByText("Cardora")).toHaveCount(0);
    await preview.close();
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    const dialog = page.locator(".publishing-dialog");
    await expect(dialog.getByRole("note")).toContainText("Premium");
    await expect(dialog.getByRole("note")).toContainText("Ẩn thương hiệu");
    await dialog.getByRole("button", { name: "Đóng", exact: true }).click();
    await page.reload();
    await expect(indicator).toContainText("Premium");
    await expect(footer.getByText("Cardora")).toHaveCount(0);
    await nav.getByRole("button", { name: "Tiện ích", exact: true }).click();
    await expect(toggle).toBeChecked();
    await toggle.uncheck();
    await expect(indicator).toContainText("Basic");
    await expect(footer).toContainText("Cardora");
    await page.reload();
    await expect(indicator).toContainText("Basic");
    await expect(footer).toContainText("Cardora");
  });
}
