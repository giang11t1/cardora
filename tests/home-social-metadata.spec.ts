import { expect, test } from "@playwright/test";
import sharp from "sharp";

const imageUrl = "https://cardora.vn/images/social/cardora-homepage-v2.jpg";

test("homepage serves complete social metadata in initial HTML for every crawler", async ({ request }) => {
  for (const userAgent of ["facebookexternalhit/1.1", "Twitterbot/1.0", "Zalo", "Mozilla/5.0"]) {
    const response = await request.get("/", { headers: { "User-Agent": userAgent } });
    expect(response.status()).toBe(200);
    const html = await response.text();
    const tags = [...html.matchAll(/<meta\b[^>]*>/g)].map(([tag]) => tag);
    for (const [property, content] of Object.entries({
      "og:image": imageUrl,
      "og:image:secure_url": imageUrl,
      "og:image:width": "1200",
      "og:image:height": "630",
      "og:image:type": "image/jpeg",
      "twitter:image": imageUrl,
      "twitter:card": "summary_large_image",
    })) {
      const matching = tags.filter((tag) => tag.includes(`="${property}"`));
      expect(matching, `${userAgent}: ${property}`).toHaveLength(1);
      expect(matching[0]).toContain(`content="${content}"`);
    }
    expect(tags.find((tag) => tag.includes('property="og:image:alt"'))).toContain("Thiệp mời online");
    expect(tags.filter((tag) => /(?:og:image|twitter:image)/.test(tag)).join("")).not.toContain("cardora-social-v2.png");
    expect(html).toContain("<title>Thiệp Mời Online Đẹp – Tự Tạo Thiệp Cưới Online | Cardora</title>");
    expect(html).toContain('rel="canonical"');
    expect(html).toContain("Tự tạo thiệp mời online đẹp với Cardora");
  }
});

test("versioned social banner is public, optimized, and crawler-accessible", async ({ request }) => {
  const response = await request.get("/images/social/cardora-homepage-v2.jpg", {
    headers: { "User-Agent": "facebookexternalhit/1.1" },
  });
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toMatch(/^image\/jpeg/);
  expect(response.headers()["set-cookie"]).toBeUndefined();
  const bytes = await response.body();
  expect(bytes.length).toBeLessThan(300000);
  const metadata = await sharp(bytes).metadata();
  expect(metadata.width).toBe(1200);
  expect(metadata.height).toBe(630);
  expect(metadata.format).toBe("jpeg");
  const robots = await request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  expect(await robots.text()).not.toContain("Disallow: /images");
});

test("template-specific images are not replaced by the homepage banner", async ({ request }) => {
  const response = await request.get("/templates/the-eternity", { headers: { "User-Agent": "facebookexternalhit/1.1" } });
  const html = await response.text();
  expect(html).toMatch(/property="og:image" content="https?:\/\/[^"]+\/images\/wedding-hero\.jpg"/);
  expect(html).not.toContain(`property="og:image" content="${imageUrl}"`);
});
