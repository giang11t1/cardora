import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { guideArticles, seoLandings, seoPublicPaths } from "../src/lib/seo-content.ts";

test("SEO pages have distinct intents and substantial original content", () => {
  assert.equal(seoLandings.length, 4);
  assert.equal(guideArticles.length, 6);
  const pages = [...seoLandings, ...guideArticles];
  for (const key of ["slug", "title", "description"]) {
    assert.equal(new Set(pages.map((page) => page[key])).size, pages.length, key);
  }
  for (const page of pages) {
    const content = [page.intro, ...page.sections.flatMap((section) => section.paragraphs)].join(" ");
    assert.ok(content.split(/\s+/).length >= 240, `${page.slug} needs meaningful standalone content`);
    assert.ok(page.sections.length >= 3);
    assert.ok(page.templates.length >= 2);
  }
  assert.equal(seoPublicPaths.length, 11);
  assert.ok(!seoPublicPaths.includes("/thiep-sinh-nhat-online"));
  assert.ok(!seoPublicPaths.includes("/thiep-moi-hop-lop"));
});

test("all guide and landing recommendations resolve to existing content and templates", () => {
  const catalog = readFileSync("src/lib/catalog.ts", "utf8");
  for (const page of [...seoLandings, ...guideArticles]) {
    for (const slug of page.templates) assert.ok(catalog.includes(`slug: "${slug}"`), slug);
  }
  for (const landing of seoLandings) {
    for (const slug of landing.articles) assert.ok(guideArticles.some((article) => article.slug === slug));
  }
  for (const article of guideArticles) assert.ok(seoLandings.some((page) => page.slug === article.landing));
});

test("indexing is allowlisted and published invitation metadata retains social sharing", () => {
  assert.match(readFileSync("src/app/layout.tsx", "utf8"), /robots: \{ index: false, follow: false \}/);
  const published = readFileSync("src/app/w/[slug]/page.tsx", "utf8");
  assert.match(published, /robots: \{ index: false, follow: false \}/);
  assert.match(published, /social-image\?v=/);
  const sitemap = readFileSync("src/app/sitemap.ts", "utf8");
  assert.match(sitemap, /seoPublicPaths/);
  assert.ok(!sitemap.includes("/w/"));
  assert.match(readFileSync("src/lib/seo.ts", "utf8"), /VERCEL_ENV === "preview"/);
});
