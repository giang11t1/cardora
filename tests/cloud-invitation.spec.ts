import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";
import { musicLibrary, templateDefaultMusic } from "../src/config/music-library";
import { activeCount, advancing, mockManagedMusic, observeAudio } from "./wedding-music-fixture";

const mockUrl = "http://127.0.0.1:3197";
const owner = "11111111-1111-4111-8111-111111111111";
const user = { id: owner, aud: "authenticated", role: "authenticated", email: "mai@example.test", user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: owner, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.signature`;
const session = { access_token: token, refresh_token: "mock-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: "bearer", user };
type Row = { id: string; owner_id: string; title: string; template_id: string; status: string; updated_at: string; draft_revision: string; content: { draft: { brideName: string; groomName: string } }; theme_configuration: object };

test.describe("manual account invitation save", () => {
  test.skip(process.env.NEXT_PUBLIC_SUPABASE_URL !== mockUrl, "Requires a local mock Supabase build.");
  let server: Server;
  let rows: Row[];
  let fail = false;
  let version = 0;
  let published: { slug: string; template_id: string; snapshot: unknown } | null = null;
  let developmentEntitlementWrites = 0;
  test.beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader("Access-Control-Allow-Origin", "*");
      response.setHeader("Access-Control-Allow-Headers", "*");
      response.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS");
      response.setHeader("Content-Type", "application/json");
      if (request.method === "OPTIONS") { response.writeHead(204).end(); return; }
      if (request.url?.startsWith("/auth/v1/user")) { response.end(JSON.stringify(user)); return; }
      if (request.url?.startsWith("/rest/v1/rpc/check_wedding_slug_available")) { response.end("true"); return; }
      if (request.url?.startsWith("/rest/v1/rpc/publish_wedding_invitation")) {
        let body = "";
        request.on("data", (chunk) => { body += chunk; });
        request.on("end", () => {
          const values = JSON.parse(body);
          const row = rows.find((item) => item.id === values.target_id);
          if (row) published = { slug: values.candidate, template_id: row.template_id, snapshot: values.snapshot };
          response.end("{}");
        });
        return;
      }
      if (request.url?.startsWith("/rest/v1/rpc/get_published_invitation")) {
        let body = "";
        request.on("data", (chunk) => { body += chunk; });
        request.on("end", () => {
          const candidate = JSON.parse(body).candidate;
          const current = published;
          response.end(JSON.stringify(current && current.slug === candidate ? { template_id: current.template_id, snapshot: current.snapshot } : null));
        });
        return;
      }
      if (request.url?.startsWith("/rest/v1/invitation_publication_entitlements")) {
        if (request.method === "POST") developmentEntitlementWrites++;
        response.end(request.headers.accept?.includes("application/vnd.pgrst.object") ? "null" : "[]");
        return;
      }
      if (request.url?.startsWith("/rest/v1/payment_orders")) { response.end("[]"); return; }
      if (request.url?.startsWith("/storage/v1/object/list/")) { response.end("[]"); return; }
      if (!request.url?.startsWith("/rest/v1/invitations")) { response.writeHead(404).end("{}"); return; }
      if (fail) { response.writeHead(503).end('{"message":"offline"}'); return; }
      const url = new URL(request.url, mockUrl);
      const matching = () => rows.filter((row) => row.owner_id === owner && url.searchParams.get("owner_id") === `eq.${owner}` && (!url.searchParams.has("id") || url.searchParams.get("id") === `eq.${row.id}`) && (!url.searchParams.has("updated_at") || url.searchParams.get("updated_at") === `eq.${row.updated_at}`) && (!url.searchParams.has("draft_revision") || url.searchParams.get("draft_revision") === `eq.${row.draft_revision}`));
      const respond = (found: Row[]) => response.end(JSON.stringify(request.headers.accept?.includes("application/vnd.pgrst.object") ? found[0] ?? null : found));
      if (request.method === "GET") { respond(matching()); return; }
      let body = "";
      request.on("data", (chunk) => { body += chunk; });
      request.on("end", () => {
        const values = JSON.parse(body);
        const time = `2026-12-09T00:00:${String(++version).padStart(2, "0")}Z`;
        if (request.method === "POST") { const row = { status: "draft", wedding_slug: null, published_at: null, published_revision: null, ...values, updated_at: time, draft_revision: time }; rows.push(row); respond([row]); return; }
        if (request.method === "PATCH") { const found = matching(); found.forEach((row) => Object.assign(row, values, { updated_at: time, draft_revision: time })); respond(found); return; }
        response.writeHead(405).end("{}");
      });
    });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(3197, "127.0.0.1", resolve); });
  });
  test.afterAll(async () => { if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); });
  test.beforeEach(async ({ context, baseURL }) => {
    rows = []; fail = false; version = 0; published = null; developmentEntitlementWrites = 0;
    await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: baseURL }]);
  });

  test("Moonlit atmosphere image and crop are saved explicitly and restored from the account draft", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/editor/moonlit-garden");
    const preview = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible');
    await page.getByRole("button", { name: /Thay ảnh nhanh/ }).click();
    await page.getByRole("button", { name: "Xem ảnh Không gian tiệc cưới", exact: true }).click();
    const chooser = page.waitForEvent("filechooser");
    await preview.getByRole("button", { name: "Đổi ảnh", exact: true }).click();
    await (await chooser).setFiles("public/images/couple.jpg");
    await expect(preview.locator('[data-invitation-image-id="moonlit-atmosphere"] img')).toHaveAttribute("src", /^blob:/);
    await preview.getByRole("button", { name: "Căn chỉnh ảnh", exact: true }).click();
    const adjustment = page.getByRole("dialog", { name: "Căn chỉnh ảnh" });
    await adjustment.getByRole("slider", { name: "Thu phóng ảnh" }).fill("175");
    await adjustment.getByRole("button", { name: "Hoàn tất" }).click();
    expect(rows).toHaveLength(0);
    const image = await page.evaluate(() => JSON.parse(localStorage.getItem("hy:invitation-images:moonlit-garden:v1")!)["moonlit-atmosphere"]);
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ template_id: "moonlit-garden", content: { images: { "moonlit-atmosphere": image } }, theme_configuration: { imageTransforms: { "moonlit-atmosphere": { source: image, scale: 1.75 } } } });
    await page.goto(`/editor/cloud/${rows[0].id}`);
    const reopened = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible');
    const savedPhoto = reopened.locator('[data-invitation-image-id="moonlit-atmosphere"] img');
    await expect(savedPhoto).toHaveAttribute("src", /^blob:/);
    await expect.poll(() => savedPhoto.evaluate((node) => node.style.getPropertyPriority("width"))).toBe("important");
  });

  test("The Dear My Love music survives account save, cloud reopening and published rendering", async ({ page, context }) => {
    const id = templateDefaultMusic["the-dear-my-love"];
    await mockManagedMusic(page, [id], [{ ...musicLibrary.find((track) => track.id === "demo:ngay-chung-doi")!, id }]);
    await page.addInitScript(observeAudio);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/editor/the-dear-my-love");
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
    await advancing(page);
    const audio = await page.evaluateHandle(() => window.musicTestAudio!.find((audio) => !audio.paused)!);
    await audio.evaluate((audio) => { audio.currentTime = 8; });
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
    expect(await audio.evaluate((audio) => audio.paused)).toBe(false);
    expect(await audio.evaluate((audio) => audio.currentTime)).toBeGreaterThanOrEqual(8);
    expect(rows[0].theme_configuration).toMatchObject({ music: { enabled: true, trackId: id } });
    await audio.dispose();
    await page.goto(`/editor/cloud/${rows[0].id}`);
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
    await advancing(page);
    expect(await page.evaluate(() => window.musicTestAudio!.filter((audio) => !audio.paused).length)).toBe(1);
    published = { slug: "saved-music-rendering", template_id: rows[0].template_id, snapshot: {
      version: 1, title: rows[0].title, content: rows[0].content, theme_configuration: rows[0].theme_configuration,
    } };
    await context.clearCookies();
    await page.goto("/w/saved-music-rendering");
    await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
    await advancing(page);
    expect(await activeCount(page)).toBe(1);
    await expect(page.locator(".wedding-music-toggle")).toHaveAttribute("aria-pressed", "true");
  });

  test("The Dear My Love maps save explicitly, reopen from the account and render in published invitations", async ({ page, context }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.route("https://maps.google.com/maps?**", (route) => route.fulfill({ contentType: "text/html", body: "<title>Map fixture</title>" }));
    await page.goto("/editor/the-dear-my-love");
    const navigation = page.getByRole("navigation", { name: "Công cụ thiết kế" });
    await navigation.getByRole("button", { name: "Thông tin", exact: true }).click();
    const events = page.locator(".editor-app:visible .module-event-editor");
    const first = "https://www.google.com/maps?q=10.77,106.69&g_st=ic";
    const second = "https://www.google.com/maps/place/Second+Garden";
    for (const [index, url] of [first, second].entries()) {
      await events.nth(index).getByLabel("Liên kết Google Maps").fill(url);
      await events.nth(index).getByRole("button", { name: "Cập nhật bản đồ", exact: true }).click();
      await expect(events.nth(index).getByRole("status")).toHaveText("Đã cập nhật bản đồ");
    }
    expect(rows).toHaveLength(0);
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
    expect(rows).toHaveLength(1);
    expect(rows[0].theme_configuration).toMatchObject({
      weddingEvents: [
        expect.objectContaining({ mapsUrl: first, resolvedMapsUrl: new URL(first).href, embedUrl: "https://maps.google.com/maps?q=10.77%2C106.69&output=embed" }),
        expect.objectContaining({ mapsUrl: second, resolvedMapsUrl: second, embedUrl: "https://maps.google.com/maps?q=Second+Garden&output=embed" }),
        expect.anything(),
      ],
    });
    await page.goto(`/editor/cloud/${rows[0].id}`);
    const preview = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
    await preview.locator(".venue-event").first().scrollIntoViewIfNeeded();
    await expect(preview.locator(".venue-event").first().locator("iframe")).toHaveAttribute("src", "https://maps.google.com/maps?q=10.77%2C106.69&output=embed");
    // Supply the saved snapshot through the public-read fixture, without invoking publication or payment.
    published = { slug: "saved-map-rendering", template_id: rows[0].template_id, snapshot: {
      version: 1, title: rows[0].title, content: rows[0].content, theme_configuration: rows[0].theme_configuration,
    } };
    await context.clearCookies();
    await page.goto("/w/saved-map-rendering");
    await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
    const venues = page.locator(".venue-event");
    await venues.first().scrollIntoViewIfNeeded();
    await expect(venues.first().locator("iframe")).toHaveAttribute("src", "https://maps.google.com/maps?q=10.77%2C106.69&output=embed");
    await expect(venues.first().getByRole("link", { name: "Chỉ đường Google Maps" })).toHaveAttribute("href", new URL(first).href);
    await venues.nth(1).scrollIntoViewIfNeeded();
    await expect(venues.nth(1).locator("iframe")).toHaveAttribute("src", "https://maps.google.com/maps?q=Second+Garden&output=embed");
    await expect(venues.nth(1).getByRole("link", { name: "Chỉ đường Google Maps" })).toHaveAttribute("href", second);
  });

  test("Moonlit closing image and crop survive explicit save and reopening", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/editor/moonlit-garden");
    const preview = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible');
    await page.getByRole("button", { name: /Thay ảnh nhanh/ }).click();
    await page.getByRole("button", { name: "Xem ảnh Ảnh nền", exact: true }).click();
    const chooser = page.waitForEvent("filechooser");
    await preview.getByRole("button", { name: "Đổi ảnh", exact: true }).click();
    await (await chooser).setFiles("public/images/couple.jpg");
    await expect(preview.locator('[data-invitation-image-id="closing-background"] img')).toHaveAttribute("src", /^blob:/);
    await preview.getByRole("button", { name: "Căn chỉnh ảnh", exact: true }).click();
    const adjustment = page.getByRole("dialog", { name: "Căn chỉnh ảnh" });
    await adjustment.getByRole("slider", { name: "Thu phóng ảnh" }).fill("175");
    await adjustment.getByRole("button", { name: "Hoàn tất" }).click();
    expect(rows).toHaveLength(0);
    const image = await page.evaluate(() => JSON.parse(localStorage.getItem("hy:invitation-images:moonlit-garden:v1")!)["closing-background"]);
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
    expect(rows[0]).toMatchObject({ content: { images: { "closing-background": image } }, theme_configuration: { imageTransforms: { "closing-background": { source: image, scale: 1.75 } } } });
    await page.goto(`/editor/cloud/${rows[0].id}`);
    const savedPhoto = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible').locator('[data-invitation-image-id="closing-background"] img');
    await expect(savedPhoto).toHaveAttribute("src", /^blob:/);
    await expect.poll(() => savedPhoto.evaluate((node) => node.style.getPropertyPriority("width"))).toBe("important");
  });

  for (const { width, locale } of [{ width: 1440, locale: "vi" }, { width: 375, locale: "en" }]) {
    test(`media status avoids banners and retries failed checks at ${width}px in ${locale}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((value) => localStorage.setItem("cardora:application-locale", value), locale);
      let state: "local" | "pending" | "verified" | "error" = "local";
      let objectExists = true;
      const image = "local-image:11111111-1111-4111-8111-111111111111";
      await page.route("**/rest/v1/invitation_asset_identities?*", async (route) => {
        const headers = { "access-control-allow-origin": "*" };
        if (state === "error") return route.fulfill({ status: 503, json: { message: "offline" }, headers });
        const result = state === "local" ? [] : [{ asset_key: image, status: state === "verified" ? "ready" : "uploading", verified_at: state === "verified" ? "2026-01-01T00:00:00Z" : null, object_name: `${owner}/${rows[0]?.id}/11111111-1111-4111-8111-111111111111.jpg` }];
        await route.fulfill({ status: 200, json: result, headers });
      });
      await page.route("**/storage/v1/object/info/invitation-assets/**", (route) => route.fulfill({ status: objectExists ? 200 : 404, json: objectExists ? { id: "stored" } : { message: "not found" }, headers: { "access-control-allow-origin": "*" } }));
      await page.route("**/api/invitations/*/publications", (route) => route.fulfill({ status: 200, json: { invitationId: rows[0]?.id, publications: [] } }));
      await page.goto("/editor/hy-su");
      const app = page.locator(".editor-app:visible");
      const warning = app.locator(".editor-media-warning");
      await expect(warning).toHaveCount(0);
      await page.evaluate((id) => localStorage.setItem("hy:invitation-images:hy-su:v1", JSON.stringify({ bride: id })), image);
      await page.reload();
      await expect(warning).toHaveCount(0);
      await page.evaluate(() => localStorage.removeItem("hy:invitation-images:hy-su:v1"));
      await page.reload();
      await expect(warning).toHaveCount(0);
      await page.evaluate((id) => localStorage.setItem("hy:invitation-images:hy-su:v1", JSON.stringify({ bride: id })), image);
      await page.reload();
      await expect(warning).toHaveCount(0);
      if (width < 700) await app.locator(".editor-mobile-more summary").click();
      await app.getByRole("button", { name: locale === "vi" ? "Lưu bản nháp" : "Save draft", exact: true }).click();
      await expect(app.locator(".editor-save-hint")).toHaveText(locale === "vi" ? "Đã lưu vào tài khoản" : "Saved to account");
      await expect(app.locator(".editor-notice")).toContainText(locale === "vi" ? "thiếu ảnh hoặc nhạc" : "photos or music are missing");
      await app.getByRole("button", { name: locale === "vi" ? "Xuất bản" : "Publishing", exact: true }).click();
      await expect(app.locator(".editor-notice")).toContainText(locale === "vi" ? "Thiếu ảnh hoặc nhạc" : "Photos or music are missing");
      await expect(page.locator(".publishing-dialog")).toHaveCount(0);
      state = "pending";
      await page.reload();
      await expect(warning).toHaveCount(0);
      await expect(app.locator(".editor-media-pending")).toHaveText(locale === "vi" ? "Tệp đang chờ đồng bộ" : "Files awaiting sync");
      state = "verified";
      await expect(app.locator(".editor-media-pending")).toHaveCount(0, { timeout: 10000 });
      await page.goto(`/editor/cloud/${rows[0].id}`);
      await expect(page.locator(".editor-topbar")).toBeVisible();
      await expect(warning).toHaveCount(0);
      if (width < 700) await app.locator(".editor-mobile-more summary").click();
      await app.getByRole("button", { name: locale === "vi" ? "Lưu bản nháp" : "Save draft", exact: true }).click();
      await expect(app.locator(".editor-notice")).toContainText(locale === "vi" ? "Đã lưu vào tài khoản" : "Saved to account");
      await app.getByRole("button", { name: locale === "vi" ? "Xuất bản" : "Publishing", exact: true }).click();
      const dialog = page.locator(".publishing-dialog");
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: locale === "vi" ? "Đóng" : "Close", exact: true }).click();
      objectExists = false;
      await app.getByRole("button", { name: locale === "vi" ? "Xuất bản" : "Publishing", exact: true }).click();
      await expect(app.locator(".editor-notice")).toContainText(locale === "vi" ? "Thiếu ảnh hoặc nhạc" : "Photos or music are missing");
      await expect(dialog).toHaveCount(0);
      objectExists = true;
      state = "error";
      await page.reload();
      const notice = app.locator(".editor-notice").filter({ hasText: locale === "vi" ? "Không kiểm tra được trạng thái" : "Could not check" });
      await expect(notice).toBeVisible();
      state = "verified";
      await notice.getByRole("button", { name: locale === "vi" ? "Thử lại" : "Try again" }).click();
      await expect(notice).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
  }

  test("album plan is saved and reflected in the publishing recommendation", async ({ page }) => {
    await page.goto("/editor/hy-su");
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hình ảnh", exact: true }).click();
    await page.getByLabel("Giới hạn ảnh theo gói").selectOption("100");
    await expect(page.locator(".editor-app:visible .editor-minimum-plan")).toContainText("Luxury · 349.000đ");
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
    expect(rows[0]?.theme_configuration).toMatchObject({ galleryLimit: 100, albumPlanSource: "manual" });
    await page.goto(`/editor/cloud/${rows[0].id}`);
    await expect(page.locator(".editor-app:visible .editor-minimum-plan")).toContainText("Luxury · 349.000đ");
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    const dialog = page.locator(".publishing-dialog");
    await expect(dialog.getByRole("note")).toContainText("Gói phù hợp: Luxury");
    await expect(dialog.locator(".publishing-plan.selected")).toContainText("Luxury");
  });

  test("saves all tools, updates once and restores from dashboard", async ({ page }) => {
    await page.goto("/editor/hy-su");
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
    await page.getByLabel("Tên cô dâu", { exact: true }).fill("Mai Anh");
    await page.getByLabel("Tên chú rể", { exact: true }).fill("Minh");
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa", exact: true }).click();
    await page.getByRole("group", { name: "Màu thiệp Hỷ Sự" }).getByRole("button", { name: "Vàng champagne" }).click();
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hiệu ứng", exact: true }).click();
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
    expect(rows).toHaveLength(1);
    expect(rows[0].content.draft).toMatchObject({ brideName: "Mai Anh", groomName: "Minh" });
    expect(rows[0].theme_configuration).toMatchObject({ themeVariant: "champagne" });
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
    expect(rows).toHaveLength(1);
    await page.goto("/thiep-cua-toi");
    await expect(page.getByRole("heading", { name: "Minh & Mai Anh" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Chỉnh sửa" })).toBeVisible();
    await page.getByRole("link", { name: "Chỉnh sửa" }).click();
    await expect(page.locator(".editor-topbar")).toBeVisible();
    await expect(page.locator(".editor-media-warning")).toHaveCount(0);
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa", exact: true }).click();
    await expect(page.getByRole("group", { name: "Màu thiệp Hỷ Sự" }).getByRole("button", { name: "Vàng champagne" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
    await expect(page.getByLabel("Tên cô dâu", { exact: true })).toHaveValue("Mai Anh");
    await expect(page.getByLabel("Tên chú rể", { exact: true })).toHaveValue("Minh");
    await page.getByLabel("Tên cô dâu", { exact: true }).fill("Mai");
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
    expect(rows).toHaveLength(1);
    expect(rows[0].content.draft.brideName).toBe("Mai");
    await page.goBack();
    await expect(page.getByRole("heading", { name: "Minh & Mai", exact: true })).toBeVisible();
  });

  test("gift selection survives cloud restore and continues to require Premium", async ({ page }) => {
    await page.goto("/editor/hy-su");
    const nav = page.getByRole("navigation", { name: "Công cụ thiết kế" });
    await nav.getByRole("button", { name: "Quà mừng cưới", exact: true }).click();
    await page.getByRole("checkbox", { name: "Bật phần quà mừng cưới" }).check();
    await expect(page.locator(".editor-minimum-plan")).toContainText("Premium");
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
    await page.goto(`/editor/cloud/${rows[0].id}`);
    await expect(page.locator(".editor-minimum-plan")).toContainText("Premium");
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Quà mừng cưới", exact: true }).click();
    await expect(page.getByRole("checkbox", { name: "Bật phần quà mừng cưới" })).toBeChecked();
    await page.getByRole("checkbox", { name: "Bật phần quà mừng cưới" }).uncheck();
    await expect(page.locator(".editor-minimum-plan")).toContainText("Basic");
  });

  test("branding removal persists in cloud and restores in the canvas", async ({ page }) => {
    page.on("dialog", (dialog) => dialog.accept());
    await page.goto("/editor/hy-su");
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích", exact: true }).click();
    await page.getByRole("checkbox", { name: "Ẩn thương hiệu Cardora" }).check();
    await expect(page.locator(".editor-minimum-plan")).toContainText("Premium");
    await expect(page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]').locator('[data-editor-preview-hydrated="true"]')).toBeAttached();
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
    expect(rows[0].theme_configuration).toMatchObject({ removeBranding: true });
    await page.goto(`/editor/cloud/${rows[0].id}`);
    await expect(page.locator(".editor-minimum-plan")).toContainText("Premium");
    await expect(page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]').locator(".wedding-footer").getByText("Cardora")).toHaveCount(0);
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích", exact: true }).click();
    await expect(page.getByRole("checkbox", { name: "Ẩn thương hiệu Cardora" })).toBeChecked();
    await page.getByRole("checkbox", { name: "Ẩn thương hiệu Cardora" }).uncheck();
    await expect(page.locator(".editor-minimum-plan")).toContainText("Basic");
  });

  test("published snapshots render the saved branding choice", async ({ page, context, baseURL }) => {
    test.skip(process.env.CARDORA_DEV_PUBLISH_ENABLED !== "true", "Requires mock development publishing.");
    page.on("dialog", (dialog) => dialog.accept());
    const origin = new URL(baseURL!);
    origin.hostname = "localhost";
    await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: origin.origin }]);
    await page.goto(`${origin.origin}/editor/hy-su`);
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích", exact: true }).click();
    await page.getByRole("checkbox", { name: "Ẩn thương hiệu Cardora" }).check();
    await expect(page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]').locator('[data-editor-preview-hydrated="true"]')).toBeAttached();
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
    const response = await context.request.post(`${origin.origin}/api/invitations/${rows[0].id}/publish`, {
      headers: { origin: origin.origin }, data: { slug: "branding-test", assetMap: {} },
    });
    const body = await response.json();
    expect(response.status(), JSON.stringify(body)).toBe(200);
    expect(body).toEqual({ slug: "branding-test" });
    expect(published?.snapshot).toMatchObject({ theme_configuration: { brandingPolicyVersion: 1, removeBranding: true } });
    await context.clearCookies();
    await page.goto(`${origin.origin}/w/branding-test`);
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await expect(page.locator("main#main-content")).toBeVisible();
    await expect(page.locator(".invitation-theme")).toHaveCount(1);
    await expect(page.locator(".wedding-footer")).toHaveCount(0);
    const stored = published as unknown as { snapshot: { theme_configuration: { brandingPolicyVersion?: 1; removeBranding: boolean; textElements: Record<string, unknown> } } };
    stored.snapshot.theme_configuration.removeBranding = false;
    stored.snapshot.theme_configuration.textElements["footer.credit"] = { content: "Customized" };
    await page.reload();
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await expect(page.locator(".wedding-footer")).toContainText("Cardora");
    delete stored.snapshot.theme_configuration.brandingPolicyVersion;
    stored.snapshot.theme_configuration.removeBranding = true;
    await page.reload();
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await expect(page.locator(".wedding-footer")).toContainText("Customized");
  });

  test("restores saved premium RSVP and hero animation with matching plan reasons", async ({ page }) => {
    await page.goto("/editor/hy-su");
    await expect(page.locator(".editor-minimum-plan")).toContainText("Basic");
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích", exact: true }).click();
    await page.getByRole("checkbox", { name: /Xác nhận tham dự/ }).check();
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hiệu ứng", exact: true }).click();
    await page.getByRole("button", { name: "Hiệu ứng rơi", exact: true }).click();
    await page.getByRole("button", { name: "Không hiệu ứng", exact: true }).click();
    await page.evaluate(() => {
      const key = "hy:presentation:hy-su:v1";
      const presentation = JSON.parse(localStorage.getItem(key)!);
      presentation.sections.hero = { ...presentation.sections.hero, preset: "ken-burns", enabled: true };
      localStorage.setItem(key, JSON.stringify(presentation));
      window.dispatchEvent(new Event("hy-studio-storage"));
    });
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
    await page.goto(`/editor/cloud/${rows[0].id}`);
    const indicator = page.locator(".editor-minimum-plan");
    await expect(indicator).toContainText("Premium");
    await indicator.locator("summary").click();
    await expect(indicator.getByRole("note")).toContainText("Xác nhận tham dự (RSVP)");
    await expect(indicator.getByRole("note")).toContainText("Ảnh điện ảnh");
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    await expect(page.locator(".publishing-dialog").getByRole("note")).toContainText("Ảnh điện ảnh");
    await expect(page.locator(".publishing-dialog").getByRole("note")).toContainText("Xác nhận tham dự (RSVP)");
  });

  test("rejects stale changes and reports network failures", async ({ page }) => {
    await page.goto("/editor/hy-su");
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
    rows[0].updated_at = "2026-12-10T00:00:00Z";
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-notice")).toContainText("đã thay đổi");
    fail = true;
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Lỗi đồng bộ");
    expect(rows).toHaveLength(1);
  });

  test("retries a failed first insert without creating duplicate records", async ({ page }) => {
    await page.goto("/editor/hy-su");
    fail = true;
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Lỗi đồng bộ");
    expect(rows).toHaveLength(0);
    fail = false;
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
    expect(rows).toHaveLength(1);
  });

  test("publishes a newly created and updated invitation, validates the saved row, and serves it anonymously", async ({ page, context }) => {
    await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: "http://localhost:3100" }]);
    await page.goto("http://localhost:3100/editor/hy-su");
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
    expect(rows).toHaveLength(1);

    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
    await page.getByLabel("Tên cô dâu", { exact: true }).fill("Mai Anh");
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
    expect(rows).toHaveLength(1);
    expect(rows[0].content.draft.brideName).toBe("Mai Anh");

    const invitationId = rows[0].id;
    const validContent = rows[0].content;
    rows[0].content = { ...validContent, draft: { brideName: "" } as Row["content"]["draft"] };
    const invalid = await page.evaluate(async (id) => {
      const result = await fetch(`/api/invitations/${id}/publish`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug: "test-wedding", assetMap: {} }) });
      return result.status;
    }, invitationId);
    expect(invalid).toBe(422);
    rows[0].content = validContent;

    const publishedResponse = await page.evaluate(async (id) => {
      const result = await fetch(`/api/invitations/${id}/publish`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug: "test-wedding", assetMap: {} }) });
      return { status: result.status, body: await result.json() };
    }, invitationId);
    expect(publishedResponse).toEqual({ status: 200, body: { slug: "test-wedding" } });
    expect(published?.snapshot).toBeTruthy();
    expect(developmentEntitlementWrites).toBe(1);

    await context.clearCookies();
    await page.goto("/w/test-wedding");
    await expect(page.getByRole("button", { name: "Mở thiệp cưới" })).toBeVisible();
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await expect(page.locator("#rsvp .wedding-form")).toBeVisible();
  });

  test("anonymous editors remain local and cannot open another owner's invitation", async ({ page, context }) => {
    await context.clearCookies();
    await page.goto("/editor/hy-su");
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Lưu trên thiết bị");
    expect(rows).toHaveLength(0);
    await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: test.info().project.use.baseURL }]);
    await page.goto("/editor/cloud/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    await expect(page.locator(".route-state [role=alert]")).toContainText("Không tìm thấy thiệp");
  });
});
