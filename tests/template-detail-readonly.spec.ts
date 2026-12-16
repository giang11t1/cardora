import { expect, test } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { createInitialDraft } from "../src/lib/draft";
import { weddingForTemplate } from "../src/lib/wedding";
import { demoUrl } from "../src/lib/demo-navigation";

const editorFrame = 'iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]';

test("all template details are read-only showcases with two stacked actions", async ({ page }) => {
  test.setTimeout(120000);
  for (const template of templates) {
    await page.goto(`/templates/${template.slug}`);
    const detail = page.locator(".detail-page:visible");
    await expect(detail.locator("h1")).toContainText(template.name);
    await expect(detail.locator(".detail-copy > p").first()).toHaveText(template.description);
    await expect(detail.locator(".detail-palette > .theme-swatch")).toHaveCount(template.colors.length);
    await expect(detail.locator('.detail-palette > .theme-swatch[aria-pressed=true]')).toHaveCount(1);
    await expect(detail.locator(".detail-price")).toContainText("Giá dự kiến");
    await expect(detail.locator(".detail-features > span")).toHaveCount(6);
    await expect(page.locator(".detail-page form, .editor-section, .wedding-document-editor, [contenteditable=true]")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Xem trước/ })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Sửa thông tin buổi lễ" })).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const actions = detail.locator(".detail-actions");
    await expect(actions.getByRole("button", { name: "Dùng mẫu này" })).toBeVisible();
    await expect(actions.getByRole("link", { name: "Mở demo trực tiếp" })).toHaveAttribute("href", demoUrl(template.slug, { readOnly: true, returnTo: `/templates/${template.slug}` }));
    expect(await actions.evaluate((element) => {
      const [primary, secondary] = Array.from(element.children).map((item) => item.getBoundingClientRect());
      return secondary.top >= primary.bottom && Math.abs(secondary.left - primary.left) < 1;
    })).toBe(true);
    const phone = page.frameLocator(".detail-live-preview:visible iframe");
    await expect(detail.locator(".detail-live-controls")).toHaveCount(0);
    await expect(phone.locator(".wedding-music-toggle")).toBeVisible();
    await expect(phone.locator("#rsvp").getByRole("combobox", { name: /Phản hồi/ })).toBeVisible();
    await expect(phone.locator(".wedding-opening, .demo-envelope, #editor-image-toolbar, [contenteditable=true]")).toHaveCount(0);
    await expect(phone.locator("h1")).toBeVisible();
  }
});

for (const slug of ["hy-su", "dear-love", "just-married"] as const) {
  test(`${slug}: demo preserves defaults and creating an editor leaves existing drafts intact`, async ({ page }) => {
    const template = templates.find((item) => item.slug === slug)!;
    const draft = createInitialDraft(weddingForTemplate(template));
    draft.brideName = "Bản nháp được giữ";
    await page.goto(`/templates/${slug}`);
    await page.evaluate(({ slug, draft }) => localStorage.setItem(`hy:draft:${slug}`, JSON.stringify(draft)), { slug, draft });
    await page.locator(".detail-actions").getByRole("link", { name: "Mở demo trực tiếp" }).click();
    await expect(page).toHaveURL(demoUrl(slug, { readOnly: true, returnTo: `/templates/${slug}` }));
    await expect(page.locator("h1:visible")).toContainText("Thanh Hà");
    await expect(page.locator("h1:visible")).not.toContainText(draft.brideName);
    await expect(page.getByRole("button", { name: "Mở thiệp cưới" })).toBeVisible();
    await expect(page.locator(".editor-section, #editor-image-toolbar, [contenteditable=true]")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Khôi phục thông tin mẫu" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Cá nhân hóa" })).toHaveCount(0);
    expect(await page.evaluate((slug) => JSON.parse(localStorage.getItem(`hy:draft:${slug}`)!).brideName, slug)).toBe(draft.brideName);

    await page.goto(`/templates/${slug}`);
    await page.locator(".detail-actions:visible").getByRole("button", { name: "Dùng mẫu này" }).click();
    await expect(page).toHaveURL(/\/editor\/[0-9a-f-]{36}/);
    const editorUrl = page.url();
    const id = new URL(editorUrl).pathname.split("/").pop()!;
    const frame = page.frameLocator(`${editorFrame}:visible`);
    await expect(frame.locator(".invitation-theme")).toHaveAttribute("data-continuous-editor", "true");
    await expect(frame.locator("h1")).not.toContainText(draft.brideName);
    expect(await page.evaluate((slug) => JSON.parse(localStorage.getItem(`hy:draft:${slug}`)!).brideName, slug)).toBe(draft.brideName);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const nav = page.getByRole("navigation", { name: "Công cụ thiết kế" });
    await nav.getByRole("button", { name: "Thông tin", exact: true }).click();
    await page.getByRole("button", { name: "Chọn mẫu & cá nhân hóa" }).click();
    await page.getByLabel("Tên cô dâu", { exact: true }).fill("Tên đã sửa trong Editor");
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(frame.locator("h1")).toContainText("Tên đã sửa trong Editor");
    await page.getByRole("button", { name: /Thay ảnh nhanh/ }).click();
    await page.locator(".quick-image").filter({ has: page.getByRole("button", { name: "Xem ảnh 1 trong album", exact: true }) }).locator('input[type="file"]').setInputFiles("public/images/flowers.jpg");
    await expect.poll(() => page.evaluate((id) => JSON.parse(localStorage.getItem(`hy:presentation:${id}:v1`) ?? "null")?.galleryImages?.[0]?.src, id)).toMatch(/^local-image:/);
    await page.getByRole("button", { name: "Xem ảnh 1 trong album", exact: true }).click();
    await expect(frame.locator('[data-gallery-image-id="photo-0"]')).toHaveAttribute("data-editor-selected", "true");
    await expect(frame.locator('[data-gallery-image-id="photo-0"] img')).toHaveAttribute("src", /^blob:/);
    await expect.poll(() => page.locator(editorFrame).evaluate((element) => element.clientHeight)).toBeGreaterThan(3000);
    expect(await frame.locator("html").evaluate(() => window.scrollY)).toBe(0);
    await page.goto(editorUrl);
    await expect(frame.locator("h1")).toContainText("Tên đã sửa trong Editor");
    await page.getByRole("button", { name: /Thay ảnh nhanh/ }).click();
    await page.getByRole("button", { name: "Xem ảnh 1 trong album", exact: true }).click();
    await expect(frame.locator('[data-gallery-image-id="photo-0"] img')).toHaveAttribute("src", /^blob:/);
  });
}

test("mobile Detail actions and related cards navigate without personalization panels", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/templates/dear-love");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await expect(page.locator(".detail-actions a").last()).toHaveText(/Mở demo trực tiếp/);
  await page.getByRole("link", { name: "Xem chi tiết mẫu Hỷ Sự", exact: true }).click();
  await expect(page).toHaveURL("/templates/hy-su");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.locator(".detail-actions").getByRole("button", { name: "Dùng mẫu này" }).click();
  await expect(page).toHaveURL(/\/editor\/[0-9a-f-]{36}/);
  await expect(page.frameLocator(editorFrame).locator(".invitation-theme")).toHaveAttribute("data-continuous-editor", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
