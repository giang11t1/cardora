import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";
import { getTemplate } from "../src/lib/catalog";
import { weddingForTemplate } from "../src/lib/wedding";
import { createInitialDraft } from "../src/lib/draft";
import { defaultPresentation } from "../src/lib/wedding-document";
import { themeVariants } from "../src/lib/template-themes";

test.describe("published cover themes", () => {
  test.skip(process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:3197", "Requires the local mock Supabase build.");
  let server: Server;
  const template = getTemplate("hy-su")!;
  const cases = [
    { slug: "original", template, accent: template.theme.accent, primary: template.theme.accent, variant: "original", custom: false, image: true, hero: ".traditional-hero" },
    ...["#68753b", "#142e57", "#f7b8cc", "#a890cb"].map((accent, index) => ({ slug: `custom-${index}`, template, accent, primary: accent, variant: "original", custom: true, image: true, hero: ".traditional-hero" })),
    { slug: "champagne", template, accent: template.theme.accent, primary: "#725220", variant: "champagne", custom: false, image: true, hero: ".traditional-hero" },
    ...["original", "pearl", "mocha", "midnight", "emerald", "custom"].map((variant) => {
      const current = getTemplate("the-eternity")!;
      const selected = themeVariants(current).find((item) => item.id === variant);
      return { slug: `eternity-${variant}`, template: current, accent: variant === "custom" ? "#142e57" : current.theme.accent, primary: selected?.tokens.primary ?? "#142e57", variant: selected?.id ?? "original", custom: variant === "custom", image: false, hero: ".eternity-hero" };
    }),
    ...(["hy-su", "the-eternity", "dear-love", "love-letter", "our-film", "just-married"] as const).map((slug) => {
      const current = getTemplate(slug)!;
      const variant = themeVariants(current)[1];
      return { slug: `design-${slug}`, template: current, accent: current.theme.accent, primary: variant.tokens.primary, variant: variant.id, custom: false, image: false, hero: `.${{ "hy-su": "traditional", "the-eternity": "eternity", "dear-love": "dear", "love-letter": "letter", "our-film": "film", "just-married": "journey" }[slug]}-hero` };
    }),
  ];
  test.beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader("Content-Type", "application/json");
      if (!request.url?.startsWith("/rest/v1/rpc/get_published_invitation")) { response.writeHead(404).end("{}"); return; }
      let body = "";
      request.on("data", (chunk) => { body += chunk; });
      request.on("end", () => {
        const sample = cases.find((item) => item.slug === JSON.parse(body).candidate);
        const wedding = sample ? weddingForTemplate(sample.template) : null;
        response.end(JSON.stringify(sample && wedding ? { template_id: sample.template.slug, snapshot: {
          version: 1, title: "Cover theme regression",
          content: {
            version: 1, wedding, draft: { ...createInitialDraft(wedding), accent: sample.accent },
            artwork: null, images: sample.image ? { "hero-background": "/images/flowers.jpg" } : {},
          },
          theme_configuration: { ...defaultPresentation(sample.template.slug), themeVariant: sample.variant, heroBackground: { brightness: 0.6, blur: 8, ...(sample.template.slug === "the-eternity" ? { overlayMode: "auto" } : {}), ...(sample.slug === "eternity-custom" ? { positionX: 75, positionY: 25, zoom: 1.5, fit: "contain", overlayColor: "#123456", overlayOpacity: 0.4, overlayMode: "custom" } : {}) } },
        } } : null));
      });
    });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(3197, "127.0.0.1", resolve); });
  });
  test.afterAll(async () => {
    if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });
  for (const sample of cases) {
    test(`${sample.slug} retains the resolved palette and unfiltered image`, async ({ page }) => {
      await page.goto(`/w/${sample.slug}`);
      await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
      const root = page.locator(".invitation-theme");
      await expect(root).toHaveAttribute("data-theme-variant", sample.variant);
      if (sample.custom) await expect(root).toHaveAttribute("data-custom-palette", "true");
      else await expect(root).not.toHaveAttribute("data-custom-palette");
      await expect.poll(() => root.evaluate((el) => el.style.getPropertyValue("--invitation-primary"))).toBe(sample.primary);
      await expect(page.locator(sample.hero)).toBeVisible();
      if (sample.template.slug === "the-eternity") {
        const gradients = await page.locator(".eternity-overlay").evaluate((el) => {
          const probe = document.createElement("div");
          probe.style.backgroundImage = "linear-gradient(180deg, #17120f33, #17120f77 55%, #17120f99)";
          document.body.append(probe);
          const result = { actual: getComputedStyle(el).backgroundImage, expected: getComputedStyle(probe).backgroundImage };
          probe.remove();
          return result;
        });
        expect(gradients.actual).toBe(gradients.expected);
      }
      if (sample.slug === "eternity-custom") {
        await expect(page.locator(".hero-background img")).toHaveCSS("object-position", "75% 25%");
        await expect(page.locator(".hero-background img")).toHaveCSS("object-fit", "contain");
        await expect(page.locator(".hero-background-overlay")).toHaveCSS("background-color", "rgb(18, 52, 86)");
        await expect(page.locator(".hero-background-overlay")).toHaveCSS("opacity", "0.4");
      }
      if (sample.image) {
        await expect.poll(() => page.locator(".hero-background img").evaluate((el: HTMLImageElement) => {
          const url = new URL(el.src);
          return url.searchParams.get("url") ?? url.pathname;
        })).toBe("/images/flowers.jpg");
        await expect(page.locator(".hero-background .photo")).toHaveCSS("filter", "none");
        await expect(page.locator(".hero-background-overlay")).toHaveCSS("background-color", "rgb(255, 255, 255)");
        await expect(page.locator(".hero-background-overlay")).toHaveCSS("opacity", "0.15");
      } else {
        await expect(page.locator(".hero-background img")).toHaveCount(sample.template.slug === "the-eternity" ? 1 : 0);
        await expect(page.locator(`${sample.hero} [data-invitation-image-id="hero"] img`)).toBeVisible();
      }
    });
  }
});
