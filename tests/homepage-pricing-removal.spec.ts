import { expect, test } from "@playwright/test";

for (const width of [390, 768, 1440]) {
  for (const locale of ["vi", "en"] as const) {
    test(`homepage omits pricing at ${width}px in ${locale}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((value) => localStorage.setItem("cardora:application-locale", value), locale);
      await page.goto("/");
      const shell = page.locator("body > .storefront");
      const main = shell.locator("#main-content");
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(main.locator("#pricing, .price-card, .pricing-grid, .free-plan, .pricing-note")).toHaveCount(0);
      await expect(main.locator("#features + #partner")).toBeVisible();
      await expect(main.locator(".home-editorial")).not.toContainText("129.000đ");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      const gap = await main.locator("#partner").evaluate((partner) => {
        const features = partner.previousElementSibling!;
        return partner.getBoundingClientRect().top - features.getBoundingClientRect().bottom
          + parseFloat(getComputedStyle(partner).paddingTop);
      });
      expect(gap).toBeGreaterThanOrEqual(40);
      expect(gap).toBeLessThanOrEqual(80);

      const name = locale === "vi" ? "Bảng giá" : "Pricing";
      const footerLink = shell.locator(".site-footer").getByRole("link", { name, exact: true });
      await expect(footerLink).toHaveAttribute("href", "/pricing");
      await footerLink.click();
      await expect(page).toHaveURL(/\/pricing$/);
      await expect(page.locator("body > .storefront .price-card:visible")).toHaveCount(3);
      await page.goto("/");
      const header = shell.locator(".site-header");
      if (width <= 800) await header.getByRole("button", { name: locale === "vi" ? "Mở menu" : "Open menu" }).click();
      const nav = header.locator(width <= 800 ? ".mobile-nav" : ".desktop-nav");
      await nav.getByRole("link", { name, exact: true }).click();
      await expect(page).toHaveURL(/\/pricing$/);
      await expect(page.locator("body > .storefront .price-card:visible")).toHaveCount(3);
      await expect(page.locator("body > .storefront .free-plan:visible")).toBeVisible();
      await expect(page.locator("body > .storefront .price-card:visible").first().getByRole("link")).toHaveAttribute("href", "/templates");
    });
  }
}
