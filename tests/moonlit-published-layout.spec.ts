import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";
import { getTemplate } from "../src/lib/catalog";
import { weddingForTemplate } from "../src/lib/wedding";
import { createInitialDraft } from "../src/lib/draft";
import { defaultPresentation } from "../src/lib/wedding-document";

test.describe("Moonlit published layout with local snapshot fixtures", () => {
  test.skip(process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:3197", "Requires a local mock Supabase build.");
  let server: Server;
  test.beforeAll(async () => {
    const template = getTemplate("moonlit-garden")!;
    server = createServer((request, response) => {
      response.setHeader("Content-Type", "application/json");
      if (!request.url?.startsWith("/rest/v1/rpc/get_published_invitation")) {
        response.writeHead(404).end("{}");
        return;
      }
      let body = "";
      request.on("data", (chunk) => { body += chunk; });
      request.on("end", () => {
        const candidate: unknown = JSON.parse(body).candidate;
        if (typeof candidate !== "string" || !candidate.startsWith("moonlit-layout-")) {
          response.end("null");
          return;
        }
        const saved = candidate.endsWith("saved");
        const wedding = weddingForTemplate(template);
        if (saved) wedding.couple.heroImage = "/images/moonlit-couple.jpg";
        const presentation = defaultPresentation(template.slug);
        response.end(JSON.stringify({
          template_id: template.slug, plan: "premium", legacy: true,
          snapshot: {
            version: 1, title: "Moonlit layout regression",
            content: { version: 1, wedding, draft: createInitialDraft(wedding), artwork: null, images: saved ? { "story-0": "/images/couple.jpg" } : {} },
            theme_configuration: { ...presentation, music: { ...presentation.music, enabled: false } },
          },
        }));
      });
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(3197, "127.0.0.1", resolve);
    });
  });
  test.afterAll(async () => {
    if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });
  for (const width of [390, 1440]) {
    for (const saved of [true, false]) {
      test(`${width}px published ${saved ? "saved" : "new"} Moonlit snapshot remains fully rendered`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`/w/moonlit-layout-${saved ? "saved" : "new"}`);
        await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
        const finale = page.locator(".moonlit-finale");
        await finale.scrollIntoViewIfNeeded();
        await expect(finale.locator("h2")).toBeVisible();
        await expect.poll(() => finale.locator("img").evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true);
        expect(await finale.evaluate((node) => node.getBoundingClientRect().height)).toBeLessThanOrEqual(720);
        await expect(finale.locator("img")).toHaveAttribute("src", saved ? /moonlit-couple/ : /moonlit-editorial/);
        for (const section of await page.locator(".moonlit-editorial section").all()) {
          await section.evaluate((node) => node.scrollIntoView({ block: "start", behavior: "instant" }));
          await expect.poll(() => section.evaluate((node) => Number(getComputedStyle(node.parentElement!).opacity))).toBeGreaterThan(.95);
          for (const image of await section.locator("img").all()) {
            await image.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
            await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true);
          }
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        }
      });
    }
  }
});
