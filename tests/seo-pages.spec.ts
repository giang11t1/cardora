import { expect, test } from "@playwright/test";
import { guideArticles, seoLandings, seoPublicPaths } from "../src/lib/seo-content";
import { templates } from "../src/lib/catalog";

const publicPaths = ["/", "/templates", "/pricing", ...seoPublicPaths, ...templates.map((item) => `/templates/${item.slug}`)];

test("all intended public SEO pages return server-rendered, indexable HTML with unique metadata", async ({ request }) => {
  test.setTimeout(120_000);
  const titles = new Set<string>(), descriptions = new Set<string>();
  for (const path of publicPaths) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const html = await response.text();
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
    const description = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
    expect(title, path).toBeTruthy();
    expect(description, path).toBeTruthy();
    expect(titles.has(title!), path).toBe(false);
    expect(descriptions.has(description!), path).toBe(false);
    titles.add(title!); descriptions.add(description!);
    expect(html, path).toContain(`<link rel="canonical" href="https://cardora.vn${path === "/" ? "" : path}"`);
    expect(html, path).toContain('name="robots" content="index, follow"');
    expect(html, path).not.toContain('name="robots" content="noindex');
    expect(html, path).toMatch(/<h1[^>]*>/);
    if (seoPublicPaths.includes(path)) {
      expect(html).toContain('href="/templates"');
      expect(html).toContain('href="/pricing"');
      expect(html).toContain("BreadcrumbList");
      const editorial = path.startsWith("/cam-nang/")
        ? guideArticles.find((item) => `/cam-nang/${item.slug}` === path)
        : seoLandings.find((item) => `/${item.slug}` === path);
      if (editorial) {
        expect(html, path).toContain(`<p>${editorial.intro}</p>`);
        for (const section of editorial.sections) expect(html, path).toContain(`<h2>${section.heading}</h2>`);
      }
    }
    if (path.startsWith("/templates/")) {
      expect(html).toContain("Ảnh minh họa thiệp cưới");
      expect(html, path).toContain('href="/thiep-cuoi-online"');
      expect(html).toContain("BreadcrumbList");
    }
  }
});

test("sitemap and robots expose marketing content without including personalized invitations", async ({ request }) => {
  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.status()).toBe(200);
  const xml = await sitemap.text();
  for (const path of publicPaths) expect(xml).toContain(`<loc>https://cardora.vn${path === "/" ? "/" : path}</loc>`);
  for (const excluded of ["/w/", "/editor/", "/demo/", "/admin", "/partner", "/dang-nhap"]) expect(xml).not.toContain(excluded);
  const robots = await request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  const text = await robots.text();
  expect(text).toContain("Sitemap: https://cardora.vn/sitemap.xml");
  expect(text).toContain("Allow: /");
  for (const path of seoPublicPaths) expect(text).not.toContain(`Disallow: ${path}`);
  for (const path of ["/dang-nhap", "/dang-ky", "/demo/the-eternity"]) {
    const response = await request.get(path);
    expect(await response.text()).toContain('name="robots" content="noindex, nofollow"');
  }
  expect((await request.get("/thiep-sinh-nhat-online")).status()).toBe(404);
  expect((await request.get("/thiep-moi-hop-lop")).status()).toBe(404);
});

for (const width of [390, 1440]) {
  test(`editorial SEO layout and crawlable links at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const path of ["/thiep-cuoi-online", "/cam-nang", "/cam-nang/quan-ly-khach-moi-rsvp"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.locator('main:visible a[href="/templates"]').first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: info.outputPath(`${path.replaceAll("/", "-")}.png`), fullPage: true, animations: "disabled" });
    }
  });
}
