import { expect, test } from "@playwright/test";

test("site icons and bilingual social card are shared across application routes", async ({ page, request }) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    for (const route of ["/", "/editor/hy-su", "/dang-nhap", "/partner", "/admin"]) {
      await page.goto(route);
      await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveAttribute("href", "/brand/cardora-icon-v2.svg");
      await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", "/brand/cardora-apple-v2.png");
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /^https?:\/\/.+\/brand\/cardora-social-v2\.png$/);
      await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
      await expect(page.locator('meta[property="og:locale:alternate"]')).toHaveAttribute("content", "en_US");
      await expect(page.locator('meta[property="og:description"]')).toHaveAttribute("content", /Tạo thiệp.*Create/);
    }
  }
  for (const url of ["/favicon.ico?v=2", "/brand/cardora-icon-v2.svg", "/brand/cardora-icon-v2-32.png",
    "/brand/cardora-icon-v2-192.png", "/brand/cardora-icon-v2-512.png", "/brand/cardora-apple-v2.png", "/brand/cardora-social-v2.png"]) {
    expect((await request.get(url)).status(), url).toBe(200);
  }
});
