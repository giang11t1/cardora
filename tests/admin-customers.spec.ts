import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";

const mockUrl = "http://127.0.0.1:3197";
const id = "11111111-1111-4111-8111-111111111111";
const otherId = "22222222-2222-4222-8222-222222222222";
const user = { id, aud: "authenticated", role: "authenticated", email: "mai@example.test", user_metadata: { display_name: "Mai", secret: "metadata-secret" }, app_metadata: {}, created_at: "2026-12-01T00:00:00Z", last_sign_in_at: "2026-12-02T00:00:00Z" };
const other = { ...user, id: otherId, email: "khac@example.test", user_metadata: { display_name: "Khác" } };
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: id, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.signature`;
const session = { access_token: token, refresh_token: "mock", expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: "bearer", user };
let server: Server;
let admin = true;
let columns: string[] = [];
test.skip(process.env.NEXT_PUBLIC_SUPABASE_URL !== mockUrl, "Requires local mock Supabase.");
test.beforeAll(async () => {
  server = createServer((request, response) => {
    response.setHeader("Content-Type", "application/json");
    const url = new URL(request.url ?? "/", mockUrl);
    if (url.pathname === "/auth/v1/user") response.end(JSON.stringify(user));
    else if (url.pathname === "/rest/v1/rpc/is_cardora_admin") response.end(JSON.stringify(admin));
    else if (url.pathname === "/auth/v1/admin/users") response.end(JSON.stringify({ users: [user, other] }));
    else if (url.pathname === `/auth/v1/admin/users/${id}`) response.end(JSON.stringify(user));
    else if (url.pathname === "/rest/v1/invitations") {
      columns.push(url.searchParams.get("select") ?? "");
      response.end(JSON.stringify([{ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", owner_id: id, title: "Thiệp Mai", status: "published", content: "private-secret" }]));
    } else if (url.pathname === "/rest/v1/payment_orders") {
      columns.push(url.searchParams.get("select") ?? "");
      response.end(JSON.stringify([{ user_id: id, provider_order_code: 123, plan_key: "basic", amount: 99000, status: "paid", fulfillment_status: "completed", paid_at: "2026-12-02T00:00:00Z", checkout_url: "payment-secret" }]));
    } else if (url.pathname === "/rest/v1/invitation_publication_entitlements") {
      response.end(JSON.stringify([{ owner_id: id, invitation_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", package_id: "basic", status: "active", expires_at: "2027-01-01T00:00:00Z" }]));
    } else response.writeHead(404).end("{}");
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(3197, "127.0.0.1", resolve); });
});
test.afterAll(async () => { if (server) await new Promise<void>((resolve) => server.close(() => resolve())); });
test.beforeEach(async ({ context, baseURL }) => {
  admin = true; columns = [];
  await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: baseURL }]);
});

test("authorized server filters customers and returns only safe detail fields", async ({ page, context }) => {
  const response = await page.request.get("/api/admin/customers?q=mai&status=paid&from=2026-12-01&to=2026-12-01");
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  const body = await response.json();
  expect(body.total).toBe(1);
  expect(body.summary.paid).toBe(1);
  expect(body.items[0].paidAmount).toBe(99000);
  const unpaid = await (await page.request.get("/api/admin/customers?status=unpaid")).json();
  expect(unpaid.items.map((item: { email: string }) => item.email)).toEqual(["khac@example.test"]);
  const second = await (await page.request.get("/api/admin/customers?page=2")).json();
  expect(second.total).toBe(2);
  expect(second.items).toEqual([]);
  expect(columns).toContain("id,owner_id,title,status");
  const detail = await page.request.get(`/api/admin/customers/${id}`);
  const text = await detail.text();
  expect(detail.status()).toBe(200);
  expect(text).toContain("Thiệp Mai");
  expect(text).not.toContain("secret");
  expect((await page.request.get("/api/admin/customers?from=2026-02-30")).status()).toBe(400);
  admin = false;
  expect((await page.request.get("/api/admin/customers")).status()).toBe(403);
  expect((await page.request.get(`/api/admin/customers/${id}`)).status()).toBe(403);
  await context.clearCookies();
  expect((await page.request.get("/api/admin/customers")).status()).toBe(401);
});

test("customer list retries after a server error", async ({ page }) => {
  let fails = true;
  await page.route("**/api/admin/customers?**", (route) => fails
    ? route.fulfill({ status: 503, json: { error: "Không tải được khách hàng." } })
    : route.continue());
  await page.goto("/admin/khach-hang");
  await expect(page.locator("main [role=alert]")).toContainText("Không tải được");
  fails = false;
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.getByRole("row").filter({ hasText: "mai@example.test" })).toBeVisible();
});

test("mobile customer table and detail drawer", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/admin/khach-hang");
  await expect(page.getByRole("row").filter({ hasText: "mai@example.test" })).toContainText("99.000đ");
  await page.getByRole("button", { name: "Chi tiết khách hàng mai@example.test" }).click();
  const dialog = page.getByRole("dialog", { name: "Chi tiết khách hàng" });
  await expect(dialog).toContainText("Thiệp Mai");
  await expect(dialog).toContainText("Mã 123");
  await expect(dialog).toContainText("Quyền xuất bản trả phí");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.getByLabel("Tên hoặc email").fill("không tìm thấy");
  await page.getByRole("button", { name: "Áp dụng" }).click();
  await expect(page.getByText("Không có khách hàng phù hợp.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
