import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";

const mockUrl = "http://127.0.0.1:3197";
const user = { id: "11111111-1111-4111-8111-111111111111", aud: "authenticated", role: "authenticated", email: "admin@example.test", user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.signature`;
const session = { access_token: token, refresh_token: "mock", expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: "bearer", user };
const row = { user_id: user.id, invitation_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", provider_order_code: 123, provider_payment_link_id: "secret-link", plan_key: "basic", amount: 99000, status: "paid", fulfillment_status: "failed", created_at: "2026-12-01T00:00:00Z", paid_at: "2026-12-02T00:00:00Z", fulfilled_at: null, deleted_at: null, checkout_url: "provider-secret" };
let server: Server;
let isAdmin = true;
let lastQuery = "";
let requestedColumns = "";
test.skip(process.env.NEXT_PUBLIC_SUPABASE_URL !== mockUrl, "Requires local mock Supabase.");
test.beforeAll(async () => {
  server = createServer((request, response) => {
    response.setHeader("Content-Type", "application/json");
    const url = new URL(request.url ?? "/", mockUrl);
    if (url.pathname === "/auth/v1/user") response.end(JSON.stringify(user));
    else if (url.pathname === "/rest/v1/rpc/is_cardora_admin") response.end(JSON.stringify(isAdmin));
    else if (url.pathname === `/auth/v1/admin/users/${user.id}`) response.end(JSON.stringify(user));
    else if (url.pathname === "/auth/v1/admin/users") response.end(JSON.stringify({ users: [user] }));
    else if (url.pathname === "/rest/v1/payment_orders") {
      response.setHeader("Content-Range", "0-0/1");
      if (request.method === "HEAD") response.end();
      else { lastQuery = url.search; response.end(JSON.stringify([row])); }
    } else if (url.pathname === "/rest/v1/invitations") {
      requestedColumns = url.searchParams.get("select") ?? "";
      response.end(JSON.stringify([{ id: row.invitation_id, title: "Thiệp Mai", content: "private" }]));
    } else response.writeHead(404).end("{}");
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(3197, "127.0.0.1", resolve); });
});
test.afterAll(async () => { if (server) await new Promise<void>((resolve) => server.close(() => resolve())); });
test.beforeEach(async ({ context, baseURL }) => {
  isAdmin = true; lastQuery = ""; requestedColumns = "";
  await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: baseURL }]);
});

test("server filters, paginates, authorizes and exposes only safe transaction fields", async ({ page, context }) => {
  const response = await page.request.get("/api/admin/payments?q=admin%40example.test&status=paid&fulfillment=failed&plan=basic&from=2026-12-01&to=2026-12-31&page=2");
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  const body = await response.json();
  expect(body.items[0].invitation).toBe("Thiệp Mai");
  expect(JSON.stringify(body)).not.toContain("private");
  expect(JSON.stringify(body)).not.toContain("provider-secret");
  expect(JSON.stringify(body)).not.toContain("secret-link");
  expect(requestedColumns).toBe("id,title");
  const query = new URLSearchParams(lastQuery);
  expect(query.get("status")).toBe("eq.paid");
  expect(query.get("fulfillment_status")).toBe("eq.failed");
  expect(query.get("plan_key")).toBe("eq.basic");
  expect(query.get("offset")).toBe("10");
  expect(query.get("deleted_at")).toBe("is.null");
  expect(query.get("or")).toContain(user.id);
  expect(query.getAll("created_at")).toEqual(["gte.2026-11-30T17:00:00.000Z", "lt.2026-12-31T17:00:00.000Z"]);
  expect((await page.request.get("/api/admin/payments?archived=archived")).status()).toBe(200);
  expect(new URLSearchParams(lastQuery).get("deleted_at")).toBe("not.is.null");
  expect((await page.request.get("/api/admin/payments?from=2026-02-30")).status()).toBe(400);
  isAdmin = false;
  expect((await page.request.get("/api/admin/payments")).status()).toBe(403);
  expect((await page.request.post("/api/admin/payments/archive", { data: { codes: [123] } })).status()).toBe(403);
  expect((await page.request.post("/api/admin/payments/123/archive", { data: {} })).status()).toBe(403);
  await context.clearCookies();
  expect((await page.request.get("/api/admin/payments")).status()).toBe(401);
  expect((await page.request.post("/api/admin/payments/archive", { data: { codes: [123] } })).status()).toBe(401);
  expect((await page.request.post("/api/admin/payments/123/archive", { data: {} })).status()).toBe(401);
});

test("single archive requires confirmation, displays errors and refreshes", async ({ page }) => {
  const item = { code: 123, customer: "admin@example.test", invitation: "Thiệp Mai", plan: "basic", amount: 99000,
    status: "cancelled", fulfillment: "pending", createdAt: "2026-12-01T00:00:00Z", paidAt: null, archived: false, archiveCandidate: true };
  let items = [item, { ...item, code: 124 }], fail = true, calls = 0;
  await page.route("**/api/admin/payments?**", (route) => route.fulfill({ json: { items, total: items.length, page: 1, summary: { total: items.length, paid: 0, pending: 0, cancelled: items.length, expired: 0, awaiting: 0 } } }));
  await page.route("**/api/admin/payments/**/archive", async (route) => {
    calls++;
    if (fail) { fail = false; await route.fulfill({ status: 409, json: { error: "Không thể lưu trữ." } }); }
    else { items = items.filter((value) => value.code !== 123); await route.fulfill({ json: { archived: 1 } }); }
  });

  await page.route("**/api/admin/payments/archive", async (route) => {
    calls++;
    const body = route.request().postDataJSON();
    expect(body.codes).toEqual([124]);
    items = [];
    await route.fulfill({ json: { archived: 1 } });
  });
  await page.goto("/admin/thanh-toan");
  await page.getByRole("button", { name: "Lưu trữ thanh toán 123" }).click();
  const dialog = page.getByRole("dialog", { name: "Lưu trữ thanh toán?" });
  await expect(dialog).toContainText("nhà cung cấp");
  expect(calls).toBe(0);
  await dialog.getByRole("button", { name: "Xác nhận lưu trữ" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Không thể lưu trữ");
  await dialog.getByRole("button", { name: "Xác nhận lưu trữ" }).click();
  await expect(page.getByText("Đã lưu trữ 1 thanh toán.")).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "123" })).toHaveCount(0);
  await page.getByLabel("Chọn tất cả đơn có thể lưu trữ trên trang").check();
  await page.getByRole("button", { name: "Lưu trữ 1 đơn đã chọn" }).click();
  // One selected item uses the single-order endpoint.
  await page.getByRole("dialog", { name: "Lưu trữ thanh toán?" }).getByRole("button", { name: "Hủy" }).click();
  await page.getByLabel("Chọn tất cả đơn có thể lưu trữ trên trang").uncheck();
  expect(calls).toBe(2);
});

test("archiving the final row on a page returns to the preceding page", async ({ page }) => {
  const item = { code: 123, customer: "admin@example.test", invitation: "Thiệp Mai", plan: "basic", amount: 99000,
    status: "cancelled", fulfillment: "pending", createdAt: "2026-12-01T00:00:00Z", paidAt: null, archived: false, archiveCandidate: true };
  let removed = false;
  await page.route("**/api/admin/payments?**", (route) => {
    const pageNumber = Number(new URL(route.request().url()).searchParams.get("page"));
    const total = removed ? 10 : 11;
    return route.fulfill({ json: { items: pageNumber === 2 ? (removed ? [] : [item]) : Array.from({ length: 10 }, (_, n) => ({ ...item, code: 200 + n })), total, page: pageNumber, summary: { total, paid: 0, pending: 0, cancelled: total, expired: 0, awaiting: 0 } } });
  });
  await page.route("**/api/admin/payments/123/archive", (route) => { removed = true; return route.fulfill({ json: { archived: 1 } }); });
  await page.goto("/admin/thanh-toan");
  await page.getByRole("button", { name: "Trang sau" }).click();
  await expect(page.getByText("Trang 2 / 2")).toBeVisible();
  await page.getByRole("button", { name: "Lưu trữ thanh toán 123" }).click();
  await page.getByRole("dialog", { name: "Lưu trữ thanh toán?" }).getByRole("button", { name: "Xác nhận lưu trữ" }).click();
  await expect(page.getByText("Trang 1 / 1")).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "200" })).toBeVisible();
});

test("bulk selection archives only eligible current-page rows", async ({ page }) => {
  const item = { code: 123, customer: "admin@example.test", invitation: "Thiệp Mai", plan: "basic", amount: 99000,
    status: "cancelled", fulfillment: "pending", createdAt: "2026-12-01T00:00:00Z", paidAt: null, archived: false, archiveCandidate: true };
  let items = [item, { ...item, code: 124 }, { ...item, code: 125, status: "paid", paidAt: "2026-12-02T00:00:00Z", archiveCandidate: false }];
  await page.route("**/api/admin/payments?**", (route) => route.fulfill({ json: { items, total: items.length, page: 1, summary: { total: items.length, paid: 1, pending: 0, cancelled: 2, expired: 0, awaiting: 1 } } }));
  await page.route("**/api/admin/payments/archive", async (route) => {
    expect(route.request().postDataJSON().codes).toEqual([123, 124]);
    items = items.filter((value) => value.code === 125);
    await route.fulfill({ json: { archived: 2 } });
  });
  await page.goto("/admin/thanh-toan");
  await page.getByLabel("Chọn tất cả đơn có thể lưu trữ trên trang").check();
  await expect(page.getByLabel("Chọn thanh toán 125")).toBeDisabled();
  await page.getByRole("button", { name: "Lưu trữ 2 đơn đã chọn" }).click();
  await page.getByRole("dialog", { name: "Lưu trữ thanh toán?" }).getByRole("button", { name: "Xác nhận lưu trữ" }).click();
  await expect(page.getByText("Đã lưu trữ 2 thanh toán.")).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "125" })).toBeVisible();
});

test("mobile ledger displays status, drawer and filters", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/admin/thanh-toan");
  await expect(page.getByRole("row").filter({ hasText: "Thiệp Mai" })).toContainText("Xuất bản thất bại");
  await page.getByRole("button", { name: "Chi tiết thanh toán 123" }).click();
  const dialog = page.getByRole("dialog", { name: "Chi tiết thanh toán" });
  await expect(dialog).toContainText("admin@example.test");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.getByLabel("Mã thanh toán hoặc email").fill("123");
  await page.getByRole("button", { name: "Áp dụng" }).click();
  await expect.poll(() => lastQuery).toContain("provider_order_code.eq.123");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("shows retry and empty states", async ({ page }) => {
  let fails = true;
  await page.route("**/api/admin/payments?**", (route) => fails
    ? route.fulfill({ status: 503, json: { error: "Không tải được thanh toán." } })
    : route.fulfill({ json: { items: [], total: 0, page: 1, summary: { total: 0, paid: 0, pending: 0, cancelled: 0, expired: 0, awaiting: 0 } } }));
  await page.goto("/admin/thanh-toan");
  await expect(page.locator("main [role=alert]")).toContainText("Không tải được");
  fails = false;
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.getByText("Không có thanh toán phù hợp.")).toBeVisible();
});
