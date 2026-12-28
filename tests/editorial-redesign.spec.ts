import { expect, test } from "@playwright/test";
import { guideArticles, seoLandings, seoPublicPaths } from "../src/lib/seo-content";
import { publishingPackages } from "../src/config/publishing-packages";
import { currency, templates } from "../src/lib/catalog";

test("all editorial routes retain content, metadata, links and accessible page structure", async ({ page }) => {
  test.setTimeout(120000);
  for (const path of seoPublicPaths) {
    await page.goto(path);
    await expect(page.locator("main:visible h1")).toHaveCount(1);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://cardora.vn${path}`);
    await expect(page.locator("main:visible .editorial-hero-image img")).toHaveAttribute("alt", /.+/);
    await expect(page.locator("main:visible .editorial-cta a[href='/templates']")).toHaveCount(2);
    expect(await page.locator("main:visible a[href=''], main:visible img:not([alt]), main:visible button:not([aria-label]):empty").count()).toBe(0);
    for (const image of await page.locator("main:visible img").all()) {
      await image.scrollIntoViewIfNeeded();
      await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    }
    if (path.startsWith("/cam-nang/")) {
      const article = guideArticles.find((item) => path === `/cam-nang/${item.slug}`)!;
      const toc = page.locator("main:visible .editorial-toc");
      await expect(toc.locator("a")).toHaveCount(article.sections.length);
      for (let index = 0; index < article.sections.length; index++) {
        await expect(page.locator(`main:visible #section-${index + 1} h2`)).toHaveText(article.sections[index].heading);
      }
      await expect(page.locator(`main:visible .seo-guide-grid a[href="${path}"]`)).toHaveCount(0);
    } else if (path !== "/cam-nang") {
      const landing = seoLandings.find((item) => path === `/${item.slug}`)!;
      await expect(page.locator(`main:visible .seo-discovery a[href="${path}"]`)).toHaveCount(0);
      for (const plan of publishingPackages) await expect(page.locator("main:visible .seo-price-card").filter({ has: page.getByRole("heading", { name: plan.name, exact: true }) })).toContainText(currency(plan.price));
      for (const slug of landing.templates) {
        const template = templates.find((item) => item.slug === slug)!;
        const card = page.locator("main:visible .seo-template-card").filter({ has: page.getByRole("heading", { name: template.name, exact: true }) });
        await expect(card).toContainText(currency(template.price));
        await expect(card.locator(`a[href="/templates/${slug}"]`).first()).toBeVisible();
      }
    }
  }
});

test("editorial links lead to existing public routes", async ({ page, request }) => {
  test.setTimeout(120000);
  const paths = new Set<string>();
  for (const path of seoPublicPaths) {
    await page.goto(path);
    for (const href of await page.locator("main:visible a[href^='/']").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")!))) {
      paths.add(href.split("#")[0]);
    }
  }
  for (const path of paths) expect((await request.get(path)).status(), path).toBe(200);
});

for (const width of [320, 375, 390, 430, 768, 1024, 1280, 1440, 1920]) {
  for (const locale of ["vi", "en"] as const) {
    test(`editorial pages fit ${width}px in ${locale}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.addInitScript((value) => localStorage.setItem("cardora:application-locale", value), locale);
      for (const path of ["/thiep-cuoi-online", "/cam-nang", "/cam-nang/quan-ly-khach-moi-rsvp"]) {
        await page.goto(path);
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await expect(page.locator("main:visible h1")).toBeVisible();
        await expect(page.locator("main:visible .editorial-cta")).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(width);
        if (path.startsWith("/cam-nang/")) {
          const toc = page.locator("main:visible .editorial-toc details");
          await toc.locator("summary").click();
          await expect(toc).not.toHaveAttribute("open");
          await toc.locator("summary").press("Enter");
          await expect(toc).toHaveAttribute("open");
        }
      }
      if (locale === "vi" && [320, 768, 1440].includes(width)) {
        await page.screenshot({ path: info.outputPath(`article-${width}.png`), fullPage: true, animations: "disabled" });
      }
    });
  }
}
