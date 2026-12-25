import { expect, test } from "@playwright/test";

const categoryPaths = ["/thiep-cuoi-online", "/thiep-cuoi-song-ngu", "/thiep-cuoi-online-co-nhac", "/thiep-cuoi-online-rsvp"];
const articlePaths = ["/cam-nang/cach-tao-thiep-cuoi-online", "/cam-nang/thiep-cuoi-online-la-gi", "/cam-nang/cach-gui-thiep-cuoi-online"];

test("homepage editorial content and links are present in server-rendered HTML", async ({ request }) => {
  const response = await request.get("/");
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain("Thiệp mời online, dấu ấn riêng của bạn");
  expect(html).toContain("Cẩm nang ngày cưới");
  for (const path of [...categoryPaths, ...articlePaths, "/cam-nang"]) {
    expect(html).toContain(`href="${path}"`);
    expect((await request.get(path)).status(), path).toBe(200);
  }
});

for (const width of [320, 390, 768, 1024, 1440]) {
  for (const locale of ["vi", "en"] as const) {
    test(`homepage editorial is responsive at ${width}px in ${locale}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.addInitScript((value) => localStorage.setItem("cardora:application-locale", value), locale);
      await page.goto("/");
      const shell = page.locator("body > .storefront");
      const editorial = shell.locator(".home-editorial");
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(editorial.locator("h2")).toHaveText(locale === "vi"
        ? ["Thiệp mời online, dấu ấn riêng của bạn", "Cẩm nang ngày cưới"]
        : ["Online invitations, unmistakably yours", "The wedding journal"]);
      await expect(editorial.locator("h3")).toHaveCount(7);
      await expect(shell.locator("main h1")).toHaveCount(1);
      await expect(editorial.locator(".home-discovery-card")).toHaveCount(4);
      await expect(editorial.locator(".home-journal-card")).toHaveCount(3);
      await expect(editorial).not.toContainText("129.000đ");
      for (const path of [...categoryPaths, ...articlePaths, "/cam-nang"]) await expect(editorial.locator(`a[href="${path}"]`)).toHaveCount(1);
      await editorial.scrollIntoViewIfNeeded();
      for (const image of await editorial.locator("img").all()) {
        await image.scrollIntoViewIfNeeded();
        await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
      }
      const layout = await editorial.evaluate((node) => {
        const grid = (selector: string) => getComputedStyle(node.querySelector(selector)!).gridTemplateColumns.split(" ").length;
        const boxes = Array.from(node.querySelectorAll(".home-discovery-card, .home-journal-card"), (element) => {
          const box = element.getBoundingClientRect();
          return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
        });
        return { categories: grid(".home-discovery-grid"), articles: grid(".home-journal-grid"), boxes, documentWidth: document.documentElement.scrollWidth };
      });
      expect(layout.documentWidth).toBeLessThanOrEqual(width);
      expect(layout.categories).toBe(width < 341 ? 1 : width < 1024 ? 2 : 4);
      expect(layout.articles).toBe(width < 768 ? 1 : 3);
      for (const [index, a] of layout.boxes.entries()) {
        expect(a.left).toBeGreaterThanOrEqual(0);
        expect(a.right).toBeLessThanOrEqual(width);
        for (const b of layout.boxes.slice(index + 1)) expect(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top).toBeTruthy();
      }
    });
  }
}
