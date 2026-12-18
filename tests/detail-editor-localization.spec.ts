import { expect, test } from "@playwright/test";
import { templates } from "../src/lib/catalog";

for (const template of templates) {
  test(`${template.slug} detail follows the website language`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem("cardora:application-locale", "en"));
    await page.goto(`/templates/${template.slug}`);
    const actions = page.locator(".detail-actions:visible");
    await expect(actions.getByRole("button", { name: "Use this template" })).toBeVisible();
    await expect(actions.getByRole("link", { name: "Open live demo" })).toBeVisible();
    await expect(page.locator(".detail-live-preview:visible iframe")).toHaveAttribute("title", `Live invitation ${template.name}`);
    await page.locator(".site-header:visible .header-language-trigger").click();
    await page.locator(".site-header:visible").getByRole("button", { name: "Tiếng Việt", exact: true }).click();
    await expect(actions.getByRole("button", { name: "Dùng mẫu này" })).toBeVisible();
    await expect(actions.getByRole("link", { name: "Mở demo trực tiếp" })).toBeVisible();
    expect(errors.filter((error) => error.includes("Hydration failed"))).toEqual([]);
  });
}

for (const width of [390, 1440]) {
  test(`navigation and editor tabs retain locale and custom title at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => localStorage.setItem("cardora:application-locale", "en"));
    await page.goto("/");
    await page.locator('a[href="/templates/secret-garden"]:visible').last().click();
    await page.getByRole("button", { name: "Use this template" }).click();
    await expect(page).toHaveURL(/\/editor\//);
    const title = page.locator(".editor-project-name input");
    await expect(title).toHaveValue("Wedding invitation Secret Garden");
    await title.fill("My personal invitation");
    await title.blur();
    const notice = page.locator(".editor-notice");
    if (await notice.isVisible()) await notice.getByRole("button", { name: "Dismiss notification" }).click();
    const tools = page.locator(".editor-toolrail");
    await tools.getByRole("button", { name: "Cover", exact: true }).click();
    await expect(page.getByText("Invitation theme color", { exact: true })).toBeVisible();
    await expect(page.locator(".resolved-palette-name")).toHaveText("Green garden");
    await expect(page.getByText("Custom color", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Reset to original color" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Fill", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Fit", exact: true })).toBeVisible();
    for (const label of ["Details", "Photos", "Utilities", "Music", "Wedding gifts", "Live wishes", "Effects"]) {
      let button = tools.getByRole("button", { name: label, exact: true });
      if (!await button.isVisible()) {
        await tools.getByRole("button", { name: "More tools" }).click();
        button = page.locator(".editor-more-tools-menu").getByRole("button", { name: label, exact: true });
      }
      await button.click();
      await expect(page.locator(".editor-panel-content")).toBeVisible();
    }
    await page.getByRole("group", { name: "Application language" }).locator(".header-language-trigger").click();
    await page.getByRole("group", { name: "Application language" }).getByRole("button", { name: "Tiếng Việt" }).click();
    await expect(title).toHaveValue("My personal invitation");
    for (const label of ["Trang bìa", "Thông tin", "Hình ảnh", "Tiện ích", "Âm nhạc", "Quà mừng cưới", "Lời chúc trực tiếp", "Hiệu ứng"]) {
      let button = tools.getByRole("button", { name: label, exact: true });
      if (!await button.isVisible()) {
        await tools.getByRole("button", { name: "Thêm công cụ" }).click();
        button = page.locator(".editor-more-tools-menu").getByRole("button", { name: label, exact: true });
      }
      await button.click();
      await expect(page.locator(".editor-panel-heading h2")).toHaveText(label);
    }
    await page.reload();
    await expect(title).toHaveValue("My personal invitation");
  });
}
