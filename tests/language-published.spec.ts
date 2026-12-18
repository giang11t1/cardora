import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { weddingForTemplate } from "../src/lib/wedding";
import { createInitialDraft } from "../src/lib/draft";
import { defaultPresentation } from "../src/lib/wedding-document";
import { invitationDictionary } from "../src/lib/i18n/invitation-dictionary";

test.describe("published invitation viewing languages", () => {
  test.skip(process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:3197", "Requires the isolated local Supabase mock build.");
  let server: Server;
  test.beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader("Content-Type", "application/json");
      if (request.url?.startsWith("/rest/v1/music_library_tracks")) { response.end("[]"); return; }
      if (!request.url?.startsWith("/rest/v1/rpc/get_published_invitation")) { response.writeHead(404).end("{}"); return; }
      let body = "";
      request.on("data", (chunk) => { body += chunk; });
      request.on("end", () => {
        const candidate = JSON.parse(body).candidate;
        if (candidate === "expired-language") { response.end(JSON.stringify({ status: "expired" })); return; }
        const lowerPlan = candidate === "basic-language" || candidate === "premium-language";
        const template = lowerPlan ? templates[0] : templates.find((item) => item.slug === candidate);
        if (!template) { response.end("null"); return; }
        const wedding = weddingForTemplate(template);
        const draft = { ...createInitialDraft(wedding), brideName: "English is my custom name", headline: "Thông tin" };
        response.end(JSON.stringify({
          template_id: template.slug, publication_expires_at: "2099-01-01T00:00:00Z", bilingual: !lowerPlan,
          snapshot: { version: 1, title: "Locale test", content: { version: 1, wedding, draft, artwork: null, images: {} }, theme_configuration: defaultPresentation(template.slug) },
        }));
      });
    });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(3197, "127.0.0.1", resolve); });
  });
  test.afterAll(async () => {
    if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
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
