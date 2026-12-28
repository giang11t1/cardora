import { createServer, type Server } from "node:http";
import { expect, test, type Locator, type Route } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { weddingForTemplate } from "../src/lib/wedding";
import { createInitialDraft } from "../src/lib/draft";
import { defaultPresentation } from "../src/lib/wedding-document";

const publicationId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const otherPublicationId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const entries = new Map<string, { id: string; name: string; message: string; createdAt: string }[]>();
const calls: { name: string; body: Record<string, unknown> }[] = [];

async function visibleForm(section: Locator) {
  await section.evaluate((node) => window.scrollTo({ top: scrollY + node.getBoundingClientRect().top, behavior: "instant" }));
  await expect(section.locator('input[name="name"]')).toBeVisible();
  await expect(section.locator('textarea[name="message"]')).toBeVisible();
  await expect(section.locator('button[type="submit"]')).toBeVisible();
}

test.describe("all-template Guestbook consistency with isolated public snapshots", () => {
  test.skip(process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:3197", "Requires isolated local Supabase mock build.");
  let server: Server;
  test.beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader("Content-Type", "application/json");
      if (request.url?.startsWith("/rest/v1/music_library_tracks")) { response.end("[]"); return; }
      const rpc = request.url?.split("/rest/v1/rpc/")[1];
      if (!rpc) { response.writeHead(404).end("{}"); return; }
      let raw = "";
      request.on("data", (chunk) => { raw += chunk; });
      request.on("end", () => {
        const body = JSON.parse(raw) as Record<string, unknown>;
        calls.push({ name: rpc, body });
        if (rpc === "get_published_invitation") {
          const [, slug, plan, scenario] = /^(.*)-(basic|premium|luxury)-([a-z]+)$/.exec(String(body.candidate))!;
          const template = templates.find((item) => item.slug === slug)!;
          const wedding = weddingForTemplate(template);
          const draft = createInitialDraft(wedding);
          const presentation = defaultPresentation(template.slug);
          const snapshot = {
            version: 1, title: "Guestbook regression",
            content: { version: 1, wedding: structuredClone(wedding), draft, artwork: null, images: {} },
            theme_configuration: { ...presentation, music: { ...presentation.music, enabled: false } },
          };
          if (scenario === "disabled") snapshot.theme_configuration.liveWishes = { ...presentation.liveWishes!, guestbookEnabled: false };
          if (scenario === "hidden") snapshot.content.draft.visibleSections = draft.visibleSections.filter((item) => item !== "guestbook");
          if (scenario === "static") snapshot.theme_configuration.liveWishes = { ...presentation.liveWishes!, enabled: false };
          if (scenario === "readonly") snapshot.theme_configuration.liveWishes = { ...presentation.liveWishes!, allowSubmissions: false };
          if (scenario === "cycle") snapshot.theme_configuration.liveWishes = { ...presentation.liveWishes!, maxVisible: 2, displayDuration: 3 };
          if (scenario === "styled") snapshot.theme_configuration.liveWishes = { ...presentation.liveWishes!, backgroundColor: "#334455", textColor: "#ffffff", backgroundOpacity: 0.5, maxVisible: 1, displayDuration: 3, animationDuration: 0.6, hearts: false };
          if (scenario === "old") {
            Reflect.deleteProperty(snapshot.content.wedding, "guestbook");
            Reflect.deleteProperty(snapshot.content.wedding.sections, "guestbook");
            Reflect.deleteProperty(snapshot.theme_configuration, "liveWishes");
          }
          const id = scenario === "other" ? otherPublicationId : publicationId;
          response.end(JSON.stringify(scenario === "expired" ? { status: "expired", publication_id: id, legacy: false } : {
            template_id: slug, publication_id: id, legacy: scenario === "legacy", plan, bilingual: plan === "luxury", snapshot,
          }));
        } else if (rpc === "consume_invitation_rsvp_rate_limit") response.end("true");
        else if (rpc === "get_publication_guestbook") response.end(JSON.stringify(entries.get(String(body.p_slug)) ?? []));
        else if (rpc === "submit_publication_guestbook") {
          const entry = { id: crypto.randomUUID(), name: String(body.p_author_name), message: String(body.p_message), createdAt: new Date().toISOString() };
          const slug = String(body.p_slug);
          entries.set(slug, [...(entries.get(slug) ?? []), entry]);
          response.end(JSON.stringify(entry));
        } else if (rpc === "submit_publication_wedding_rsvp") response.end("null");
        else response.writeHead(404).end("{}");
      });
    });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(3197, "127.0.0.1", resolve); });
  });
  test.afterAll(async () => { if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); });
  test.beforeEach(() => { entries.clear(); calls.length = 0; });

  test("the-dear-my-love stationery preserves publication submissions and bounded notes", async ({ page }) => {
    const slug = "the-dear-my-love-premium-stationery";
    entries.set(slug, Array.from({ length: 9 }, (_, index) => ({
      id: crypto.randomUUID(), name: `Guest ${index}`, message: index === 8 ? "long".repeat(125) : `Wish ${index}`, createdAt: new Date().toISOString(),
    })));
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/w/${slug}`);
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    const book = page.locator("#guestbook");
    await expect(book.locator("blockquote")).toHaveCount(6);
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const notesFit = await book.locator("blockquote").evaluateAll((notes) => notes.every((note, index) => {
        const message = note.querySelector("p")!;
        const rect = note.getBoundingClientRect();
        return message.scrollWidth <= message.clientWidth && notes.slice(index + 1).every((other) => {
          const next = other.getBoundingClientRect();
          return rect.right <= next.left || next.right <= rect.left || rect.bottom <= next.top || next.bottom <= rect.top;
        });
      }));
      expect(notesFit, `Notes must wrap without overlapping at ${width}px`).toBe(true);
    }
    await book.getByRole("button", { name: "Cũ hơn" }).click();
    await expect(book.locator("blockquote")).toHaveCount(3);
    await book.getByRole("button", { name: "Mới hơn" }).click();
    await book.locator('input[name="name"]').fill("Real guest");
    await book.locator('textarea[name="message"]').fill("A real wish");
    await page.route("**/api/publication-guestbook", (route) => route.fulfill({ status: 500, json: { error: "Không thể gửi lời chúc." } }));
    await book.locator('button[type="submit"]').click();
    await expect(book.getByRole("alert")).toContainText("Không thể gửi");
    await expect(book.locator(".dml-letter-sent")).toHaveCount(0);
    await page.unroute("**/api/publication-guestbook");
    await book.locator('button[type="submit"]').click();
    await expect(book.getByRole("status")).toContainText("Đã gửi");
    await expect(book.locator("blockquote")).toHaveCount(6);
    await expect(book.locator("blockquote").last()).toContainText("A real wish");
    await page.locator(".dml-hero").scrollIntoViewIfNeeded();
    await expect(page.locator(".floating-wish-bubble").filter({ hasText: "A real wish" })).toBeVisible({ timeout: 12000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    const rsvp = page.locator("#rsvp");
    await rsvp.locator('[name="fullName"]').fill("Real guest");
    await rsvp.getByText("Tôi không thể tham dự").click();
    await rsvp.getByText("Cô dâu", { exact: true }).click();
    let response: Record<string, unknown> | undefined;
    await page.route("**/api/rsvp", (route) => {
      response = route.request().postDataJSON();
      return route.fulfill({ status: 410, json: { error: "Đã hết hạn phản hồi." } });
    });
    await rsvp.locator('button[type="submit"]').click();
    await expect(rsvp.getByRole("status")).toContainText("Đã hết hạn");
    await expect(rsvp.locator(".dml-confirm-heart")).toHaveCount(0);
    expect(response).toMatchObject({ slug, attending: false, attendeeCount: 0, guestSide: "bride", publicationId });
    await expect(rsvp.locator('button[type="submit"]')).toBeEnabled();
    await page.unroute("**/api/rsvp");
    await page.route("**/api/rsvp", (route) => route.fulfill({ json: { ok: true } }));
    await rsvp.locator('button[type="submit"]').click();
    await expect(rsvp.getByRole("status")).toContainText("Cảm ơn");
    await expect(rsvp.locator(".dml-confirm-heart")).toBeVisible();
    await expect(rsvp.locator('button[type="submit"]')).toBeDisabled();
    await page.unroute("**/api/rsvp");
  });

  test("published wishes start after opening, loop without duplicates, and remain visible while scrolling", async ({ page }) => {
    const slug = "hy-su-premium-cycle";
    entries.set(slug, [
      { id: crypto.randomUUID(), name: "First guest", message: "First wish", createdAt: new Date().toISOString() },
      { id: crypto.randomUUID(), name: "Second guest", message: "Second wish", createdAt: new Date().toISOString() },
    ]);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/w/${slug}`);
    await expect(page.locator(".floating-wishes")).toHaveCount(0);
    await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
    const bubbles = page.locator(".floating-wish-bubble");
    await expect(bubbles).toContainText(["First wish"]);
    await expect(bubbles.last()).toContainText("Second wish", { timeout: 5000 });
    await expect(bubbles.last()).toContainText("First wish", { timeout: 5000 });
    expect(await bubbles.allTextContents()).toEqual([...new Set(await bubbles.allTextContents())]);
    await page.getByRole("button", { name: "Mở hộp lời chúc" }).click();
    await expect(page.locator(".wish-compose[open]")).toBeVisible();
    await expect(page.locator(".live-wish-feed")).toBeHidden();
    await page.getByRole("button", { name: "Đóng hộp lời chúc" }).click();
    await expect(page.locator(".wish-controls")).toBeVisible();
    await page.evaluate(() => {
      const box = document.querySelector(".wish-controls")!.getBoundingClientRect();
      const button = document.createElement("button");
      button.id = "overlapping-invitation-control";
      button.textContent = "Invitation action";
      button.style.cssText = `position:fixed;left:${box.left}px;top:${box.top}px;width:40px;height:40px`;
      document.querySelector("main#main-content")!.append(button);
    });
    await expect(page.locator(".wish-controls")).toBeHidden();
    await expect(page.getByRole("button", { name: "Invitation action" })).toBeVisible();
    await page.locator("#overlapping-invitation-control").evaluate((element) => element.remove());
    await expect(page.locator(".wish-controls")).toBeVisible();
    await page.locator("#rsvp").scrollIntoViewIfNeeded();
    await expect(page.locator(".floating-wishes")).toBeVisible();
    await page.locator('#rsvp input[name="fullName"]').focus();
    await expect(page.locator(".floating-wishes")).toBeHidden();
    await page.locator('#rsvp input[name="fullName"]').blur();
    await expect(page.locator(".floating-wishes")).toBeVisible();
  });

  test("another session receives a new wish without refresh; hidden tabs stop polling", async ({ page, browser }) => {
    test.setTimeout(60_000);
    const slug = "hy-su-premium-sync";
    entries.set(slug, [{ id: crypto.randomUUID(), name: "Existing", message: "Existing wish", createdAt: new Date().toISOString() }]);
    const otherContext = await browser.newContext();
    const other = await otherContext.newPage();
    try {
      await Promise.all([page.emulateMedia({ reducedMotion: "reduce" }), other.emulateMedia({ reducedMotion: "reduce" })]);
      await Promise.all([page.goto(`/w/${slug}`), other.goto(`/w/${slug}`)]);
      await Promise.all([
        page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click(),
        other.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click(),
      ]);
      await expect(page.locator(".floating-wish-bubble")).toContainText(["Existing wish"]);
      const form = other.locator("#guestbook");
      await visibleForm(form);
      await form.locator('input[name="name"]').fill("Another guest");
      await form.locator('textarea[name="message"]').fill("New live wish");
      await form.locator('button[type="submit"]').click();
      await expect(form.getByRole("status")).toContainText("Đã gửi lời chúc.");
      await expect(page.locator(".floating-wish-bubble").filter({ hasText: "New live wish" })).toBeVisible({ timeout: 22_000 });
      await page.evaluate(() => {
        Object.defineProperty(document, "hidden", { configurable: true, value: true });
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await expect(page.locator(".floating-wishes")).toBeHidden();
      const before = calls.filter((call) => call.name === "get_publication_guestbook").length;
      await other.close();
      await page.waitForTimeout(16_000);
      expect(calls.filter((call) => call.name === "get_publication_guestbook")).toHaveLength(before);
      await page.evaluate(() => {
        Object.defineProperty(document, "hidden", { configurable: true, value: false });
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await expect(page.locator(".floating-wishes")).toBeVisible();
      await expect.poll(() => calls.filter((call) => call.name === "get_publication_guestbook").length).toBeGreaterThan(before);
    } finally {
      await otherContext.close();
    }
  });

  test("empty, disabled and read-only publications respect saved settings", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const scenario of ["empty", "static", "readonly", "styled", "basic"]) {
      const slug = scenario === "basic" ? "hy-su-basic-empty" : `hy-su-premium-${scenario}`;
      if (scenario !== "empty" && scenario !== "basic") entries.set(slug, [{ id: crypto.randomUUID(), name: "Guest", message: `Wish ${scenario}`, createdAt: new Date().toISOString() }]);
      await page.goto(`/w/${slug}`);
      await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
      if (scenario === "empty") await expect(page.locator(".floating-wishes")).toBeHidden();
      if (scenario === "basic" || scenario === "static") await expect(page.locator(".floating-wishes")).toHaveCount(0);
      if (scenario === "static" || scenario === "readonly") await expect(page.locator("#guestbook blockquote")).toContainText(`Wish ${scenario}`);
      if (scenario === "readonly") {
        await expect(page.locator(".floating-wish-bubble")).toContainText(["Wish readonly"]);
        await expect(page.locator("#guestbook form")).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Mở hộp lời chúc" })).toHaveCount(0);
      }
      if (scenario === "styled") {
        const bubble = page.locator(".floating-wish-bubble");
        await expect(bubble).toContainText(["Wish styled"]);
        await expect(bubble).toHaveCSS("background-color", "rgba(51, 68, 85, 0.5)");
        await expect(bubble).toHaveCSS("color", "rgb(255, 255, 255)");
        await expect(page.getByRole("button", { name: "Gửi trái tim" })).toHaveCount(0);
      }
    }
  });

  test("disabled live wishes do not poll the regular guestbook", async ({ page }) => {
    const slug = "hy-su-premium-static";
    entries.set(slug, [{ id: crypto.randomUUID(), name: "Guest", message: "Static wish", createdAt: new Date().toISOString() }]);
    await page.clock.install();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/w/${slug}`);
    await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
    await expect(page.locator("#guestbook blockquote")).toContainText("Static wish");
    const reads = () => calls.filter((call) => call.name === "get_publication_guestbook").length;
    expect(reads()).toBe(1);
    await page.clock.fastForward(45_000);
    expect(reads()).toBe(1);
  });

  test("a late initial fetch cannot erase an accepted anonymous submission", async ({ page }) => {
    let release!: (route: Route) => void;
    const pendingRead = new Promise<Route>((resolve) => { release = resolve; });
    await page.route("**/api/publication-guestbook?**", (route) => { release(route); });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/w/hy-su-premium-race");
    const read = await pendingRead;
    await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
    const form = page.locator("#guestbook");
    await visibleForm(form);
    await form.locator('input[name="name"]').fill("Accepted guest");
    await form.locator('textarea[name="message"]').fill("Keep my wish");
    await form.locator('button[type="submit"]').click();
    await expect(form.getByRole("status")).toContainText("Đã gửi lời chúc.");
    await read.fulfill({ json: { entries: [] } });
    await expect(form.locator("blockquote")).toContainText("Keep my wish");
  });

  test("a full public history still accepts wishes and navigation isolates publications", async ({ page }) => {
    const slug = "hy-su-luxury-full";
    entries.set(slug, Array.from({ length: 100 }, (_, i) => ({ id: crypto.randomUUID(), name: `Guest ${i}`, message: "Existing wish", createdAt: new Date().toISOString() })));
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/w/${slug}`);
    await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
    const guestbook = page.locator("#guestbook");
    await expect(guestbook.locator("blockquote")).toHaveCount(100);
    await visibleForm(guestbook);
    await guestbook.locator('input[name="name"]').fill("Guest 101");
    await guestbook.locator('textarea[name="message"]').fill("My publication only");
    await guestbook.locator('button[type="submit"]').click();
    await expect(guestbook.getByRole("status")).toContainText("Đã gửi lời chúc.");
    await expect(guestbook.locator("blockquote")).toHaveCount(101);
    await page.goto("/w/hy-su-luxury-other");
    await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
    await expect(page.locator("#guestbook blockquote")).toHaveCount(0);
    await expect.poll(() => calls.filter((call) => call.name === "get_publication_guestbook").at(-1)?.body.p_publication_id).toBe(otherPublicationId);
  });

  for (const template of templates) {
    for (const width of [390, 1440]) {
      for (const plan of ["basic", "premium", "luxury"]) {
        test(`${template.slug} ${plan} published at ${width}px: empty Guestbook and paid feature rules`, async ({ page }) => {
          await page.setViewportSize({ width, height: 900 });
          await page.emulateMedia({ reducedMotion: "reduce" });
          const errors: string[] = [];
          page.on("pageerror", (error) => errors.push(error.message));
          const slug = `${template.slug}-${plan}-empty`;
          await page.goto(`/w/${slug}`);
          await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
          const eligible = plan !== "basic";
          await expect(page.locator("#guestbook")).toHaveCount(eligible ? 1 : 0);
          await expect(page.locator("#rsvp")).toHaveCount(eligible ? 1 : 0);
          await expect(page.locator(".floating-wishes")).toHaveCount(eligible ? 1 : 0);
          await expect(page.getByRole("group", { name: "Invitation language" })).toHaveCount(plan === "luxury" ? 1 : 0);
          if (eligible) {
            const guestbook = page.locator("#guestbook");
            await visibleForm(guestbook);
            await expect(guestbook.locator("blockquote")).toHaveCount(0);
            await expect(guestbook.locator(".demo-disclaimer")).toHaveCount(0);
            await expect(page.locator(".floating-wishes")).toBeHidden();
            expect(await guestbook.locator('input[name="name"]').evaluate((input) => {
              const rect = input.getBoundingClientRect();
              const target = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
              return target === input || input.contains(target);
            })).toBe(true);
            await guestbook.locator('input[name="name"]').fill("Khách mời");
            await guestbook.locator('textarea[name="message"]').fill("Chúc hai bạn hạnh phúc!");
            await guestbook.locator('button[type="submit"]').click();
            await expect(guestbook.getByRole("status")).toContainText("Đã gửi lời chúc.");
            await expect(guestbook.locator("blockquote")).toContainText("Chúc hai bạn hạnh phúc!");
            const write = calls.find((call) => call.name === "submit_publication_guestbook");
            expect(write?.body).toMatchObject({ p_publication_id: publicationId, p_slug: slug });
            await page.reload();
            await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
            await expect(page.locator("#guestbook blockquote")).toContainText("Chúc hai bạn hạnh phúc!");
          }
          await expect(page.locator("#gallery")).toHaveCount(1);
          await expect(page.locator(".venue-event").first()).toBeAttached();
          await expect(page.locator(".wedding-countdown")).toHaveCount(1);
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
          expect(errors).toEqual([]);
        });
      }
    }

    test(`${template.slug}: legacy, old configuration, disabled, readonly and independent publications`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      for (const scenario of ["legacy", "old", "static", "disabled", "hidden", "readonly", "other", "expired"]) {
        const slug = `${template.slug}-luxury-${scenario}`;
        entries.set(slug, [{ id: crypto.randomUUID(), name: "Khách", message: `Wish ${scenario}`, createdAt: new Date().toISOString() }]);
        await page.goto(`/w/${slug}`);
        if (scenario === "expired") {
          await expect(page.locator("#guestbook")).toHaveCount(0);
          await expect(page.getByRole("button", { name: "Mở thiệp cưới", exact: true })).toHaveCount(0);
          continue;
        }
        await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
        if (scenario === "disabled" || scenario === "hidden") { await expect(page.locator("#guestbook")).toHaveCount(0); continue; }
        await expect(page.locator("#guestbook blockquote")).toContainText(`Wish ${scenario}`);
        if (scenario !== "static") {
          await expect(page.locator(".floating-wish-bubble")).toContainText([`Wish ${scenario}`]);
          const box = await page.locator(".floating-wishes").boundingBox();
          expect(box && box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 900).toBe(true);
        }
        if (scenario === "readonly") await expect(page.locator('#guestbook form')).toHaveCount(0);
        else await visibleForm(page.locator("#guestbook"));
        await expect(page.locator(".floating-wishes")).toHaveCount(scenario === "static" ? 0 : 1);
        await page.getByRole("group", { name: "Invitation language" }).getByRole("button", { name: "English", exact: true }).click();
        if (scenario !== "readonly") await expect(page.locator("#guestbook button[type=submit]")).toContainText("Send");
        await expect(page.locator("#guestbook blockquote")).not.toContainText("Wish empty");
      }
    });

    test(`${template.slug}: Quick Preview, Detail, Demo and Editor integrate shared Guestbook`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/templates");
      const card = page.locator(".template-card:visible").filter({ has: page.getByRole("link", { name: `Xem chi tiết mẫu ${template.name}`, exact: true }) });
      await card.getByRole("button", { name: "Xem trước", exact: true }).click();
      await expect(page.frameLocator(".live-preview-modal iframe").locator("#guestbook form")).toHaveCount(1);
      await page.getByRole("button", { name: "Đóng bản xem trước" }).click();
      await page.goto(`/templates/${template.slug}`);
      await expect(page.frameLocator(".detail-live-preview iframe").locator("#guestbook form")).toHaveCount(1);
      await page.goto(`/demo/${template.slug}`);
      await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
      await expect(page.locator("#guestbook form")).toHaveCount(1);
      await page.goto(`/editor/${template.slug}`);
      await expect(page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible').locator("#guestbook form")).toHaveCount(1);
    });
  }
});
