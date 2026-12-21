import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";
import { getTemplate } from "../src/lib/catalog";
import { weddingForTemplate } from "../src/lib/wedding";
import { weddingDataSchema } from "../src/lib/wedding-drafts";
import { createInitialDraft } from "../src/lib/draft";
import { defaultPresentation } from "../src/lib/wedding-document";

test.describe("publication RSVP presentation", () => {
  test.skip(process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:3197", "Requires the isolated Supabase mock build.");
  let server: Server;
  const template = getTemplate("hy-su")!;
  const wedding = weddingDataSchema.parse(weddingForTemplate(template));
  const publicationId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  test.beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader("Content-Type", "application/json");
      if (request.url?.startsWith("/rest/v1/music_library_tracks")) { response.end("[]"); return; }
      if (!request.url?.startsWith("/rest/v1/rpc/get_published_invitation")) { response.writeHead(404).end("{}"); return; }
      let body = "";
      request.on("data", (chunk) => { body += chunk; });
      request.on("end", () => {
        const slug = JSON.parse(body).candidate as string;
        const enabled = slug === "rsvp-enabled";
        const presentation = {
          ...defaultPresentation(template.slug),
          ...(slug === "rsvp-disabled" ? { rsvpCeremonySelectionEnabled: false } : {}),
          ...(enabled ? { rsvpCeremonySelectionEnabled: true, weddingEvents: wedding.events.map((event, index) => ({ ...event, visible: index !== 2 })) } : {}),
        };
        response.end(JSON.stringify({
          status: "published", template_id: template.slug, publication_id: publicationId,
          legacy: slug === "rsvp-legacy", plan: "luxury", bilingual: true,
          snapshot: { version: 1, title: "RSVP", content: { version: 1, wedding, draft: createInitialDraft(wedding), artwork: null, images: {} }, theme_configuration: presentation },
        }));
      });
    });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(3197, "127.0.0.1", resolve); });
  });
  test.afterAll(async () => { if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); });

  for (const width of [390, 1440]) {
    test(`demo and missing-config publication use the same controls at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/demo/hy-su");
      await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
      const demo = page.locator("#rsvp");
      await expect(demo.getByLabel("Phản hồi")).toBeVisible();
      const styles = await demo.locator("form").evaluate((form) => [...form.querySelectorAll("input, select, button")].map((element) => {
        const style = getComputedStyle(element);
        return [element.tagName, style.height, style.fontSize, style.borderRadius];
      }));
      await page.goto("/w/rsvp-missing");
      await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
      const published = page.locator("#rsvp");
      await expect(published.getByRole("checkbox")).toHaveCount(0);
      await expect(published.locator(".demo-disclaimer")).toHaveCount(0);
      expect(await published.locator("form").evaluate((form) => [...form.querySelectorAll("input, select, button")].map((element) => {
        const style = getComputedStyle(element);
        return [element.tagName, style.height, style.fontSize, style.borderRadius];
      }))).toEqual(styles);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.reload();
      await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
      await expect(page.locator("#rsvp").getByRole("checkbox")).toHaveCount(0);
    });
  }

  test("enabled choices, English layout and submission use publication identity", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    let payload: Record<string, unknown> | undefined;
    await page.route("**/api/rsvp", async (route) => {
      payload = route.request().postDataJSON();
      await route.fulfill({ json: { ok: true } });
    });
    await page.goto("/w/rsvp-enabled");
    await page.getByRole("group", { name: "Invitation language" }).getByRole("button", { name: "English" }).click();
    await page.getByRole("button", { name: "Open invitation", exact: true }).click();
    const form = page.locator("#rsvp");
    await expect(form.getByText("Choose the ceremonies you will attend")).toBeVisible();
    await expect(form.getByRole("checkbox")).toHaveCount(2);
    const rows = await form.locator(".wedding-rsvp-events label").evaluateAll((labels) => labels.map((label) => {
      const input = label.querySelector("input")!.getBoundingClientRect();
      const text = label.querySelector("span")!.getBoundingClientRect();
      return Math.abs(input.top + input.height / 2 - text.top - text.height / 2);
    }));
    expect(rows.every((offset) => offset < 2)).toBe(true);
    await form.getByLabel("Full name").fill("Guest");
    await form.getByRole("button", { name: "Send RSVP" }).click();
    await expect(form.getByRole("status")).toContainText("Choose at least one ceremony.");
    await form.getByRole("checkbox").nth(0).check();
    await form.getByRole("checkbox").nth(1).check();
    await form.getByRole("button", { name: "Send RSVP" }).click();
    await expect(form.getByRole("status")).toContainText("Thank you");
    expect(payload).toMatchObject({ slug: "rsvp-enabled", publicationId, eventResponses: [{ eventId: "bride", attendeeCount: 1 }, { eventId: "groom", attendeeCount: 1 }] });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test("declining attendance omits ceremony choices and event IDs", async ({ page }) => {
    let payload: Record<string, unknown> | undefined;
    await page.route("**/api/rsvp", async (route) => { payload = route.request().postDataJSON(); await route.fulfill({ json: { ok: true } }); });
    await page.goto("/w/rsvp-enabled");
    await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
    const form = page.locator("#rsvp");
    await form.getByLabel("Họ và tên").fill("Khách");
    await form.getByLabel("Phản hồi").selectOption("no");
    await expect(form.getByRole("checkbox")).toHaveCount(0);
    await form.getByRole("button", { name: "Gửi lời hồi đáp" }).click();
    await expect(form.getByRole("status")).toContainText("Cảm ơn");
    expect(payload).toMatchObject({ attending: false, attendeeCount: 0, eventResponses: [] });
  });

  for (const slug of ["rsvp-disabled", "rsvp-legacy"]) {
    test(`${slug} accepts a response without ceremony IDs`, async ({ page }) => {
      let payload: Record<string, unknown> | undefined;
      await page.route("**/api/rsvp", async (route) => { payload = route.request().postDataJSON(); await route.fulfill({ json: { ok: true } }); });
      await page.goto(`/w/${slug}`);
      await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
      const form = page.locator("#rsvp");
      await expect(form.getByRole("checkbox")).toHaveCount(0);
      await form.getByLabel("Họ và tên").fill("Khách");
      await form.getByRole("button", { name: "Gửi lời hồi đáp" }).click();
      await expect(form.getByRole("status")).toContainText("Cảm ơn");
      expect(payload?.eventResponses).toBeUndefined();
      if (slug === "rsvp-disabled") expect(payload?.publicationId).toBe(publicationId);
      else expect(payload?.publicationId).toBeUndefined();
    });
  }
});
