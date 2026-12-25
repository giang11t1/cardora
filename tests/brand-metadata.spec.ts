import { expect, test } from "@playwright/test";

test("site icons and product social banner are shared without replacing template covers", async ({ page, request }) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    for (const route of ["/", "/templates", "/templates/the-eternity", "/pricing", "/demo/the-eternity",
      "/editor/hy-su", "/dang-nhap", "/dang-ky", "/tai-khoan", "/partner", "/admin"]) {
      await page.goto(route);
      await expect(page.locator('link[rel="icon"][type="image/x-icon"]')).toHaveAttribute("href", "/favicon.ico?v=3");
      await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", "/apple-touch-icon.png?v=3");
      await expect(page.locator('link[rel="icon"]')).toHaveCount(4);
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", route === "/templates/the-eternity"
        ? /^https?:\/\/.+\/images\/wedding-hero\.jpg$/ : "https://cardora.vn/images/social/cardora-homepage-v2.jpg");
      await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
      if (["/editor/hy-su", "/dang-nhap", "/dang-ky", "/tai-khoan", "/partner", "/admin"].includes(route)) {
        await expect(page.locator('meta[property="og:locale:alternate"]')).toHaveAttribute("content", "en_US");
        await expect(page.locator('meta[property="og:description"]')).toHaveAttribute("content", /Tạo thiệp.*Create/);
      }
    }
  }
  for (const url of ["/favicon.ico?v=3", "/brand/cardora-icon-v3-32.png",
    "/brand/cardora-icon-v3-192.png", "/brand/cardora-icon-v3-512.png", "/icon.png?v=3", "/apple-touch-icon.png?v=3", "/images/social/cardora-homepage-v2.jpg"]) {
    const response = await request.get(url);
    expect(response.status(), url).toBe(200);
    expect(response.headers()["content-type"], url).toMatch(url.includes(".ico") ? /image\/(x-icon|vnd.microsoft.icon)/ : url.endsWith(".jpg") ? /image\/jpeg/ : /image\/png/);
  }
});
