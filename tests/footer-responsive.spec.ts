import { expect, test } from "@playwright/test";

const configured = process.env.PLAYWRIGHT_CONTACT_CONFIGURED === "1";

for (const width of [320, 375, 390, 430, 768, 1024, 1280, 1440, 1920]) {
  test(`footer layout and controls at ${width}px in both languages`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const hydrationErrors: string[] = [];
    page.on("pageerror", (error) => hydrationErrors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error" && /hydrat/i.test(message.text())) hydrationErrors.push(message.text());
    });
    await page.goto("/");

    for (const locale of ["vi", "en"] as const) {
      await page.evaluate((value) => {
        localStorage.setItem("cardora:application-locale", value);
        window.dispatchEvent(new Event("cardora-app-locale"));
      }, locale);
      const shell = page.locator("body > .storefront");
      const footer = shell.locator(".site-footer");
      await expect(footer.locator(".footer-nav").first().locator("h3")).toHaveText(locale === "vi" ? "Khám phá" : "Explore");
      await expect(footer.locator(".footer-bottom")).toContainText(locale === "vi" ? "Thanh toán an toàn qua payOS" : "Secure payment");
      await footer.evaluate((element) => window.scrollTo(0, element.getBoundingClientRect().top + window.scrollY - window.innerHeight + 10));
      await expect(shell.locator(".back-to-top")).toBeHidden();
      if (configured) await expect(shell.locator(".contact-widget")).toBeHidden();
      await footer.scrollIntoViewIfNeeded();
      await expect(shell.locator(".back-to-top")).toBeHidden();
      if (configured) {
        await expect(shell.locator(".contact-widget")).toBeHidden();
        await expect(footer.locator(".footer-contact a")).toHaveCount(4);
        await expect(footer.locator(".footer-contact")).toContainText(locale === "vi" ? "Liên hệ Cardora" : "Contact Cardora");
        await expect(footer.getByRole("link", { name: locale === "vi" ? "Gọi hotline" : "Call our hotline" })).toHaveAttribute("href", /^tel:/);
      }

      const geometry = await footer.evaluate((element) => {
        const rect = (node: Element) => {
          const box = node.getBoundingClientRect();
          return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height };
        };
        const sections = Array.from(element.querySelectorAll(".footer-top > div"), rect);
        const links = Array.from(element.querySelectorAll(".footer-nav > a, .footer-contact-list > a, .footer-bottom > *"), rect);
        const brand = rect(element.querySelector(".footer-brand")!);
        const logo = rect(element.querySelector(".footer-brand .cardora-logo")!);
        const clippedLinks = Array.from(element.querySelectorAll<HTMLElement>(".footer-nav > a"), (link) => link.scrollWidth > link.clientWidth);
        const columns = getComputedStyle(element.querySelector(".footer-top")!).gridTemplateColumns.split(" ").length;
        return { documentWidth: document.documentElement.scrollWidth, sections, links, brand, logo, clippedLinks, columns };
      });
      expect(geometry.documentWidth).toBeLessThanOrEqual(width);
      expect(geometry.columns).toBe(width >= 1024 ? 4 : 2);
      expect(geometry.clippedLinks).not.toContain(true);
      for (const box of [...geometry.sections, ...geometry.links]) {
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(width);
        expect(box.width).toBeGreaterThan(0);
      }
      for (const [index, a] of geometry.sections.entries()) {
        for (const b of geometry.sections.slice(index + 1)) {
          expect(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top).toBeTruthy();
        }
        for (const [index, a] of geometry.links.entries()) {
          for (const b of geometry.links.slice(index + 1)) {
            expect(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top).toBeTruthy();
          }
        }
      }
      if (width < 768) {
        expect(geometry.logo.width).toBeGreaterThanOrEqual(120);
        expect(geometry.logo.width).toBeLessThanOrEqual(140);
        expect(Math.abs((geometry.logo.left + geometry.logo.right) / 2 - width / 2)).toBeLessThan(1);
        expect(geometry.brand.bottom).toBeLessThanOrEqual(geometry.sections[1].top);
        if (configured) {
          const icon = footer.locator(".footer-contact-icon").first();
          await expect(icon).toHaveCSS("width", "44px");
          await expect(icon).toHaveCSS("height", "44px");
        }
      }
      for (const href of ["/templates", "/pricing", "/#how-it-works", "/#about", "/#faq", "/thiep-cuoi-online", "/cam-nang"]) {
        await expect(footer.locator(`a[href="${href}"]`).first()).toHaveCount(1);
      }
      await footer.locator(".footer-back-to-top").click();
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      if (configured) await expect(shell.locator(".contact-widget")).toBeVisible();
    }
    expect(hydrationErrors).toEqual([]);
  });
}
