import { createServer, type Server } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { templates } from "../src/lib/catalog";
import { weddingForTemplate } from "../src/lib/wedding";
import { createInitialDraft } from "../src/lib/draft";
import { defaultPresentation } from "../src/lib/wedding-document";
import { invitationDictionary } from "../src/lib/i18n/invitation-dictionary";
import { mockManagedMusic } from "./wedding-music-fixture";
import { templateDefaultMusic } from "../src/config/music-library";
import { createArtwork } from "../src/lib/atelier";

test.describe("published invitation viewing languages", () => {
  test.skip(process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:3197", "Requires the isolated local Supabase mock build.");
  let server: Server;
  let coverAllowed = true;
  let revision = 0;
  let coverExpired = false;
  let downloads = 0;
  let coverFailure: "authorization" | "download" | "corrupt" | null = null;
  const authorizations: { target_publication: string; object_name: string }[] = [];
  const firstPath = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/cccccccc-cccc-4ccc-8ccc-cccccccccccc/dddddddd-dddd-4ddd-8ddd-dddddddddddd.webp";
  const secondPath = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/cccccccc-cccc-4ccc-8ccc-cccccccccccc/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.webp";
  test.beforeAll(async () => {
    const coverImage = await sharp(await readFile("public/brand/cardora-icon-v3-192.png")).webp().toBuffer();
    const secondImage = await sharp({ create: { width: 1200, height: 630, channels: 3, background: "#147a55" } }).webp().toBuffer();
    server = createServer((request, response) => {
      response.setHeader("Content-Type", "application/json");
      if (request.url?.startsWith("/rest/v1/music_library_tracks")) { response.end("[]"); return; }
      if (request.url?.startsWith("/rest/v1/rpc/is_publication_public_asset")) {
        let body = "";
        request.on("data", (chunk) => { body += chunk; });
        request.on("end", () => {
          authorizations.push(JSON.parse(body));
          if (coverFailure === "authorization") { response.writeHead(500).end('{"message":"unavailable"}'); return; }
          response.end(JSON.stringify(coverAllowed));
        });
        return;
      }
      if (request.url?.startsWith("/storage/v1/object/")) {
        downloads++;
        if (request.url.includes("dddddddd-dddd") && coverFailure === "download") { response.writeHead(500).end('{"message":"unavailable"}'); return; }
        response.setHeader("Content-Type", "image/webp");
        response.end(request.url.includes("dddddddd-dddd") && coverFailure === "corrupt" ? Buffer.from("invalid image") : request.url.includes("eeeeeeee-eeee") ? secondImage : coverImage);
        return;
      }
      if (!request.url?.startsWith("/rest/v1/rpc/get_published_invitation")) { response.writeHead(404).end("{}"); return; }
      let body = "";
      request.on("data", (chunk) => { body += chunk; });
      request.on("end", () => {
        const candidate = JSON.parse(body).candidate;
        if (candidate === "expired-language" || (candidate === "cover-language" && coverExpired)) { response.end(JSON.stringify({ status: "expired" })); return; }
        const lowerPlan = candidate === "basic-language" || candidate === "premium-language";
        const albumCase = candidate === "album-language";
        const longCase = candidate === "long-language";
        const unbrokenCase = candidate === "unbroken-language";
        const missingCase = candidate === "missing-cover-language";
        const revisionCase = candidate === "revision-language";
        const socialSlug = candidate.startsWith("social-") ? candidate.slice("social-".length) : null;
        const fallbackCase = candidate === "fallback-language";
        const nestedCase = candidate === "nested-cover-language";
        const hasCover = ["cover-language", "second-cover-language", "background-language", "signed-language"].includes(candidate) || !!socialSlug || albumCase || longCase || unbrokenCase || missingCase || revisionCase || fallbackCase || nestedCase;
        const primary = candidate === "primary-language";
        const fontCase = candidate === "font-language";
        const vowCase = candidate === "vow-typography";
        const typographySlug = candidate.startsWith("typography-") ? candidate.slice("typography-".length) : null;
        const template = socialSlug ? templates.find((item) => item.slug === socialSlug) : lowerPlan || hasCover || primary || fontCase ? templates[0] : templates.find((item) => item.slug === (vowCase ? "the-vow" : typographySlug ?? candidate));
        if (!template) { response.end("null"); return; }
        const wedding = weddingForTemplate(template);
        const draft = { ...createInitialDraft(wedding), brideName: unbrokenCase ? "W".repeat(60) : longCase ? "Nguyễn Thị Thu Trang Hương Minh Phương Thanh Hà" : revisionCase && revision ? "Trần Thu Trang" : hasCover ? "Nguyễn Thanh Hà" : "English is my custom name", ...(unbrokenCase ? { groomName: "M".repeat(60) } : longCase ? { groomName: "Trần Quang Huy Minh Đức Tuấn Anh Hoàng Phúc" } : {}), headline: "Thông tin" };
        const artwork = fontCase ? createArtwork() : null;
        if (artwork) artwork.layers[0].fontFamily = "montserrat";
        const presentation = defaultPresentation(template.slug);
        if (revisionCase && revision >= 2) presentation.weddingDate = "2028-04-21T17:00:00+07:00";
        if (revisionCase && revision >= 3) presentation.themeVariant = "champagne";
        if (albumCase || fallbackCase || nestedCase) presentation.galleryImages = [{ id: "custom", src: `storage://${secondPath}`, alt: "Ảnh album", caption: "", focalX: 50, focalY: 50, crop: "cover", aspectRatio: 0.75 }];
        if (fontCase) presentation.textElements = { "story.heading": { styles: { fontFamily: "great-vibes" } } };
        if (vowCase) presentation.textElements = { "story.heading": { content: "Chuyện riêng của chúng mình", styles: { fontFamily: "montserrat", fontSize: 33 } } };
        if (typographySlug) presentation.textElements = { "story.heading": { content: "Chuyện riêng của chúng mình", styles: { fontFamily: "montserrat", fontSize: 33 } } };
        response.end(JSON.stringify({
          template_id: template.slug, publication_expires_at: "2099-01-01T00:00:00Z", bilingual: !lowerPlan,
          plan: candidate === "basic-language" ? "basic" : candidate === "premium-language" ? "premium" : "luxury",
          ...(hasCover ? { legacy: false, publication_id: candidate === "second-cover-language" ? "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" : "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" } : {}),
          snapshot: { version: 1, title: `Locale test${revision ? ` ${revision}` : ""}`, content: { version: 1, wedding, draft, artwork,
            images: candidate === "background-language"
              ? { cover: `storage://${firstPath}`, "hero-background": `storage://${secondPath}` }
              : albumCase ? {} : nestedCase ? { cover: "/images/moonlit-editorial/couple.webp" } : missingCase ? { hero: "/images/does-not-exist.jpg" } : hasCover ? { cover: candidate === "signed-language"
                ? `http://127.0.0.1:3197/storage/v1/object/sign/invitation-assets/${firstPath}?token=expired`
                : `storage://${candidate === "second-cover-language" || socialSlug || unbrokenCase || (revision && !revisionCase) ? secondPath : firstPath}` } : {} }, theme_configuration: presentation },
        }));
      });
    });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(3197, "127.0.0.1", resolve); });
  });
  test.afterAll(async () => {
    if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });
  test("published invitations load only their template and selected custom fonts", async ({ page }) => {
    const fonts: string[] = [];
    page.on("request", (request) => { if (request.url().includes("/fonts/")) fonts.push(request.url()); });
    await page.goto("/w/font-language");
    const open = page.getByRole("button", { name: "Mở thiệp cưới" });
    await open.click();
    const story = page.locator('[data-text-id="story.heading"]:visible');
    await expect(story).toHaveCSS("font-family", /Cardora Great Vibes/);
    await expect(page.locator('[data-text-id="artwork:invitation"]:visible')).toHaveCSS("font-family", /Cardora Montserrat/);
    await page.evaluate(() => document.fonts.ready);
    expect(fonts.some((url) => url.includes("/great-vibes/"))).toBe(true);
    expect(fonts.some((url) => url.includes("/montserrat/"))).toBe(true);
    expect(fonts.some((url) => url.includes("/eb-garamond/"))).toBe(true);
    expect(fonts.every((url) => url.includes("/great-vibes/") || url.includes("/montserrat/") || url.includes("/eb-garamond/"))).toBe(true);
    await page.getByRole("group", { name: "Invitation language" }).getByRole("button", { name: "English", exact: true }).click();
    await expect(story).toHaveCSS("font-family", /Cardora Great Vibes/);
  });
  test("published The Vow keeps default and personalized typography in both languages", async ({ page }) => {
    await page.goto("/w/vow-typography");
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    const heading = page.locator('[data-text-id="couple.heading"]');
    const story = page.locator('[data-text-id="story.heading"]');
    await expect(heading).toHaveCSS("font-family", /Cardora Dancing Script/);
    await expect(story).toHaveCSS("font-family", /Cardora Montserrat/);
    await expect(story).toHaveCSS("font-size", "33px");
    await expect(story).toHaveText("Chuyện riêng của chúng mình");
    await page.getByRole("group", { name: "Invitation language" }).getByRole("button", { name: "English", exact: true }).click();
    await expect(heading).toHaveCSS("font-family", /Cardora Dancing Script/);
    await expect(story).toHaveText("Chuyện riêng của chúng mình");
  });
  test("published templates preserve refined defaults and customer typography", async ({ page }) => {
    const headings: Record<string, string> = { "hy-su": "EB Garamond", "the-eternity": "Noto Serif Display", "dear-love": "Lora", "love-letter": "Allura", "our-film": "Noto Serif Display", "just-married": "Raleway", "secret-garden": "Dancing Script", "amour": "Cormorant Garamond", "moonlit-garden": "Cormorant Garamond" };
    for (const [slug, font] of Object.entries(headings)) {
      await page.goto(`/w/typography-${slug}`);
      await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
      const heading = page.locator('[data-text-id="couple.heading"]');
      const story = page.locator('[data-text-id="story.heading"]');
      await expect(heading).toHaveCSS("font-family", new RegExp(font));
      await expect(story).toHaveText("Chuyện riêng của chúng mình");
      await expect(story).toHaveCSS("font-family", /Cardora Montserrat/);
      await expect(story).toHaveCSS("font-size", "33px");
      await page.getByRole("group", { name: "Invitation language" }).getByRole("button", { name: "English", exact: true }).click();
      await expect(heading).toHaveCSS("font-family", new RegExp(font));
      await expect(story).toHaveText("Chuyện riêng của chúng mình");
    }
  });
  test("published social metadata uses the public invitation and never exposes expired names", async ({ request, page }) => {
    const crawlerHeaders = ["facebookexternalhit/1.1", "Facebot", "ZaloBot/1.0", "Twitterbot/1.0"];
    let imagePath = "";
    for (const agent of crawlerHeaders) {
      const active = await request.get("/w/cover-language", { headers: { "user-agent": agent } });
      const head = (await active.text()).split("</head>")[0];
      expect(head).toContain('property="og:title" content="Nguyễn Thanh Hà');
      expect(head).toContain("You are warmly invited to celebrate with us.");
      expect(head).toContain("Nguyễn Thanh Hà");
      expect(head).toContain("18/12/2027");
      expect(head).toContain('name="twitter:card" content="summary_large_image"');
      expect(head).toMatch(/property="og:url" content="https?:\/\/[^"]+\/w\/cover-language"/);
      const image = /property="og:image" content="([^"]+)"/.exec(head)?.[1];
      expect(image).toBeTruthy();
      expect(head).toContain(`name="twitter:image" content="${image}"`);
      expect(head).toContain('property="og:image:width" content="1200"');
      expect(head).toContain('property="og:image:height" content="630"');
      expect(head).toContain('property="og:image:type" content="image/jpeg"');
      expect(head).toContain(`property="og:image:secure_url" content="${image}"`);
      expect(head).toContain('property="og:image:alt"');
      expect(head.match(/property="og:image"/g)).toHaveLength(1);
      const url = new URL(image!);
      imagePath = `${url.pathname}${url.search}`;
      expect(imagePath).toMatch(/^\/w\/cover-language\/social-image\?v=[0-9a-f]{24}$/);
    }
    const image = await request.get(imagePath);
    expect(image.status()).toBe(200);
    expect(image.headers()["content-type"]).toContain("image/jpeg");
    expect(image.headers()["cache-control"]).toContain("no-store");
    const bytes = await image.body();
    await test.info().attach("social-preview", { body: bytes, contentType: "image/jpeg" });
    expect(await sharp(bytes).metadata()).toMatchObject({ format: "jpeg", width: 1200, height: 630 });
    expect(bytes.length).toBeLessThan(500_000);
    const coverStats = await sharp(bytes).extract({ left: 0, top: 0, width: 580, height: 630 }).stats();
    expect(coverStats.channels.some((channel) => channel.stdev > 8)).toBe(true);
    coverAllowed = false;
    const downloadsBeforeDenial = downloads;
    const denied = await request.get(imagePath);
    expect(denied.status()).toBe(200);
    expect(downloads).toBe(downloadsBeforeDenial);
    expect((await denied.body()).equals(bytes)).toBe(false);
    coverAllowed = true;
    const other = await request.get("/w/second-cover-language", { headers: { "user-agent": "Facebot" } });
    const otherImage = /property="og:image" content="([^"]+)"/.exec(await other.text())?.[1];
    expect(otherImage).toBeTruthy();
    const otherUrl = new URL(otherImage!);
    const otherBytes = await (await request.get(`${otherUrl.pathname}${otherUrl.search}`)).body();
    expect(otherBytes.equals(bytes)).toBe(false);
    expect(authorizations).toContainEqual({ target_publication: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", object_name: secondPath });
    for (const [slug, expected] of [["background-language", otherBytes], ["signed-language", bytes]] as const) {
      const response = await request.get(`/w/${slug}`, { headers: { "user-agent": "facebookexternalhit/1.1" } });
      const imageUrl = /property="og:image" content="([^"]+)"/.exec(await response.text())?.[1];
      expect(imageUrl).toBeTruthy();
      const url = new URL(imageUrl!);
      expect((await (await request.get(`${url.pathname}${url.search}`)).body()).equals(expected)).toBe(true);
    }
    const primary = await request.get("/w/primary-language", { headers: { "user-agent": "Facebot" } });
    const primaryImage = /property="og:image" content="([^"]+)"/.exec(await primary.text())?.[1];
    expect(primaryImage).toBeTruthy();
    const primaryUrl = new URL(primaryImage!);
    const primaryBytes = await (await request.get(`${primaryUrl.pathname}${primaryUrl.search}`)).body();
    expect(await sharp(primaryBytes).metadata()).toMatchObject({ format: "jpeg", width: 1200, height: 630 });
    revision = 1;
    const updated = await request.get("/w/cover-language", { headers: { "user-agent": "ZaloBot/1.0" } });
    const updatedImage = /property="og:image" content="([^"]+)"/.exec(await updated.text())?.[1];
    expect(updatedImage).toBeTruthy();
    expect(new URL(updatedImage!).search).not.toBe(new URL(imagePath, "http://localhost").search);
    const updatedUrl = new URL(updatedImage!);
    expect((await (await request.get(`${updatedUrl.pathname}${updatedUrl.search}`)).body()).equals(otherBytes)).toBe(true);
    expect((await request.get(imagePath)).status()).toBe(404);
    revision = 0;
    coverExpired = true;
    expect((await request.get(imagePath)).status()).toBe(404);
    coverExpired = false;
    const legacy = await request.get(`/w/${templates[0].slug}`, { headers: { "user-agent": "facebookexternalhit/1.1" } });
    const legacyUrl = /property="og:image" content="([^"]+)"/.exec(await legacy.text())?.[1];
    expect(legacyUrl).toBeTruthy();
    const legacyPath = new URL(legacyUrl!);
    expect((await request.get(`${legacyPath.pathname}${legacyPath.search}`)).status()).toBe(200);
    await page.goto("/w/cover-language");
    await expect(page.locator(".invitation-theme")).toBeAttached();
    const expired = await request.get("/w/expired-language", { headers: { "user-agent": "facebookexternalhit/1.1" } });
    expect(await expired.text()).not.toContain("English is my custom name");
    expect((await request.get("/w/expired-language/social-image?v=123")).status()).toBe(404);
    const missing = await request.get("/w/unavailable-language", { headers: { "user-agent": "facebookexternalhit/1.1" } });
    expect(await missing.text()).not.toContain("English is my custom name");
  });
  for (const template of templates) {
    test(`social preview uses the published photograph for ${template.name}`, async ({ request }, testInfo) => {
      const response = await request.get(`/w/social-${template.slug}`, { headers: { "user-agent": "TelegramBot (like TwitterBot)" } });
      const head = (await response.text()).split("</head>")[0];
      expect(head).toContain("Nguyễn Thanh Hà");
      expect(head).toContain("18/12/2027");
      for (const field of ["og:title", "og:description", "og:image", "og:image:secure_url", "og:image:width", "og:image:height", "og:image:type", "og:image:alt", "og:url", "og:type", "og:site_name"]) expect(head).toContain(`property="${field}"`);
      for (const field of ["twitter:card", "twitter:title", "twitter:description", "twitter:image"]) expect(head).toContain(`name="${field}"`);
      const image = /property="og:image" content="([^"]+)"/.exec(head)?.[1];
      expect(image).toMatch(/^https:\/\//);
      const url = new URL(image!);
      const imageResponse = await request.get(`${url.pathname}${url.search}`);
      expect(imageResponse.status()).toBe(200);
      expect(imageResponse.headers()["content-type"]).toContain("image/jpeg");
      const bytes = await imageResponse.body();
      expect(await sharp(bytes).metadata()).toMatchObject({ format: "jpeg", width: 1200, height: 630 });
      const pixel = await sharp(bytes).extract({ left: 250, top: 300, width: 1, height: 1 }).raw().toBuffer();
      expect(pixel[1]).toBeGreaterThan(pixel[0]);
      await writeFile(testInfo.outputPath("social-preview.jpg"), bytes);
      await testInfo.attach("social-preview", { body: bytes, contentType: "image/jpeg" });
      const standard = await request.get(`/w/${template.slug}`, { headers: { "user-agent": "facebookexternalhit/1.1" } });
      const standardImage = /property="og:image" content="([^"]+)"/.exec((await standard.text()).split("</head>")[0])?.[1];
      expect(standardImage).toBeTruthy();
      const standardUrl = new URL(standardImage!);
      expect((await request.get(`${standardUrl.pathname}${standardUrl.search}`)).status()).toBe(200);
    });
  }
  test("album photos outrank template defaults and missing covers fall back", async ({ request }, testInfo) => {
    for (const slug of ["album-language", "missing-cover-language", "long-language", "unbroken-language"]) {
      const response = await request.get(`/w/${slug}`, { headers: { "user-agent": "facebookexternalhit/1.1" } });
      const head = (await response.text()).split("</head>")[0];
      const image = /property="og:image" content="([^"]+)"/.exec(head)?.[1];
      expect(image).toBeTruthy();
      const url = new URL(image!);
      const result = await request.get(`${url.pathname}${url.search}`);
      expect(result.status()).toBe(200);
      const bytes = await result.body();
      expect(await sharp(bytes).metadata()).toMatchObject({ format: "jpeg", width: 1200, height: 630 });
      if (slug === "album-language") {
        const pixel = await sharp(bytes).extract({ left: 250, top: 300, width: 1, height: 1 }).raw().toBuffer();
        expect(pixel[1]).toBeGreaterThan(pixel[0]);
      }
      if (slug === "unbroken-language") {
        const pixels = await sharp(bytes).extract({ left: 10, top: 160, width: 580, height: 310 }).removeAlpha().raw().toBuffer();
        let redPixels = 0;
        for (let index = 0; index < pixels.length; index += 3) if (pixels[index] > pixels[index + 1] + 5) redPixels++;
        expect(redPixels).toBe(0);
      }
      await writeFile(testInfo.outputPath(`${slug}.jpg`), bytes);
    }
  });
  test("nested covers outrank album photos and failed covers use safe fallbacks", async ({ request }) => {
    const fetchPreview = async (slug: string) => {
      const page = await request.get(`/w/${slug}`, { headers: { "user-agent": "facebookexternalhit/1.1" } });
      const image = /property="og:image" content="([^"]+)"/.exec(await page.text())?.[1];
      expect(image).toBeTruthy();
      const url = new URL(image!);
      const response = await request.get(`${url.pathname}${url.search}`);
      expect(response.status()).toBe(200);
      expect(response.headers()["content-type"]).toContain("image/jpeg");
      const bytes = await response.body();
      expect(await sharp(bytes).metadata()).toMatchObject({ format: "jpeg", width: 1200, height: 630 });
      return bytes;
    };
    const nested = await fetchPreview("nested-cover-language");
    const nestedPixel = await sharp(nested).extract({ left: 250, top: 300, width: 1, height: 1 }).raw().toBuffer();
    expect(nestedPixel[1] > nestedPixel[0] + 30).toBe(false);
    try {
      for (const failure of ["download", "corrupt"] as const) {
        coverFailure = failure;
        const bytes = await fetchPreview("fallback-language");
        const pixel = await sharp(bytes).extract({ left: 250, top: 300, width: 1, height: 1 }).raw().toBuffer();
        expect(pixel[1]).toBeGreaterThan(pixel[0] + 30);
      }
      coverFailure = "authorization";
      await fetchPreview("fallback-language");
    } finally { coverFailure = null; }
  });
  test("republishing names, dates, and theme changes the versioned preview", async ({ request }) => {
    const fetchPreview = async () => {
      const response = await request.get("/w/revision-language", { headers: { "user-agent": "facebookexternalhit/1.1" } });
      const head = (await response.text()).split("</head>")[0];
      const url = new URL(/property="og:image" content="([^"]+)"/.exec(head)![1]);
      return { head, path: `${url.pathname}${url.search}`, bytes: await (await request.get(`${url.pathname}${url.search}`)).body() };
    };
    const before = await fetchPreview();
    revision = 1;
    try {
      const renamed = await fetchPreview();
      expect(renamed.path).not.toBe(before.path);
      expect(renamed.head).toContain("Trần Thu Trang");
      expect(renamed.bytes.equals(before.bytes)).toBe(false);
      expect((await request.get(before.path)).status()).toBe(404);
      revision = 2;
      const redated = await fetchPreview();
      expect(redated.path).not.toBe(renamed.path);
      expect(redated.head).toContain("21/04/2028");
      expect(redated.bytes.equals(renamed.bytes)).toBe(false);
      revision = 3;
      const rethemed = await fetchPreview();
      expect(rethemed.path).not.toBe(redated.path);
      expect(rethemed.bytes.equals(redated.bytes)).toBe(false);
    } finally { revision = 0; }
  });
  for (const width of [390, 1440]) test(`published music toggle reflects playback at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const slug = templates[0].slug;
    if (slug === "the-reunion") throw new Error("This regression requires a wedding template.");
    await mockManagedMusic(page, [templateDefaultMusic[slug]]);
    await page.goto("/w/cover-language");
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    const toggle = page.locator(".wedding-music-toggle");
    await expect(toggle).toHaveAttribute("aria-busy", "false");
    if (await toggle.getAttribute("aria-pressed") !== "true") await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(toggle.locator(".wedding-music-disc")).toHaveCSS("animation-name", "hy-music-turn");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(toggle.locator(".wedding-music-disc")).toHaveCSS("animation-name", "none");
    await expect.poll(() => toggle.evaluate((button) => getComputedStyle(button, "::after").content)).toBe('""');
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => toggle.evaluate((button) => getComputedStyle(button, "::after").content)).toBe("none");
  });
  for (const template of templates) test(`${template.slug}: public locale never modifies the publication or custom content`, async ({ page }) => {
    await page.goto(`/w/${template.slug}`);
    const languages = page.getByRole("group", { name: "Invitation language", exact: true });
    await languages.getByRole("button", { name: "English", exact: true }).click();
    await page.getByRole("button", { name: invitationDictionary["Mở thiệp cưới"], exact: true }).click();
    await expect(page.locator(".invitation-theme")).toHaveAttribute("lang", "en");
    await expect(page.locator('[data-text-id="hero.bride"]').first()).toHaveText("English is my custom name");
    const customHeadline = page.locator('[data-text-id="hero.headline"]');
    if (await customHeadline.count()) await expect(customHeadline.first()).toHaveText("Thông tin");
    const before = await page.evaluate(() => JSON.stringify(localStorage));
    await languages.getByRole("button", { name: "Vietnamese", exact: true }).click();
    await expect(page.locator(".invitation-theme")).toHaveAttribute("lang", "vi");
    if (await customHeadline.count()) await expect(customHeadline.first()).toHaveText("Thông tin");
    expect(await page.evaluate(() => JSON.stringify(localStorage))).toBe(before);
    await expect(page.getByRole("group", { name: "Application language", exact: true })).toHaveCount(0);
  });
  for (const slug of ["basic-language", "premium-language"]) test(`${slug} remains Vietnamese without a language selector`, async ({ page }) => {
    await page.goto(`/w/${slug}?locale=en`);
    await expect(page.locator(".invitation-theme")).toHaveAttribute("lang", "vi");
    await expect(page.getByRole("group", { name: "Invitation language", exact: true })).toHaveCount(0);
  });
  for (const slug of ["expired-language", "unavailable-language"]) test(`${slug} has no invitation language selector`, async ({ page }) => {
    await page.goto(`/w/${slug}`);
    await expect(page.getByRole("group", { name: "Invitation language", exact: true })).toHaveCount(0);
    await expect(page.getByRole("heading")).toHaveText(slug === "expired-language" ? "Thiệp mời đã hết thời hạn hiển thị" : "Lời mời này chưa có ở đây.");
    expect(await page.evaluate(() => localStorage.getItem("cardora:application-locale"))).toBe(null);
  });
});
