import { expect, test } from "@playwright/test";

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`Moonlit Garden demo and editor at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/demo/moonlit-garden");
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await expect(page.locator(".moonlit-hero")).toBeVisible();
    await expect(page.locator('[data-text-id="hero.bride"]')).toBeVisible();
    await expect(page.getByText("Một đêm trăng, một lời hẹn")).toBeVisible();
    await expect(page.locator('[data-text-id="hero.title"]')).toHaveCSS("color", "rgb(247, 238, 220)");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: test.info().outputPath("moonlit-demo.png") });
    await page.goto("/editor/moonlit-garden");
    const app = page.locator(".editor-app:visible");
    await expect(app).toBeVisible();
    await expect(app.locator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
  });
}
