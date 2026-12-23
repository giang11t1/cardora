import { expect, test } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { weddingForTemplate } from "../src/lib/wedding";

test("template names agree across cards, previews, demos and new editors", async ({ page }) => {
  test.setTimeout(120000);
  await page.goto("/templates");
  for (const template of templates) {
    const { groom, bride } = weddingForTemplate(template).couple;
    const card = page.locator(".template-card").filter({ has: page.getByRole("link", { name: `Xem chi tiết mẫu ${template.name}`, exact: true }) });
    await expect(card.locator(".template-cover h3")).toContainText(groom.name);
    await expect(card.locator(".template-cover h3")).toContainText(bride.name);
  }
  for (const template of templates) {
    const { groom, bride } = weddingForTemplate(template).couple;
    await page.goto(`/thumbnail/${template.slug}`);
    await expect(page.locator('[data-text-id="hero.groom"]')).toHaveText(groom.name);
    await expect(page.locator('[data-text-id="hero.bride"]')).toHaveText(bride.name);
    await page.goto(`/demo/${template.slug}?readOnly=true`);
    await expect(page.locator(".wedding-opening h1")).toContainText(groom.name);
    await expect(page.locator(".wedding-opening h1")).toContainText(bride.name);
    await page.goto(`/templates/${template.slug}`);
    const detail = page.frameLocator(".detail-live-preview iframe");
    await expect(detail.locator('[data-text-id="hero.groom"]')).toHaveText(groom.name);
    await expect(detail.locator('[data-text-id="hero.bride"]')).toHaveText(bride.name);
    await page.goto(`/editor/${template.slug}`);
    const editor = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
    await expect(editor.locator('[data-text-id="hero.groom"]')).toHaveText(groom.name);
    await expect(editor.locator('[data-text-id="hero.bride"]')).toHaveText(bride.name);
  }
});
