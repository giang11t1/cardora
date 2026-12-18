import { expect, test } from "@playwright/test";
import { templates } from "../src/lib/catalog";

for (const template of templates) {
  test(`${template.slug} editor synchronizes English interface and invitation`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("cardora:application-locale", "en"));
    await page.goto(`/editor/${template.slug}`);
    await page.locator(".editor-toolrail").getByRole("button", { name: "Details", exact: true }).click();
    await expect(page.locator(".module-event-editor").first().getByLabel("Event name")).toHaveValue("Bride's ceremony");
    const frame = page.frameLocator(".editor-preview-frame iframe");
    await expect(frame.locator(".invitation-theme")).toHaveAttribute("lang", "en");
    await expect(frame.locator('[data-text-id="event:bride:title"]')).toHaveText("Bride's ceremony");
    await expect(page.getByRole("group", { name: "Invitation language" })).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Application language" })).toHaveCount(1);
  });
  test(`${template.slug} unpublished preview allows both languages without payment`, async ({ page }) => {
    await page.goto(`/demo/${template.slug}?autoPreview=true&returnTo=/editor/${template.slug}`);
    const root = page.locator(".invitation-theme");
    const languages = page.getByRole("group", { name: "Invitation language" });
    await expect(root).toHaveAttribute("lang", "vi");
    await languages.getByRole("button", { name: "English" }).click();
    await expect(root).toHaveAttribute("lang", "en");
    await languages.getByRole("button", { name: "Vietnamese" }).click();
    await expect(root).toHaveAttribute("lang", "vi");
  });
}

for (const width of [390, 1440]) test(`unpublished preview is independent from website locale at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(() => localStorage.setItem("cardora:application-locale", "en"));
  await page.goto("/demo/dear-love?autoPreview=true");
  await page.getByRole("group", { name: "Invitation language" }).getByRole("button", { name: "English" }).click();
  await expect(page.locator(".invitation-theme")).toHaveAttribute("lang", "en");
  await page.getByRole("group", { name: "Invitation language" }).getByRole("button", { name: "Vietnamese" }).click();
  await expect(page.locator(".invitation-theme")).toHaveAttribute("lang", "vi");
  await expect(page.getByRole("group", { name: "Invitation language" })).toHaveCount(1);
});

test("a newly created local draft previews bilingually without altering custom names", async ({ page }) => {
  await page.goto("/templates/hy-su");
  await page.locator(".detail-actions:visible").getByRole("button", { name: "Dùng mẫu này" }).click();
  await expect(page).toHaveURL(/\/editor\/[0-9a-f-]{36}/);
  await page.locator(".editor-toolrail").getByRole("button", { name: "Thông tin", exact: true }).click();
  await page.getByLabel("Tên cô dâu", { exact: true }).fill("Tên riêng");
  const [preview] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("link", { name: "Xem trước", exact: true }).click(),
  ]);
  const root = preview.locator(".invitation-theme");
  await expect(root).toHaveAttribute("lang", "vi");
  await preview.getByRole("group", { name: "Invitation language" }).getByRole("button", { name: "English" }).click();
  await expect(root).toHaveAttribute("lang", "en");
  await preview.getByRole("button", { name: "Open invitation", exact: true }).click();
  await expect(root.locator('[data-text-id="hero.bride"]').first()).toHaveText("Tên riêng");
  await preview.reload();
  await preview.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
  await expect(root.locator('[data-text-id="hero.bride"]').first()).toHaveText("Tên riêng");
});

test("pricing identifies bilingual support as Luxury only", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cardora:application-locale", "en"));
  await page.goto("/pricing");
  const cards = page.locator(".price-card:visible");
  await expect(cards.nth(0)).toContainText("Bilingual wedding invitations (Vietnamese & English) not included");
  await expect(cards.nth(1)).toContainText("Bilingual wedding invitations (Vietnamese & English) not included");
  await expect(cards.nth(2)).toContainText("Bilingual wedding invitations (Vietnamese & English)");
});
