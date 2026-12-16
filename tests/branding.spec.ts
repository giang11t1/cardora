import { expect, test } from "@playwright/test";

test("Cardora metadata, icons and shared branding are present", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Cardora – Tạo thiệp mời online đẹp và cá nhân hóa.");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", "Tạo thiệp cưới, thiệp sinh nhật, thiệp mời sự kiện online với Cardora. Thiết kế tinh tế, hiệu ứng sống động và mang dấu ấn riêng của bạn.");
  await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute("content", "Cardora");
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "Cardora – Tạo thiệp mời online đẹp và cá nhân hóa.");
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute("content", "Tạo thiệp cưới, thiệp sinh nhật, thiệp mời sự kiện online với Cardora. Thiết kế tinh tế, hiệu ứng sống động và mang dấu ấn riêng của bạn.");
  await expect(page.locator('meta[name="twitter:title"]')).toHaveAttribute("content", "Cardora – Tạo thiệp mời online đẹp và cá nhân hóa.");
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
  await expect(page.locator("header").getByRole("link", { name: "Cardora — trang chủ" })).toBeVisible();
  await expect(page.locator("footer")).toContainText("Mỗi tấm thiệp, một câu chuyện.");
  await expect(page.locator("footer")).toContainText("Make every moment special.");
  await page.goto("/templates");
  await expect(page).toHaveTitle("Bộ sưu tập thiệp cưới | Cardora");
  await expect(page.getByRole("option", { name: "Gợi ý từ Cardora" })).toHaveCount(1);
});

for (const width of [320, 375, 768, 1440]) {
  test(`logo fits the navigation at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const header = page.getByRole("banner");
    const logo = header.getByRole("link", { name: "Cardora — trang chủ" });
    const logoBox = await logo.boundingBox();
    const ctaBox = await header.locator(".header-cta").boundingBox();
    expect(logoBox).not.toBeNull();
    expect(ctaBox).not.toBeNull();
    expect(logoBox!.x + logoBox!.width).toBeLessThanOrEqual(ctaBox!.x);
    await expect(logo.locator("svg")).toBeVisible();
    await expect(logo.locator("svg image")).toHaveAttribute("href", "/images/logo.svg");
    if (width <= 768) {
      const menu = header.getByRole("button", { name: "Mở menu" });
      if (await menu.isVisible()) {
        const menuBox = await menu.boundingBox();
        expect(menuBox!.x).toBeGreaterThanOrEqual(ctaBox!.x + ctaBox!.width);
        expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(width);
        await menu.click();
        await expect(header.getByRole("navigation", { name: "Điều hướng di động" })).toBeVisible();
      }
    }
  });
}
