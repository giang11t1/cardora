import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";

const mockUrl = "http://127.0.0.1:3197";
const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const user = { id: owner, aud: "authenticated", role: "authenticated", email: "mai@example.test", user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: owner, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.signature`;
const session = { access_token: token, refresh_token: "mock-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: "bearer", user };

test.describe("owner dashboard with mock Supabase", () => {
  test.skip(process.env.NEXT_PUBLIC_SUPABASE_URL !== mockUrl, "Requires a build configured for the local mock Supabase URL.");
  let server: Server;
  let rows: { id: string; owner_id: string; title: string; template_id: string; status: string; explicitly_saved: boolean; updated_at: string; created_at?: string; content?: { images?: Record<string, string>; draft?: { groomName: string; brideName: string }; wedding?: { events?: { id: string; title: string }[]; couple: { groom: { name: string }; bride: { name: string } } } }; theme_configuration?: object; wedding_slug: string | null; published_at: string | null }[];
  let entitlements: Record<string, unknown>[];
  let orders: Record<string, unknown>[];
  let publications: Record<string, unknown>[];
  let lifecycleFilters: string[];
  let failList = false;
  test.beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader("Access-Control-Allow-Origin", "*");
      response.setHeader("Access-Control-Allow-Headers", "*");
      response.setHeader("Access-Control-Allow-Methods", "GET, PATCH, DELETE, OPTIONS");
      response.setHeader("Content-Type", "application/json");
      if (request.method === "OPTIONS") { response.writeHead(204).end(); return; }
      if (request.url?.startsWith("/auth/v1/user")) { response.end(JSON.stringify(user)); return; }
      if (request.url?.startsWith("/auth/v1/logout")) { response.end("{}"); return; }
      if (request.url?.startsWith("/rest/v1/invitation_publication_entitlements") || request.url?.startsWith("/rest/v1/payment_orders")) {
        const url = new URL(request.url, mockUrl);
        const isEntitlement = url.pathname.endsWith("invitation_publication_entitlements");
        const filter = url.searchParams.get(isEntitlement ? "owner_id" : "user_id");
        lifecycleFilters.push(filter ?? "");
        const records = isEntitlement ? entitlements : orders;
        response.end(JSON.stringify(records.filter((item) => filter === `eq.${item[isEntitlement ? "owner_id" : "user_id"]}`)
          .map((item) => ({ publication_id: null, wedding_slug: rows.find((row) => row.id === item.invitation_id)?.wedding_slug ?? "missing", ...item }))));
        return;
      }
      if (request.url?.startsWith("/rest/v1/invitation_publications")) {
        const url = new URL(request.url, mockUrl);
        response.end(JSON.stringify(publications.filter((item) => url.searchParams.get("owner_id") === `eq.${item.owner_id}`)));
        return;
      }
      if (request.url?.startsWith("/rest/v1/invitation_rsvps")) { response.end("[]"); return; }
      if (!request.url?.startsWith("/rest/v1/invitations")) { response.writeHead(404).end("{}"); return; }
      const url = new URL(request.url, mockUrl);
      if (request.method === "GET") {
        if (failList) { response.writeHead(503).end('{"message":"offline"}'); return; }
        const found = rows.filter((item) => item.owner_id === owner && url.searchParams.get("owner_id") === `eq.${owner}` && (!url.searchParams.has("id") || url.searchParams.get("id") === `eq.${item.id}`));
        response.end(JSON.stringify(request.headers.accept?.includes("vnd.pgrst.object") ? found[0] ?? null : found));
        return;
      }
      const match = rows.find((item) => item.owner_id === owner && url.searchParams.get("owner_id") === `eq.${owner}` && url.searchParams.get("id") === `eq.${item.id}` && url.searchParams.get("updated_at") === `eq.${item.updated_at}`);
      if (request.method === "DELETE") {
        if (match) rows = rows.filter((item) => item.id !== match.id);
        response.end(JSON.stringify(match ? [{ id: match.id }] : [])); return;
      }
      if (request.method === "PATCH") {
        let body = "";
        request.on("data", (chunk) => { body += chunk; });
        request.on("end", () => {
          if (match) { match.title = JSON.parse(body).title; match.updated_at = "2026-12-10T00:00:00Z"; }
          response.end(JSON.stringify(match ? [match] : []));
        });
        return;
      }
      response.writeHead(405).end("{}");
    });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(3197, "127.0.0.1", resolve); });
  });
  test.afterAll(async () => { if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); });
  test.beforeEach(async ({ context, baseURL }) => {
    failList = false;
    entitlements = [];
    orders = [];
    publications = [];
    lifecycleFilters = [];
    rows = [
      { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", owner_id: owner, title: "Thiệp của Mai", template_id: "hy-su", status: "draft", explicitly_saved: true, updated_at: "2026-12-09T00:00:00Z", wedding_slug: null, published_at: null },
      { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", owner_id: other, title: "Thiệp riêng", template_id: "hy-su", status: "published", explicitly_saved: true, updated_at: "2026-12-09T00:00:00Z", wedding_slug: "rieng", published_at: "2026-12-09T00:00:00Z" },
    ];
    await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: baseURL }]);
  });

  test("lists, filters, renames and confirms deletion without exposing another owner's record", async ({ page }) => {
    await page.goto("/thiep-cua-toi");
    await expect(page.getByRole("heading", { name: "Thiệp của Mai" })).toBeVisible();
    await expect(page.getByText("Thiệp riêng")).toHaveCount(0);
    await page.getByRole("button", { name: "Đã xuất bản", exact: true }).click();
    await expect(page.getByText("Chưa có thiệp trong mục này")).toBeVisible();
    await page.getByRole("button", { name: "Tất cả", exact: true }).click();
    await page.getByRole("button", { name: "Tùy chọn thiệp Thiệp của Mai" }).click();
    await page.getByRole("button", { name: "Đổi tên" }).click();
    await page.getByLabel("Tên thiệp", { exact: true }).fill("Thiệp mới");
    await page.getByRole("button", { name: "Lưu tên" }).click();
    await expect(page.getByRole("heading", { name: "Thiệp mới" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Thiệp mới" })).toBeVisible();
    await page.getByRole("button", { name: "Tùy chọn thiệp Thiệp mới" }).click();
    await page.getByRole("button", { name: "Xóa", exact: true }).click();
    await expect(page.getByText("Thao tác không thể hoàn tác", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "Xác nhận xóa" }).click();
    await expect(page.getByText("Chưa có thiệp trong mục này")).toBeVisible();
    expect(rows.map((item) => item.owner_id)).toEqual([other]);
  });

  test("internal checkout drafts remain hidden until explicitly saved", async ({ page }) => {
    rows.push({ ...rows[0], id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", title: "Internal checkout", explicitly_saved: false });
    await page.goto("/thiep-cua-toi");
    await expect(page.locator("article.invitation-card")).toHaveCount(1);
    await expect(page.getByText("Internal checkout")).toHaveCount(0);
    await expect(page.locator(".invitation-dashboard-stats strong")).toHaveText(["1", "1", "0", "0"]);
    rows[2].explicitly_saved = true;
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("cardora:publications-updated")));
    await expect(page.locator("article.invitation-card")).toHaveCount(2);
  });

  test("counts independent publications without their source draft", async ({ page }) => {
    const source = rows[0].id;
    const first = "81a0aeb2-44c5-4b7d-8a91-86691d373c28";
    const second = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const expired = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    publications = [first, second, expired].map((id, index) => ({
      id, invitation_id: source, owner_id: owner, slug: ["minh-ha-le-trung", "second-wedding", "old-wedding"][index],
      bride_name: ["Minh Hà", "Bride B", "Old bride"][index], groom_name: ["Lê Trung", "Groom B", "Old groom"][index],
      template_id: "hy-su", status: "published", legacy: false, created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z", published_at: "2026-01-01T00:00:00Z",
      expires_at: index === 2 ? "2020-01-01T00:00:00Z" : "2099-01-01T00:00:00Z",
      published_snapshot: { title: `Saved ${index}`, content: { images: { hero: "/images/couple.jpg" } }, theme_configuration: {} },
    }));
    entitlements = publications.map((item, index) => ({ invitation_id: source, publication_id: item.id, owner_id: owner,
      source: "payment", package_id: index === 0 ? "luxury" : "premium", status: "active",
      created_at: "2026-01-01T00:00:00Z", expires_at: item.expires_at }));
    orders = publications.map((item, index) => ({ invitation_id: source, publication_id: item.id, wedding_slug: item.slug,
      user_id: owner, plan_key: index === 0 ? "luxury" : "premium", amount: index === 0 ? 349000 : 249000,
      status: "paid", fulfillment_status: "completed", paid_at: "2026-01-01T00:00:00Z", fulfilled_at: "2026-01-01T00:00:00Z" }));
    await page.goto("/thiep-cua-toi");
    await expect(page.locator("article.invitation-card")).toHaveCount(3);
    await expect(page.locator(".invitation-dashboard-stats strong")).toHaveText(["3", "0", "2", "1"]);
    await page.getByRole("button", { name: "Đã xuất bản", exact: true }).click();
    await expect(page.locator("article.invitation-card")).toHaveCount(2);
    const card = page.locator("article.invitation-card").filter({ hasText: "Minh Hà & Lê Trung" });
    await expect(card).toContainText("Luxury");
    await expect(card.getByRole("link", { name: "Chỉnh sửa thiệp" })).toHaveAttribute("href", `/editor/cloud/${source}`);
    await expect(card).toContainText("349.000đ");
    await expect(card.getByRole("progressbar")).toBeVisible();
    const siblingCard = page.locator("article.invitation-card").filter({ hasText: "Bride B & Groom B" });
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => {} } });
    });
    const before = await card.boundingBox();
    await card.getByRole("button", { name: "Sao chép liên kết" }).click();
    await expect(card.getByRole("status").filter({ hasText: "Đã sao chép liên kết thiệp!" })).toBeVisible();
    await card.getByRole("button", { name: "Đã sao chép", exact: true }).click();
    await siblingCard.getByRole("button", { name: "Sao chép liên kết" }).click();
    await expect(siblingCard.getByRole("button", { name: "Đã sao chép", exact: true })).toBeVisible();
    expect(Math.abs((await card.boundingBox())!.height - before!.height)).toBeLessThan(1);
    await expect(card.getByRole("button", { name: "Sao chép liên kết" })).toBeVisible({ timeout: 5000 });
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => { throw new Error("blocked"); } } });
    });
    await card.getByRole("button", { name: "Sao chép liên kết" }).click();
    await expect(card.getByRole("alert").filter({ hasText: "Không sao chép được liên kết" })).toBeVisible();
    await expect(card.getByRole("link", { name: "Xem thiệp" })).toHaveAttribute("href", "/w/minh-ha-le-trung");
    await expect(card.getByRole("link", { name: "Quản lý khách mời" })).toHaveAttribute("href", new RegExp(`publicationId=${first}`));
    await expect(card.getByRole("link", { name: "Xuất Excel" })).toHaveAttribute("href", new RegExp(`publicationId=${first}`));
    await expect(card).not.toContainText("Thiệp của Mai");
    await expect.poll(() => page.locator(".invitation-dashboard-grid").evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(" ").length)).toBe(3);
    await page.setViewportSize({ width: 1024, height: 900 });
    await expect.poll(() => page.locator(".invitation-dashboard-grid").evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(" ").length)).toBe(2);
    await page.getByRole("button", { name: "Bản nháp", exact: true }).click();
    await expect(page.locator("article.invitation-card")).toHaveCount(0);
    await page.getByRole("button", { name: "Hết hạn", exact: true }).click();
    await expect(page.locator("article.invitation-card")).toHaveCount(1);
    await expect(page.locator("article.invitation-card")).toContainText("Old bride");
    rows[0].title = "Changed source";
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("cardora:publications-updated")));
    await page.getByRole("button", { name: "Đã xuất bản", exact: true }).click();
    await expect(page.locator("article.invitation-card").filter({ hasText: "Minh Hà & Lê Trung" })).toContainText("Luxury");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => { localStorage.setItem("cardora:application-locale", "en"); window.dispatchEvent(new Event("cardora-app-locale")); });
    await expect(page.getByRole("button", { name: "Published", exact: true })).toBeVisible();
    await expect(page.locator("article.invitation-card").filter({ hasText: "Minh Hà & Lê Trung" }).getByRole("link", { name: "View invitation" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test("legacy publication metadata is linked without duplicating its source card", async ({ page }) => {
    const source = rows[0].id;
    const id = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    rows[0] = { ...rows[0], status: "published", wedding_slug: "legacy-wedding", published_at: "2026-01-01T00:00:00Z" };
    publications = [{ id, invitation_id: source, owner_id: owner, slug: "legacy-wedding",
      bride_name: null, groom_name: null, template_id: "hy-su", status: "published", legacy: true,
      created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
      published_at: "2026-01-01T00:00:00Z", expires_at: "2099-01-01T00:00:00Z",
      published_snapshot: { title: "Legacy saved title", content: { images: {} }, theme_configuration: {} } }];
    entitlements = [{ invitation_id: source, publication_id: null, owner_id: owner, source: "payment",
      package_id: "luxury", status: "active", created_at: "2026-01-01T00:00:00Z", expires_at: "2099-01-01T00:00:00Z" }];
    orders = [{ invitation_id: source, publication_id: null, wedding_slug: "legacy-wedding", user_id: owner,
      plan_key: "luxury", amount: 349000, status: "paid", fulfillment_status: "completed",
      paid_at: "2026-01-01T00:00:00Z", fulfilled_at: "2026-01-01T00:00:00Z" }];
    await page.goto("/thiep-cua-toi");
    await expect(page.locator("article.invitation-card")).toHaveCount(1);
    await expect(page.locator("article.invitation-card")).toContainText("Legacy saved title");
    await expect(page.locator("article.invitation-card")).toContainText("349.000đ");
    await expect(page.getByRole("link", { name: "Xem thiệp" })).toHaveAttribute("href", "/w/legacy-wedding");
  });

  test("keeps cards mounted and avoids refetching on tab changes and same-user auth events", async ({ page, context }) => {
    let requests = 0;
    page.on("request", (request) => { if (request.url().includes("/rest/v1/invitations?")) requests++; });
    await page.goto("/thiep-cua-toi");
    const card = page.locator(".invitation-card").first();
    await expect(card).toBeVisible();
    await page.getByLabel("Tìm theo tên thiệp").fill("Mai");
    await page.getByLabel("Sắp xếp thiệp").selectOption("name");
    await page.getByRole("button", { name: "Bản nháp", exact: true }).click();
    await card.evaluate((element) => { element.setAttribute("data-test-mounted", "yes"); });
    const initialRequests = requests;
    const second = await context.newPage();
    await second.goto("about:blank");
    for (let i = 0; i < 3; i++) {
      await second.bringToFront();
      await page.bringToFront();
      await page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("focus")); });
    }
    await page.evaluate((currentSession) => {
      const channel = new BroadcastChannel("sb-127-auth-token");
      channel.postMessage({ event: "TOKEN_REFRESHED", session: currentSession });
      channel.postMessage({ event: "SIGNED_IN", session: currentSession });
      channel.close();
    }, session);
    await page.waitForTimeout(500);
    await expect(card).toHaveAttribute("data-test-mounted", "yes");
    await expect(page.getByText("Đang tải thiệp…")).toHaveCount(0);
    await expect(page.getByLabel("Tìm theo tên thiệp")).toHaveValue("Mai");
    await expect(page.getByLabel("Sắp xếp thiệp")).toHaveValue("name");
    await expect(page.getByRole("button", { name: "Bản nháp", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => requests, { timeout: 1000 }).toBe(initialRequests);
    await second.close();
    await page.getByRole("navigation", { name: "Điều hướng tài khoản" }).getByRole("link", { name: "Thông tin tài khoản" }).click();
    await page.getByRole("navigation", { name: "Điều hướng tài khoản" }).getByRole("link", { name: "Thiệp của tôi" }).click();
    await expect(page.locator(".invitation-card")).toHaveCount(1);
    await expect(page.getByLabel("Tìm theo tên thiệp")).toHaveValue("Mai");
    await expect(page.getByLabel("Sắp xếp thiệp")).toHaveValue("name");
    await expect(page.getByRole("button", { name: "Bản nháp", exact: true })).toHaveAttribute("aria-pressed", "true");
    expect(requests).toBe(initialRequests);
  });

  test("restores dashboard scroll after account navigation", async ({ page }) => {
    const base = rows[0];
    rows = Array.from({ length: 12 }, (_, index) => ({ ...base, id: `${String(index + 1).padStart(8, "0")}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`, title: `Thiệp ${index}` }));
    await page.goto("/thiep-cua-toi");
    await expect(page.locator(".invitation-card")).toHaveCount(12);
    await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
    const scroll = await page.evaluate(() => window.scrollY);
    expect(scroll).toBeGreaterThan(100);
    await page.getByRole("navigation", { name: "Điều hướng tài khoản" }).getByRole("link", { name: "Thông tin tài khoản" }).evaluate((element: HTMLAnchorElement) => element.click());
    await page.getByRole("navigation", { name: "Điều hướng tài khoản" }).getByRole("link", { name: "Thiệp của tôi" }).click();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scroll);
  });

  test("clears cached cards when authentication changes", async ({ page }) => {
    await page.goto("/thiep-cua-toi");
    await expect(page.locator(".invitation-card")).toHaveCount(1);
    await page.evaluate((otherUser) => {
      const channel = new BroadcastChannel("sb-127-auth-token");
      channel.postMessage({ event: "SIGNED_IN", session: otherUser });
      channel.close();
    }, { ...session, user: { ...user, id: other } });
    await expect(page.locator(".invitation-card")).toHaveCount(0);
    await expect(page.locator(".invitation-dashboard [role=alert]")).toContainText("Phiên đăng nhập đã thay đổi");
  });

  test("retains updated cards when background revalidation fails", async ({ page }) => {
    await page.goto("/thiep-cua-toi");
    await expect(page.getByRole("heading", { name: "Thiệp của Mai" })).toBeVisible();
    failList = true;
    await page.getByRole("button", { name: "Tùy chọn thiệp Thiệp của Mai" }).click();
    await page.getByRole("button", { name: "Đổi tên" }).click();
    await page.getByLabel("Tên thiệp", { exact: true }).fill("Thiệp mới");
    await page.getByRole("button", { name: "Lưu tên" }).click();
    await expect(page.getByRole("heading", { name: "Thiệp mới" })).toBeVisible();
    await expect(page.locator(".invitation-dashboard [role=alert]")).toContainText("Không tải được");
    await expect(page.getByText("Đang tải thiệp…")).toHaveCount(0);
    failList = false;
    await page.getByRole("button", { name: "Tải lại" }).click();
    await expect(page.locator(".invitation-dashboard [role=alert]")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Thiệp mới" })).toBeVisible();
  });

  test("shows saved couple names, searches and centers the responsive workspace", async ({ page }) => {
    const base = rows[0];
    const wedding = { couple: { groom: { name: "Tên mẫu" }, bride: { name: "Cô dâu mẫu" } } };
    rows = [
      { ...base, title: "Thiệp gốc", content: { wedding, draft: { groomName: "Đình Quân", brideName: "Ngọc Anh" } } },
      { ...base, id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", title: "Bản lưu khác", content: { wedding, draft: { groomName: "Minh", brideName: "Hằng" } } },
      { ...base, id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", title: "Không tên", content: { wedding, draft: { groomName: "", brideName: "" } } },
      { ...base, id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", title: "Một tên", content: { wedding, draft: { groomName: "", brideName: "Ánh" } } },
      { ...base, id: "ffffffff-ffff-4fff-8fff-ffffffffffff", title: "Tên dài", content: { wedding, draft: { groomName: "Nguyễn".repeat(12), brideName: "Trần".repeat(12) } } },
    ];
    await page.goto("/thiep-cua-toi");
    const cards = page.locator(".invitation-card");
    await expect(cards).toHaveCount(5);
    await expect(cards.nth(0).locator("h2")).toHaveText("Đình Quân & Ngọc Anh");
    await expect(cards.nth(1).locator("h2")).toHaveText("Minh & Hằng");
    await expect(cards.nth(2).locator("h2")).toHaveText("Không tên");
    await expect(cards.nth(3).locator("h2")).toHaveText("Ánh");
    await expect(cards.first()).toContainText("Mẫu ");
    for (const query of ["Đình Quân", "Ngọc Anh", "Đình Quân & Ngọc Anh", "Thiệp gốc", "Hỷ sự"]) {
      await page.getByLabel("Tìm theo tên thiệp").fill(query);
      await expect(cards.first()).toContainText("Đình Quân & Ngọc Anh");
    }
    await page.getByLabel("Tìm theo tên thiệp").clear();
    for (const width of [1920, 2560, 1440, 1024, 768, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const layout = await page.locator(".account-layout").boundingBox();
      expect(layout).not.toBeNull();
      expect(layout!.width).toBeLessThanOrEqual(1440);
      expect(Math.abs(layout!.x + layout!.width / 2 - width / 2)).toBeLessThan(2);
      const positions = await cards.evaluateAll((elements) => elements.slice(0, 4).map((element) => { const r = element.getBoundingClientRect(); return { x: r.x, y: r.y, bottom: r.bottom }; }));
      const expected = width <= 600 ? 1 : width <= 1200 ? 2 : 3;
      expect(positions.filter((position) => Math.abs(position.y - positions[0].y) < 2)).toHaveLength(expected);
      if (expected > 1) expect(Math.abs(positions[0].bottom - positions[1].bottom)).toBeLessThan(2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const icon = await page.locator(".invitation-dashboard-search svg").boundingBox();
      const search = await page.getByLabel("Tìm theo tên thiệp").boundingBox();
      expect(Math.abs(icon!.y + icon!.height / 2 - search!.y - search!.height / 2)).toBeLessThan(2);
    }
    rows[0].content!.draft!.groomName = "Quân Mới";
    await page.reload();
    await expect(cards.first().locator("h2")).toHaveText("Quân Mới & Ngọc Anh");
    expect(rows[0].title).toBe("Thiệp gốc");
  });

  test("guest management shares account layout and saved couple labels", async ({ page }) => {
    rows[0].theme_configuration = {};
    rows[0].content = { draft: { groomName: "Đình Quân", brideName: "Ngọc Anh" }, wedding: { events: [], couple: { groom: { name: "Tên mẫu" }, bride: { name: "Tên mẫu" } } } };
    rows.push({ ...rows[0], id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", title: "Thiệp cũ", content: { draft: { groomName: "Minh", brideName: "Hằng" }, wedding: { couple: { groom: { name: "Tên mẫu" }, bride: { name: "Tên mẫu" } } } } });
    await page.goto(`/thiep-cua-toi/${rows[0].id}/khach-moi`);
    await expect(page.locator(".guest-current-title")).toHaveText("Đình Quân & Ngọc Anh");
    await expect(page.getByLabel("Thiệp cưới").locator("option")).toContainText(["Đình Quân & Ngọc Anh", "Minh & Hằng"]);
    await expect(page.locator(".account-sidebar-links a[aria-current=page]")).toHaveText("Thiệp của tôi");
    for (const width of [1920, 2560, 1440, 1024, 768, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const box = await page.locator(".account-layout").boundingBox();
      expect(box!.width).toBeLessThanOrEqual(1440);
      expect(Math.abs(box!.x + box!.width / 2 - width / 2)).toBeLessThan(2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  });

  test("account navigation keeps each workspace centered without overflow", async ({ page }) => {
    for (const width of [1920, 2560, 1440, 1024, 768, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/thiep-cua-toi");
      for (const [label, path] of [["Lịch sử thanh toán", "/lich-su-thanh-toan"], ["Thông tin tài khoản", "/tai-khoan"], ["Thiệp của tôi", "/thiep-cua-toi"]]) {
        if (width <= 1000) await page.getByRole("button", { name: "Menu tài khoản" }).click();
        await page.getByRole("navigation", { name: "Điều hướng tài khoản" }).getByRole("link", { name: label }).filter({ visible: true }).click();
        await expect(page).toHaveURL(new RegExp(`${path}$`));
        const layout = page.locator(".account-layout").filter({ visible: true });
        await expect(layout).toBeVisible();
        const box = await layout.boundingBox();
        expect(box!.width).toBeLessThanOrEqual(1440);
        expect(Math.abs(box!.x + box!.width / 2 - width / 2)).toBeLessThan(2);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      }
    }
  });

  test("shows request failures and refuses a stale rename", async ({ page }) => {
    failList = true;
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto("/thiep-cua-toi");
    await expect(page.locator(".invitation-dashboard [role=alert]")).toContainText("Không tải được");
    failList = false;
    await page.getByRole("button", { name: "Tải lại" }).click();
    await page.getByRole("button", { name: "Tùy chọn thiệp Thiệp của Mai" }).click();
    await page.getByRole("button", { name: "Đổi tên" }).click();
    rows[0].updated_at = "2026-12-11T00:00:00Z";
    await page.getByLabel("Tên thiệp", { exact: true }).fill("Tên cũ");
    await page.getByRole("button", { name: "Lưu tên" }).click();
    await expect(page.locator(".invitation-dashboard [role=alert]")).toContainText("đã thay đổi");
    expect(rows[0].title).toBe("Thiệp của Mai");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test("searches, sorts, filters expiry and uses saved covers safely", async ({ page }) => {
    const now = Date.now();
    const iso = (days: number) => new Date(now + days * 86400000).toISOString();
    const base = rows[0];
    rows = [
      { ...base, title: "An", created_at: iso(-5), updated_at: iso(-1), content: { images: { hero: "/images/couple.jpg" } } },
      { ...base, id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", title: "Bình", created_at: iso(-1), updated_at: iso(-2), status: "published", wedding_slug: "expired", content: { images: { hero: "https://invalid.example/photo.jpg" } } },
      rows[1],
    ];
    entitlements = [{ invitation_id: rows[1].id, owner_id: owner, source: "payment", package_id: "premium", status: "active", created_at: iso(-100), expires_at: iso(-1) }];
    await page.goto("/thiep-cua-toi");
    const cards = page.locator("article.invitation-card");
    await expect(cards).toHaveCount(2);
    await expect(cards.first().locator(".invitation-card-image img")).toHaveAttribute("src", /\/images\/couple\.jpg$/);
    await expect(cards.nth(1).locator(".invitation-card-image img")).toHaveCount(0);
    await page.getByLabel("Sắp xếp thiệp").selectOption("created");
    await expect(cards.first().getByRole("heading")).toHaveText("Bình");
    await page.getByLabel("Sắp xếp thiệp").selectOption("name");
    await expect(cards.first().getByRole("heading")).toHaveText("An");
    await page.getByLabel("Tìm theo tên thiệp").fill("bình");
    await expect(cards).toHaveCount(1);
    await page.getByLabel("Tìm theo tên thiệp").clear();
    await page.getByRole("button", { name: "Hết hạn", exact: true }).click();
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText("Bình");
    await page.getByRole("button", { name: "Đã xuất bản", exact: true }).click();
    await expect(cards).toHaveCount(0);
  });

  test("loads a locally saved cover without invalidating the stored image", async ({ page }) => {
    const key = "local-image:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    rows[0].content = { images: { hero: key } };
    await page.goto("/templates");
    await page.evaluate(async (id) => {
      const blob = await (await fetch("/images/couple.jpg")).blob();
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("hy-wedding-images", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("images");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const transaction = db.transaction("images", "readwrite");
          transaction.objectStore("images").put(blob, id);
          transaction.oncomplete = () => { db.close(); resolve(); };
          transaction.onerror = () => reject(transaction.error);
        };
      });
    }, key);
    await page.goto("/thiep-cua-toi");
    const image = page.locator(".invitation-card-image img");
    await expect(image).toHaveAttribute("src", /^blob:/);
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);
    await page.reload();
    await expect(page.locator(".invitation-card-image img")).toHaveAttribute("src", /^blob:/);
  });

  test("shows trusted paid, expired, pending, development and legacy lifecycle details", async ({ page }) => {
    const now = Date.now();
    const iso = (days: number) => new Date(now + days * 86400000).toISOString();
    const base = rows[0];
    rows = [
      { ...base, title: "Đang hoạt động", status: "published", wedding_slug: "active", published_at: iso(-10) },
      { ...base, id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", title: "Đã hết hạn", status: "published", wedding_slug: "expired", published_at: iso(-100) },
      { ...base, id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", title: "Đang chờ" },
      { ...base, id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", title: "Thiệp cũ", status: "published", wedding_slug: "legacy", published_at: iso(-100) },
      { ...base, id: "ffffffff-ffff-4fff-8fff-ffffffffffff", title: "Thiệp thử", status: "published", wedding_slug: "dev", published_at: iso(-10) },
      rows[1],
    ];
    entitlements = [
      { invitation_id: rows[0].id, owner_id: owner, source: "payment", package_id: "basic", status: "active", created_at: iso(-10), expires_at: iso(80) },
      { invitation_id: rows[1].id, owner_id: owner, source: "payment", package_id: "premium", status: "active", created_at: iso(-100), expires_at: iso(-1) },
      { invitation_id: rows[4].id, owner_id: owner, source: "development", package_id: "luxury", status: "active", created_at: iso(-10), expires_at: iso(80) },
      { invitation_id: rows[5].id, owner_id: other, source: "payment", package_id: "luxury", status: "active", created_at: iso(-10), expires_at: iso(80) },
    ];
    orders = [
      { invitation_id: rows[0].id, user_id: owner, plan_key: "basic", amount: 99000, status: "paid", fulfillment_status: "completed", paid_at: iso(-10), fulfilled_at: iso(-10) },
      { invitation_id: rows[1].id, user_id: owner, plan_key: "luxury", amount: 349000, status: "paid", fulfillment_status: "completed", paid_at: iso(-100), fulfilled_at: iso(-100) },
      { invitation_id: rows[2].id, user_id: owner, plan_key: "basic", amount: 99000, status: "pending", fulfillment_status: "pending", paid_at: null, fulfilled_at: null },
    ];
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto("/thiep-cua-toi");
    const card = (name: string) => page.locator("article.invitation-card").filter({ has: page.getByRole("heading", { name, exact: true }) });
    await expect(card("Đang hoạt động")).toContainText("Gói Basic");
    await expect(card("Đang hoạt động")).toContainText("99.000đ");
    await expect(card("Đang hoạt động").getByRole("progressbar")).toBeVisible();
    await expect(card("Đang hoạt động").getByRole("link", { name: "Xem thiệp đã xuất bản" })).toBeVisible();
    await card("Đang hoạt động").getByRole("button", { name: "Tùy chọn Đang hoạt động" }).click();
    await expect(card("Đang hoạt động").getByRole("button", { name: "Sao chép liên kết" })).toBeVisible();
    const qrDownload = page.waitForEvent("download");
    await card("Đang hoạt động").getByRole("button", { name: "Tải mã QR" }).click();
    expect((await qrDownload).suggestedFilename()).toBe("ma-qr-thiep.svg");
    await expect(card("Đã hết hạn")).toContainText("Gói Premium");
    await expect(card("Đã hết hạn")).toContainText("Không có dữ liệu");
    await expect(card("Đã hết hạn").getByRole("link", { name: "Chỉnh sửa" })).toHaveAttribute("href", `/editor/cloud/${rows[1].id}`);
    await expect(card("Đã hết hạn").getByRole("link", { name: "Xem thiệp đã xuất bản" })).toHaveCount(0);
    await expect(card("Đã hết hạn").getByRole("button", { name: "Sao chép liên kết" })).toHaveCount(0);
    await expect(card("Đang chờ")).toContainText("Chờ thanh toán");
    await expect(card("Thiệp cũ")).toContainText("Thiệp xuất bản trước đây");
    await expect(card("Thiệp thử")).toContainText("Xuất bản thử nghiệm");
    await expect(page.getByText("Thiệp riêng")).toHaveCount(0);
    expect(lifecycleFilters).toContain(`eq.${owner}`);
    expect(lifecycleFilters.every((filter) => filter === `eq.${owner}`)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test("uses three, two and one columns without clipping the menu", async ({ page }) => {
    const base = rows[0];
    rows = Array.from({ length: 4 }, (_, index) => ({ ...base, id: `${"abcdef"[index].repeat(8)}-${"abcdef"[index].repeat(4)}-4aaa-8aaa-aaaaaaaaaaaa`, title: `Thiệp ${index}` }));
    await page.goto("/thiep-cua-toi");
    const grid = page.locator(".invitation-dashboard-grid");
    await expect(grid.locator("article")).toHaveCount(4);
    for (const [width, columns] of [[1600, 3], [1200, 2], [800, 2], [320, 1]] as const) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(() => grid.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length)).toBe(columns);
      await page.getByRole("button", { name: "Tùy chọn thiệp Thiệp 0" }).click();
      const menu = page.locator(".invitation-menu");
      await expect(menu.getByRole("button", { name: "Đổi tên" })).toBeVisible();
      expect(await menu.evaluate((element) => { const rect = element.getBoundingClientRect(); return rect.left >= 0 && rect.right <= innerWidth; })).toBe(true);
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  });

  test("shares navigation, highlights the current page and closes the mobile drawer", async ({ page }) => {
    await page.route("**/api/admin/session", (route) => route.fulfill({ json: { authorized: true } }));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/thiep-cua-toi");
    const sidebar = page.locator(".account-sidebar");
    await expect(sidebar).toContainText("mai@example.test");
    await expect(sidebar.getByRole("link", { name: "Thiệp của tôi" })).toHaveAttribute("aria-current", "page");
    await expect(sidebar.getByRole("link", { name: "Trang quản trị" })).toBeVisible();
    await sidebar.getByRole("link", { name: "Thông tin tài khoản" }).click();
    await expect(page.getByRole("heading", { name: "Tài khoản", exact: true })).toBeVisible();
    await expect(page.locator(".account-sidebar").getByRole("link", { name: "Thông tin tài khoản" })).toHaveAttribute("aria-current", "page");
    await page.route("**/api/payment-history?*", (route) => route.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 10, verifiedAmount: 0, verifiedCount: 0 } }));
    await page.locator(".account-sidebar:visible").getByRole("link", { name: "Lịch sử thanh toán" }).click();
    await expect(page.getByRole("heading", { name: "Lịch sử thanh toán", exact: true })).toBeVisible();
    await expect(page.locator(".account-sidebar:visible").getByRole("link", { name: "Lịch sử thanh toán" })).toHaveAttribute("aria-current", "page");
    await page.setViewportSize({ width: 390, height: 800 });
    await page.getByRole("button", { name: "Menu tài khoản", exact: true }).click();
    const drawer = page.getByRole("dialog", { name: "Menu tài khoản" });
    await expect(drawer).toBeVisible();
    await drawer.getByRole("link", { name: "Thiệp của tôi" }).click();
    await expect(drawer).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Thiệp của tôi" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.goto("/templates");
    await expect(page.locator(".account-layout")).toHaveCount(0);
  });

  test("hides administrator link without authorization and signs out", async ({ page }) => {
    await page.route("**/api/admin/session", (route) => route.fulfill({ status: 403, json: { authorized: false } }));
    await page.goto("/thiep-cua-toi");
    const sidebar = page.locator(".account-sidebar");
    await expect(sidebar.getByRole("link", { name: "Trang quản trị" })).toHaveCount(0);
    await sidebar.getByRole("button", { name: "Đăng xuất" }).click();
    await expect(page).toHaveURL("/");
  });

  test("fails closed when lifecycle information cannot be fetched", async ({ page }) => {
    rows[0] = { ...rows[0], status: "published", wedding_slug: "test", published_at: "2026-12-09T00:00:00Z" };
    await page.route("**/api/invitations/lifecycle", (route) => route.fulfill({ status: 503, body: "{}" }));
    await page.goto("/thiep-cua-toi");
    await expect(page.locator(".invitation-dashboard [role=alert]")).toContainText("Không tải được thông tin");
    await expect(page.getByRole("link", { name: "Xem thiệp đã xuất bản" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Chỉnh sửa" })).toHaveCount(0);
  });

  test("lifecycle endpoint authenticates and ignores supplied owner identifiers", async ({ page, context }) => {
    const response = await page.request.get(`/api/invitations/lifecycle?ownerId=${other}`);
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toContain("no-store");
    const body = await response.json();
    expect(body.invitations.map((item: { invitationId: string }) => item.invitationId)).toEqual([rows[0].id]);
    expect(lifecycleFilters.every((filter) => filter === `eq.${owner}`)).toBe(true);
    await context.clearCookies();
    const unauthorized = await page.request.get("/api/invitations/lifecycle");
    expect(unauthorized.status()).toBe(401);
  });
});
