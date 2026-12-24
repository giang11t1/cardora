import { expect, test } from "@playwright/test";

test("Moonlit Garden appears on the homepage and in the detail preview", async ({ page }) => {
  await page.goto("/");
  const card = page.locator(".template-card").filter({ has: page.getByRole("link", { name: "Xem chi tiết mẫu Moonlit Garden", exact: true }) });
  await expect(card.locator(".template-cover")).toBeVisible();
  await expect(card.locator(".template-cover img")).toHaveAttribute("src", /moonlit-garden-cinematic/);
  await expect(card.locator(".cover-minimal")).toHaveCSS("color", "rgb(255, 250, 240)");
  await card.screenshot({ path: test.info().outputPath("moonlit-card.png") });
  await page.goto("/templates/moonlit-garden");
  const detail = page.frameLocator(".detail-live-preview iframe");
  await expect(detail.locator(".moonlit-hero [data-invitation-image-id=hero] img")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("moonlit-detail.png"), fullPage: true });
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 768, height: 1024 }, { width: 390, height: 844 }, { width: 375, height: 812 }]) {
  test(`Moonlit Garden demo at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/demo/moonlit-garden");
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await expect(page.locator(".moonlit-hero")).toBeVisible();
    await expect(page.locator('[data-text-id="hero.bride"]')).toBeVisible();
    await expect(page.getByText("Một đêm trăng, một lời hẹn")).toBeVisible();
    await expect(page.locator('[data-text-id="hero.title"]')).toHaveCSS("color", "rgb(255, 250, 240)");
    await expect(page.locator(".moonlit-hero [data-invitation-image-id=hero] img")).toBeVisible();
    expect(await page.locator(".moonlit-hero").evaluate((hero) => {
      const bounds = hero.getBoundingClientRect();
      return document.elementFromPoint(bounds.left + bounds.width * .8, bounds.top + bounds.height * .3)?.closest("[data-invitation-image-id]")?.getAttribute("data-invitation-image-id");
    })).toBe("hero");
    await expect(page.locator(".wedding-closing")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    for (const section of await page.locator(".moonlit-garden section").all()) await section.scrollIntoViewIfNeeded();
    const gallery = page.locator(".module-gallery-open").first();
    await gallery.click();
    await expect(page.locator(".wedding-gallery-dialog")).toBeVisible();
    await page.getByRole("button", { name: "Đóng album ảnh" }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: test.info().outputPath("moonlit-demo.png"), fullPage: true });
  });
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`Moonlit Garden editor at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/editor/moonlit-garden");
    const app = page.locator(".editor-app:visible");
    await expect(app).toBeVisible();
    await expect(app.locator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: test.info().outputPath("moonlit-editor.png"), fullPage: true });
  });
}
