import { expect, test } from "@playwright/test";

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`The Eternity cinematic invitation and palettes at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/demo/the-eternity");
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    const hero = page.locator(".eternity-hero");
    await expect(hero.locator(".eternity-arch")).toBeVisible();
    await expect(hero.locator(".eternity-silk")).toHaveCount(2);
    await expect(hero.locator(".eternity-floral")).toHaveCount(2);
    await expect(hero.locator(".eternity-rings i")).toHaveCount(2);
    await expect(hero.locator('[data-text-id="hero.bride"]')).toBeVisible();
    await expect(hero.locator(".hero-background img")).toHaveCSS("filter", "none");
    await expect(page.locator(".wedding-closing .eternity-closing-photo img")).toBeAttached();
    for (const selector of [".wedding-calendar", ".couple-section", ".story-section", ".wedding-venues", ".module-gallery", "#rsvp", ".gift-section", ".wedding-closing"]) {
      await expect(page.locator(selector)).toHaveCount(1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await hero.screenshot({ path: test.info().outputPath(`eternity-${viewport.width}.png`) });
  });
}

test("Eternity palette selection preserves editor and saved design", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/editor/the-eternity");
  const app = page.locator(".editor-app:visible");
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await expect(frame.locator(".invitation-theme")).toHaveAttribute("data-editor-preview-hydrated", "true");
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa", exact: true }).click();
  const palette = app.getByRole("region", { name: "Màu chủ đạo của thiệp" });
  const image = frame.locator(".eternity-hero .hero-background img");
  const src = await image.getAttribute("src");
  for (const [name, id] of [["Pearl Ivory", "pearl"], ["Midnight Romance", "midnight"], ["Emerald Luxury", "emerald"], ["Golden Eternity", "original"]]) {
    await palette.getByRole("button", { name, exact: true }).click();
    await expect(frame.locator(".invitation-theme")).toHaveAttribute("data-theme-variant", id);
    await expect(frame.locator(".eternity-arch")).toBeAttached();
    await expect(image).toHaveAttribute("src", src!);
  }
  await palette.getByRole("button", { name: "Emerald Luxury", exact: true }).click();
  await app.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
  await page.reload();
  await expect(frame.locator(".invitation-theme")).toHaveAttribute("data-theme-variant", "emerald");
  const frameGeometry = await page.locator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]').evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y, scale: rect.width / (element as HTMLIFrameElement).offsetWidth };
  });
  const brideGeometry = await frame.locator('[data-text-id="hero.bride"]').evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });
  await page.mouse.click(frameGeometry.x + brideGeometry.x * frameGeometry.scale, frameGeometry.y + brideGeometry.y * frameGeometry.scale);
  await expect(app.getByRole("complementary", { name: "Thông tin thiệp" })).toHaveClass(/is-text-editing/);
});
