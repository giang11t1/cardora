import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { templates } from "../src/lib/catalog";
import { weddingForTemplate } from "../src/lib/wedding";
import { createInitialDraft } from "../src/lib/draft";
import { defaultPresentation } from "../src/lib/wedding-document";
import { invitationDictionary } from "../src/lib/i18n/invitation-dictionary";
import { mockManagedMusic } from "./wedding-music-fixture";
import { templateDefaultMusic } from "../src/config/music-library";

test.describe("published invitation viewing languages", () => {
  test.skip(process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:3197", "Requires the isolated local Supabase mock build.");
  let server: Server;
  let coverAllowed = true;
  let revision = 0;
  let coverExpired = false;
  let downloads = 0;
  const authorizations: { target_publication: string; object_name: string }[] = [];
  const firstPath = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/cccccccc-cccc-4ccc-8ccc-cccccccccccc/dddddddd-dddd-4ddd-8ddd-dddddddddddd.webp";
  const secondPath = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/cccccccc-cccc-4ccc-8ccc-cccccccccccc/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.webp";
  test.beforeAll(async () => {
    const coverImage = await sharp(await readFile("public/brand/cardora-icon-v2-192.png")).webp().toBuffer();
    const secondImage = await sharp({ create: { width: 1200, height: 630, channels: 3, background: "#147a55" } }).webp().toBuffer();
    server = createServer((request, response) => {
      response.setHeader("Content-Type", "application/json");
      if (request.url?.startsWith("/rest/v1/music_library_tracks")) { response.end("[]"); return; }
      if (request.url?.startsWith("/rest/v1/rpc/is_publication_public_asset")) {
        let body = "";
        request.on("data", (chunk) => { body += chunk; });
        request.on("end", () => { authorizations.push(JSON.parse(body)); response.end(JSON.stringify(coverAllowed)); });
        return;
      }
      if (request.url?.startsWith("/storage/v1/object/")) { downloads++; response.setHeader("Content-Type", "image/webp"); response.end(request.url.includes("eeeeeeee-eeee") ? secondImage : coverImage); return; }
      if (!request.url?.startsWith("/rest/v1/rpc/get_published_invitation")) { response.writeHead(404).end("{}"); return; }
      let body = "";
      request.on("data", (chunk) => { body += chunk; });
      request.on("end", () => {
        const candidate = JSON.parse(body).candidate;
        if (candidate === "expired-language" || (candidate === "cover-language" && coverExpired)) { response.end(JSON.stringify({ status: "expired" })); return; }
        const lowerPlan = candidate === "basic-language" || candidate === "premium-language";
        const hasCover = ["cover-language", "second-cover-language", "background-language", "signed-language"].includes(candidate);
        const primary = candidate === "primary-language";
        const template = lowerPlan || hasCover || primary ? templates[0] : templates.find((item) => item.slug === candidate);
        if (!template) { response.end("null"); return; }
        const wedding = weddingForTemplate(template);
        const draft = { ...createInitialDraft(wedding), brideName: hasCover ? "Nguyễn Thanh Hà" : "English is my custom name", headline: "Thông tin" };
        response.end(JSON.stringify({
          template_id: template.slug, publication_expires_at: "2099-01-01T00:00:00Z", bilingual: !lowerPlan,
          ...(hasCover ? { legacy: false, publication_id: candidate === "second-cover-language" ? "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" : "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" } : {}),
          snapshot: { version: 1, title: `Locale test${revision ? ` ${revision}` : ""}`, content: { version: 1, wedding, draft, artwork: null,
            images: candidate === "background-language"
              ? { cover: `storage://${firstPath}`, "hero-background": `storage://${secondPath}` }
              : hasCover ? { cover: candidate === "signed-language"
                ? `http://127.0.0.1:3197/storage/v1/object/sign/invitation-assets/${firstPath}?token=expired`
                : `storage://${candidate === "second-cover-language" || revision ? secondPath : firstPath}` } : {} }, theme_configuration: defaultPresentation(template.slug) },
        }));
      });
    });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(3197, "127.0.0.1", resolve); });
  });
  test.afterAll(async () => {
    if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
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
    expect(denied.status()).toBe(503);
    expect(downloads).toBe(downloadsBeforeDenial);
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
    const expectedHero = await sharp(await readFile("public/images/couple.jpg")).rotate().resize(1200, 630, { fit: "cover", position: sharp.strategy.attention }).jpeg({ quality: 80, mozjpeg: true }).toBuffer();
    expect(primaryBytes.equals(expectedHero)).toBe(true);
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
  for (const width of [390, 1440]) test(`published music toggle reflects playback at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockManagedMusic(page, [templateDefaultMusic[templates[0].slug]]);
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
