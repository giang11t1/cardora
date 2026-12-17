import { expect, test } from "@playwright/test";

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 960 }]) {
  test(`current catalog prices are consistent at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    for (const path of ["/", "/pricing"]) {
      await page.goto(path);
      for (const [plan, price] of [["Basic", "129.000đ"], ["Premium", "249.000đ"], ["Luxury", "349.000đ"]]) {
        const card = page.locator(".price-card").filter({ has: page.getByRole("heading", { name: plan, exact: true }) });
        await expect(card).toContainText(price);
      }
    }
    await page.goto("/templates/hy-su");
    await expect(page.locator(".detail-price")).toContainText("129.000đ");
  });
}
