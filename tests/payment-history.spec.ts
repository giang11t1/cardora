import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";

const mockUrl = "http://127.0.0.1:3197";
const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const invitation = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const otherInvitation = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const publication = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const sibling = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const user = { id: owner, aud: "authenticated", role: "authenticated", email: "mai@example.test", user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: owner, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.signature`;
const session = { access_token: token, refresh_token: "mock-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: "bearer", user };

test.describe("customer payment history", () => {
  test.skip(process.env.NEXT_PUBLIC_SUPABASE_URL !== mockUrl, "Requires local mock Supabase configuration.");
  let server: Server;
  let fail = false;
  let invitationStatus = "published";
  let cover: string | null = "/images/couple.jpg";
  let publicationExpiry = "2099-02-01T00:00:00Z";
  let names: { groomName: string; brideName: string } | undefined;
  const orders = Array.from({ length: 12 }, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    publication_id: index === 1 ? publication : null as string | null,
    wedding_slug: index === 1 ? "mai-wedding" : `wedding-${index}`,
    user_id: owner, invitation_id: invitation, provider_order_code: 1000 + index,
    plan_key: index === 1 ? "premium" : "basic", amount: index === 1 ? 199000 : 99000,
    created_at: `2026-01-${String(index + 1).padStart(2, "0")}T00:00:00Z`,
    paid_at: index < 2 ? "2026-02-01T00:00:00Z" : null,
    status: index < 2 ? "paid" : index === 2 ? "cancelled" : index === 3 ? "expired" : index === 4 ? "failed" : "pending",
    fulfillment_status: index === 0 ? "failed" : index === 1 ? "completed" : "pending",
    checkout_url: "secret-checkout", raw_payload: "secret-webhook",
  }));
  const foreign = { ...orders[0], user_id: other, invitation_id: otherInvitation, provider_order_code: 9999 };
  let filters: string[] = [];
  test.beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader("Access-Control-Allow-Origin", "*");
      response.setHeader("Access-Control-Allow-Headers", "*");
      response.setHeader("Content-Type", "application/json");
      if (request.method === "OPTIONS") { response.writeHead(204).end(); return; }
      if (request.url?.startsWith("/auth/v1/user")) { response.end(JSON.stringify(user)); return; }
      const url = new URL(request.url ?? "/", mockUrl);
      if (url.pathname === "/rest/v1/payment_orders") {
        if (fail) { response.writeHead(503).end('{"message":"offline"}'); return; }
        const ownerFilter = url.searchParams.get("user_id");
        filters.push(ownerFilter ?? "");
        const filtered = [...orders, foreign].filter((item) => ownerFilter === `eq.${item.user_id}`).reverse();
        const offset = Number(url.searchParams.get("offset") ?? 0);
        const limit = Number(url.searchParams.get("limit") ?? 500);
        response.end(JSON.stringify(filtered.slice(offset, offset + limit)));
        return;
      }
      if (url.pathname === "/rest/v1/invitations") {
        const ownerFilter = url.searchParams.get("owner_id");
        filters.push(ownerFilter ?? "");
        const rows = [{ id: invitation, title: "Thiệp Mai", owner_id: owner, template_id: "hy-su", status: invitationStatus, content: { images: cover ? { hero: cover } : {}, draft: names, secret: "secret-image-data" }, theme_configuration: {} }, { id: otherInvitation, title: "Thiệp riêng", owner_id: other }];
        response.end(JSON.stringify(rows.filter((item) => ownerFilter === `eq.${item.owner_id}`)));
        return;
      }
      if (url.pathname === "/rest/v1/invitation_publications") {
        const ownerFilter = url.searchParams.get("owner_id");
        filters.push(ownerFilter ?? "");
        const rows = [publication, sibling].map((id, index) => ({
          id, invitation_id: invitation, owner_id: owner, slug: index ? "sibling-wedding" : "mai-wedding",
          legacy: false, status: "published", template_id: "hy-su", published_at: "2026-02-01T00:00:00Z",
          expires_at: index ? "2099-02-01T00:00:00Z" : publicationExpiry,
          published_snapshot: { title: index ? "Sibling title" : "Thiệp Mai", content: { images: cover ? { hero: cover } : {}, draft: names }, theme_configuration: {} },
        }));
        const ids = url.searchParams.get("id") ?? "";
        response.end(JSON.stringify(rows.filter((item) => ownerFilter === `eq.${item.owner_id}` && ids.includes(item.id))));
        return;
      }
      if (url.pathname === "/rest/v1/invitation_publication_entitlements") {
        const ownerFilter = url.searchParams.get("owner_id");
        filters.push(ownerFilter ?? "");
        response.end(JSON.stringify(ownerFilter === `eq.${owner}` ? [publication, sibling].map((id) => ({
          invitation_id: invitation, publication_id: id, status: "active", expires_at: "2099-02-01T00:00:00Z", source: "payment",
        })) : []));
        return;
      }
      response.writeHead(404).end("{}");
    });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(3197, "127.0.0.1", resolve); });
  });
  test.afterAll(async () => { if (server) await new Promise<void>((resolve) => server.close(() => resolve())); });
  test.beforeEach(async ({ context, baseURL }) => {
    fail = false; filters = []; invitationStatus = "published"; cover = "/images/couple.jpg"; publicationExpiry = "2099-02-01T00:00:00Z"; names = undefined;
    await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: baseURL }]);
  });

  test("payment details use saved couple names while retaining title search", async ({ page }) => {
    names = { groomName: "Đình Quân", brideName: "Ngọc Anh" };
    await page.goto("/lich-su-thanh-toan");
    await page.getByLabel("Tìm mã đơn hoặc tên thiệp").fill("Thiệp Mai");
    await page.getByRole("button", { name: "Tìm kiếm" }).click();
    await expect(page.locator(".payment-history-row").first()).toContainText("Đình Quân & Ngọc Anh");
    await page.getByRole("button", { name: "Chi tiết giao dịch 1011" }).click();
    await expect(page.getByRole("dialog")).toContainText("Đình Quân & Ngọc Anh");
  });

  test("pending payment offers a link back to its source editor", async ({ page }) => {
    invitationStatus = "draft";
    await page.goto("/lich-su-thanh-toan");
    await page.getByRole("button", { name: "Chi tiết giao dịch 1011" }).click();
    await expect(page.getByRole("dialog").getByRole("link", { name: "Tiếp tục thanh toán" }))
      .toHaveAttribute("href", `/editor/cloud/${invitation}?publish=1`);
  });

  test("owner-only endpoint returns a minimal DTO and totals across pages", async ({ page, context }) => {
    const response = await page.request.get(`/api/payment-history?owner=${other}&page=2`);
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toContain("no-store");
    const body = await response.json();
    expect(body.total).toBe(12);
    expect(body.items).toHaveLength(2);
    expect(body.verifiedCount).toBe(2);
    expect(body.verifiedAmount).toBe(298000);
    expect(JSON.stringify(body)).not.toContain("secret");
    expect(JSON.stringify(body)).not.toContain("Thiệp riêng");
    expect(filters.length).toBeGreaterThan(0);
    expect(filters.every((filter) => filter === `eq.${owner}`)).toBe(true);
    expect((await page.request.get("/api/payment-history?status=unknown")).status()).toBe(400);
    await context.clearCookies();
    expect((await page.request.get("/api/payment-history")).status()).toBe(401);
  });

  test("resolves each order through its own publication, never the source draft or a sibling", async ({ page }) => {
    const original = { ...orders[0] };
    try {
      invitationStatus = "draft";
      Object.assign(orders[0], { publication_id: sibling, wedding_slug: "sibling-wedding", plan_key: "luxury", fulfillment_status: "completed" });
      const body = await (await page.request.get("/api/payment-history?status=paid")).json();
      const first = body.items.find((item: { orderCode: number }) => item.orderCode === 1000);
      const second = body.items.find((item: { orderCode: number }) => item.orderCode === 1001);
      expect(first).toMatchObject({ plan: "luxury", invitationTitle: "Sibling title", publicationStatus: "published", publicPath: "/w/sibling-wedding" });
      expect(second).toMatchObject({ plan: "premium", invitationTitle: "Thiệp Mai", publicationStatus: "published", publicPath: "/w/mai-wedding" });
      orders[0].wedding_slug = "wrong-slug";
      const mismatch = await (await page.request.get("/api/payment-history?status=paid")).json();
      expect(mismatch.items.find((item: { orderCode: number }) => item.orderCode === 1000))
        .toMatchObject({ publicationStatus: "unknown", publicPath: null });
      publicationExpiry = "2020-02-01T00:00:00Z";
      const expired = await (await page.request.get("/api/payment-history?status=paid")).json();
      expect(expired.items.find((item: { orderCode: number }) => item.orderCode === 1001))
        .toMatchObject({ publicationStatus: "expired", publicPath: null });
    } finally { Object.assign(orders[0], original); }
  });

  test("searches, filters, paginates, and distinguishes payment from publication", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto("/lich-su-thanh-toan");
    await expect(page.getByText("298.000đ")).toBeVisible();
    await expect(page.getByText("Giao dịch đã thanh toán")).toBeVisible();
    await expect(page.getByText("Trang 1 / 2")).toBeVisible();
    await page.getByRole("button", { name: "Trang sau" }).click();
    await expect(page.getByText("Trang 2 / 2")).toBeVisible();
    await page.getByRole("button", { name: "Chi tiết giao dịch 1000" }).click();
    const dialog = page.getByRole("dialog", { name: "Chi tiết giao dịch" });
    await expect(dialog).toContainText("Đã thanh toán");
    await expect(dialog).toContainText("Xuất bản thất bại");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await page.getByLabel("Trạng thái thanh toán").selectOption("paid");
    await expect(page.getByText("Trang 1 / 1")).toBeVisible();
    await expect(page.locator(".payment-history-row")).toHaveCount(2);
    await page.getByLabel("Tìm mã đơn hoặc tên thiệp").fill("1001");
    await page.getByRole("button", { name: "Tìm kiếm" }).click();
    await expect(page.locator(".payment-history-row")).toHaveCount(1);
    await expect(page.locator(".payment-history-row")).toContainText("Đã xuất bản");
    await page.getByLabel("Tìm mã đơn hoặc tên thiệp").fill("không có");
    await page.getByRole("button", { name: "Tìm kiếm" }).click();
    await expect(page.getByText("Không có giao dịch phù hợp")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test("shows an error and recovers after retry", async ({ page }) => {
    fail = true;
    await page.goto("/lich-su-thanh-toan");
    await expect(page.locator("main [role=alert]")).toContainText("Không tải được lịch sử");
    fail = false;
    await page.getByRole("button", { name: "Thử lại" }).click();
    await expect(page.getByText("298.000đ")).toBeVisible();
  });

  test("centers details, locks scrolling, copies the order and closes from the backdrop", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/lich-su-thanh-toan");
    await page.getByLabel("Tìm mã đơn hoặc tên thiệp").fill("1001");
    await page.getByRole("button", { name: "Tìm kiếm" }).click();
    await page.getByRole("button", { name: "Chi tiết giao dịch 1001" }).click();
    const dialog = page.getByRole("dialog", { name: "Chi tiết giao dịch" });
    const rect = await dialog.boundingBox();
    expect(rect).not.toBeNull();
    expect(Math.abs(rect!.x + rect!.width / 2 - 720)).toBeLessThan(2);
    expect(Math.abs(rect!.y + rect!.height / 2 - 450)).toBeLessThan(2);
    expect(rect!.width).toBeLessThanOrEqual(760);
    await expect(page.locator("body")).toHaveCSS("overflow", "hidden");
    await expect(dialog.getByRole("img", { name: "Ảnh bìa Thiệp Mai" })).toHaveAttribute("src", /\/images\/couple\.jpg$/);
    await expect(dialog.locator(".payment-details-status.is-success")).toHaveCount(2);
    await dialog.getByRole("button", { name: "Sao chép mã đơn thanh toán" }).click();
    await expect(dialog.getByRole("status")).toHaveText("Đã sao chép mã đơn.");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("1001");
    await page.mouse.click(5, 5);
    await expect(dialog).toHaveCount(0);
    await expect(page.locator("body")).not.toHaveCSS("overflow", "hidden");
    await page.setViewportSize({ width: 320, height: 600 });
    await page.getByRole("button", { name: "Chi tiết giao dịch 1001" }).click();
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((element) => { const rect = element.getBoundingClientRect(); return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight && element.scrollHeight > element.clientHeight; })).toBe(true);
    await dialog.getByRole("button", { name: "Đóng" }).click();
    await expect(dialog).toHaveCount(0);
  });

  test("shows payment and publication status independently", async ({ page }) => {
    await page.goto("/lich-su-thanh-toan");
    for (const [code, payment, tone, publication] of [
      ["1000", "Đã thanh toán", "success", "Xuất bản thất bại"],
      ["1001", "Đã thanh toán", "success", "Đã xuất bản"],
      ["1002", "Đã hủy", "error", "Chờ thanh toán"],
      ["1003", "Đã hết hạn", "error", "Chờ thanh toán"],
      ["1004", "Thanh toán thất bại", "error", "Chờ thanh toán"],
      ["1005", "Chờ thanh toán", "pending", "Chờ thanh toán"],
    ]) {
      await page.getByLabel("Tìm mã đơn hoặc tên thiệp").fill(code);
      await page.getByRole("button", { name: "Tìm kiếm" }).click();
      await page.getByRole("button", { name: `Chi tiết giao dịch ${code}` }).click();
      const dialog = page.getByRole("dialog", { name: "Chi tiết giao dịch" });
      await expect(dialog.locator(`.payment-details-status.is-${tone}`).filter({ hasText: payment })).toBeVisible();
      await expect(dialog).toContainText(publication);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    }
  });

  test("uses the linked publication even when its source invitation is a draft", async ({ page }) => {
    invitationStatus = "draft";
    cover = "https://invalid.example/photo.jpg";
    await page.goto("/lich-su-thanh-toan");
    await page.getByLabel("Tìm mã đơn hoặc tên thiệp").fill("1001");
    await page.getByRole("button", { name: "Tìm kiếm" }).click();
    await page.getByRole("button", { name: "Chi tiết giao dịch 1001" }).click();
    const dialog = page.getByRole("dialog", { name: "Chi tiết giao dịch" });
    await expect(dialog.getByRole("img", { name: "Ảnh bìa Thiệp Mai" })).toHaveAttribute("src", /\/images\/flowers\.jpg$/);
    await expect(dialog.locator(".payment-details-status.is-success")).toHaveCount(2);
    await expect(dialog.getByRole("link", { name: "Xem thiệp" })).toHaveAttribute("href", "/w/mai-wedding");
  });

  test("shows publication details in English on mobile", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => localStorage.setItem("cardora:application-locale", "en"));
    await page.goto("/lich-su-thanh-toan");
    await page.getByLabel("Search order ID or invitation name").fill("1001");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await page.getByRole("button", { name: "Transaction details 1001" }).click();
    const dialog = page.getByRole("dialog", { name: "Transaction details" });
    await expect(dialog).toContainText("Paid");
    await expect(dialog).toContainText("Published");
    await expect(dialog).toContainText("/w/mai-wedding");
    await expect(dialog.getByRole("link", { name: "View invitation" })).toHaveAttribute("href", "/w/mai-wedding");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test("failed fulfillment retries the same order without starting a new checkout", async ({ page }) => {
    let orderId = "";
    let createdCheckout = false;
    await page.route("**/api/payments/status", async (route) => {
      orderId = route.request().postDataJSON().orderId;
      await route.fulfill({ status: 409, contentType: "application/json", body: "{}" });
    });
    await page.route("**/api/payments/create", async (route) => { createdCheckout = true; await route.abort(); });
    await page.goto("/lich-su-thanh-toan");
    await page.getByLabel("Tìm mã đơn hoặc tên thiệp").fill("1000");
    await page.getByRole("button", { name: "Tìm kiếm" }).click();
    await page.getByRole("button", { name: "Chi tiết giao dịch 1000" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Thử xuất bản lại" }).click();
    await expect(dialog.getByRole("alert")).toContainText("Không tạo đơn thanh toán mới");
    expect(orderId).toBe(orders[0].id);
    expect(createdCheckout).toBe(false);
  });

  test("includes orders beyond the database response batch in totals", async ({ page }) => {
    const originalLength = orders.length;
    for (let index = 0; index < 501; index++) orders.push({ ...orders[0], provider_order_code: 2000 + index });
    try {
      const response = await page.request.get("/api/payment-history?status=cancelled");
      const body = await response.json();
      expect(response.status()).toBe(200);
      expect(body.total).toBe(1);
      expect(body.verifiedCount).toBe(503);
      expect(body.verifiedAmount).toBe(298000 + 501 * 99000);
    } finally { orders.splice(originalLength); }
  });
});
