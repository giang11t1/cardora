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
  let rows: { id: string; owner_id: string; title: string; template_id: string; status: string; updated_at: string; created_at?: string; content?: { images: Record<string, string> }; wedding_slug: string | null; published_at: string | null }[];
  let entitlements: Record<string, unknown>[];
  let orders: Record<string, unknown>[];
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
        response.end(JSON.stringify(records.filter((item) => filter === `eq.${item[isEntitlement ? "owner_id" : "user_id"]}`)));
        return;
      }
      if (!request.url?.startsWith("/rest/v1/invitations")) { response.writeHead(404).end("{}"); return; }
      const url = new URL(request.url, mockUrl);
      if (request.method === "GET") {
        if (failList) { response.writeHead(503).end('{"message":"offline"}'); return; }
        response.end(JSON.stringify(rows.filter((item) => item.owner_id === owner && url.searchParams.get("owner_id") === `eq.${owner}`)));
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
    lifecycleFilters = [];
    rows = [
      { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", owner_id: owner, title: "Thiệp của Mai", template_id: "hy-su", status: "draft", updated_at: "2026-12-09T00:00:00Z", wedding_slug: null, published_at: null },
      { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", owner_id: other, title: "Thiệp riêng", template_id: "hy-su", status: "published", updated_at: "2026-12-09T00:00:00Z", wedding_slug: "rieng", published_at: "2026-12-09T00:00:00Z" },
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
    await page.getByRole("button", { name: "Tùy chọn Thiệp của Mai" }).click();
    await page.getByRole("button", { name: "Đổi tên" }).click();
    await page.getByLabel("Tên thiệp", { exact: true }).fill("Thiệp mới");
    await page.getByRole("button", { name: "Lưu tên" }).click();
    await expect(page.getByRole("heading", { name: "Thiệp mới" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Thiệp mới" })).toBeVisible();
    await page.getByRole("button", { name: "Tùy chọn Thiệp mới" }).click();
    await page.getByRole("button", { name: "Xóa", exact: true }).click();
    await expect(page.getByText("Thao tác không thể hoàn tác", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "Xác nhận xóa" }).click();
    await expect(page.getByText("Chưa có thiệp trong mục này")).toBeVisible();
    expect(rows.map((item) => item.owner_id)).toEqual([other]);
  });

  test("shows request failures and refuses a stale rename", async ({ page }) => {
    failList = true;
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto("/thiep-cua-toi");
    await expect(page.locator(".invitation-dashboard [role=alert]")).toContainText("Không tải được");
    failList = false;
    await page.getByRole("button", { name: "Tải lại" }).click();
    await page.getByRole("button", { name: "Tùy chọn Thiệp của Mai" }).click();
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

  test("uses four, two and one columns without clipping the menu", async ({ page }) => {
    const base = rows[0];
    rows = Array.from({ length: 4 }, (_, index) => ({ ...base, id: `${"abcdef"[index].repeat(8)}-${"abcdef"[index].repeat(4)}-4aaa-8aaa-aaaaaaaaaaaa`, title: `Thiệp ${index}` }));
    await page.goto("/thiep-cua-toi");
    const grid = page.locator(".invitation-dashboard-grid");
    await expect(grid.locator("article")).toHaveCount(4);
    for (const [width, columns] of [[1600, 4], [1200, 3], [800, 2], [320, 1]] as const) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(() => grid.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length)).toBe(columns);
      await page.getByRole("button", { name: "Tùy chọn Thiệp 0" }).click();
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
    await expect(page.getByRole("link", { name: "Chỉnh sửa" })).toHaveAttribute("href", `/editor/cloud/${rows[0].id}`);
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
