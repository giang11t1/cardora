import { expect, test } from "@playwright/test";
import { createServer, type Server } from "node:http";

const mockUrl = "http://127.0.0.1:3197";
const user = { id: "11111111-1111-4111-8111-111111111111", aud: "authenticated", role: "authenticated", email: "admin@example.test", user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.signature`;
const session = { access_token: token, refresh_token: "mock", expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: "bearer", user };
let server: Server;
test.skip(process.env.NEXT_PUBLIC_SUPABASE_URL !== mockUrl, "Requires local mock Supabase.");
test.beforeAll(async () => {
  server = createServer((request, response) => {
    response.setHeader("Content-Type", "application/json");
    if (request.url?.startsWith("/auth/v1/user")) response.end(JSON.stringify(user));
    else if (request.url?.startsWith("/rest/v1/rpc/is_cardora_admin")) response.end("true");
    else if (request.url?.startsWith("/auth/v1/admin/users")) response.end(JSON.stringify({ users: [user] }));
    else if (request.url?.startsWith("/rest/v1/payment_orders")) response.end(JSON.stringify([{
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", user_id: user.id, provider_order_code: 123, plan_key: "basic",
      amount: 99000, status: "paid", fulfillment_status: "failed", paid_at: "2026-12-14T00:00:00Z",
      provider_payment_link_id: "secret", checkout_url: "secret",
    }]));
    else if (request.url?.startsWith("/rest/v1/invitation_publication_entitlements")) response.end(JSON.stringify([{
      invitation_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", status: "active", expires_at: "2027-12-14T00:00:00Z",
    }]));
    else if (request.url?.startsWith("/rest/v1/invitations")) { response.setHeader("Content-Range", "0-0/1"); response.end(); }
    else response.writeHead(404).end("{}");
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(3197, "127.0.0.1", resolve); });
});
test.afterAll(async () => { if (server) await new Promise<void>((resolve) => server.close(() => resolve())); });

const data = {
  verifiedAmount: 298000, verifiedCount: 2, customers: 5, published: 3, pending: 1, awaitingFulfillment: 1, activePaid: 2, expiredPaid: 1,
  plans: { basic: { amount: 99000, count: 1 }, premium: { amount: 199000, count: 1 }, luxury: { amount: 0, count: 0 } },
  daily: [{ date: "2026-12-14", amount: 298000, count: 2 }],
  recent: [{ code: 123, customer: "mai@example.test", plan: "basic", amount: 99000, status: "paid", fulfillment: "failed", paidAt: "2026-12-14T00:00:00Z" }],
  revenueClassification: "unavailable",
};

test("admin dashboard shows honest revenue limitation, filters, and distinct fulfillment", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: baseURL }]);
  await page.route("**/api/admin/dashboard?**", (route) => route.fulfill({ json: data }));
  await page.route("**/api/admin/session", (route) => route.fulfill({ json: { authorized: true } }));
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/admin");
  await expect(page.getByText("Doanh thu thực chưa xác định")).toBeVisible();
  await expect(page.getByText("298.000đ").first()).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "mai@example.test" })).toContainText("Xuất bản thất bại");
  await expect(page.getByRole("img", { name: /Biểu đồ/ })).toBeVisible();
  await page.getByRole("combobox", { name: "Khoảng thời gian" }).selectOption("custom");
  await page.getByLabel("Từ ngày").fill("2026-12-01");
  await page.getByLabel("Đến ngày").fill("2026-12-14");
  const request = page.waitForRequest((req) => req.url().includes("period=custom") && req.url().includes("from=2026-12-01"));
  await page.getByRole("button", { name: "Áp dụng" }).click();
  await request;
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("dashboard endpoint aggregates server records without returning sensitive fields", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: baseURL }]);
  const response = await page.request.get("/api/admin/dashboard?period=all");
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  const result = await response.json();
  expect(result.verifiedAmount).toBe(99000);
  expect(result.customers).toBe(1);
  expect(result.published).toBe(1);
  expect(result.awaitingFulfillment).toBe(1);
  expect(result.revenueClassification).toBe("unavailable");
  expect(JSON.stringify(result)).not.toContain("secret");
  expect((await page.request.get("/api/admin/dashboard?period=custom&from=invalid&to=2026-01-01")).status()).toBe(400);
  await context.clearCookies();
  expect((await page.request.get("/api/admin/dashboard")).status()).toBe(401);
});

test("dashboard handles an empty period and server errors", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: baseURL }]);
  let fails = true;
  await page.route("**/api/admin/dashboard?**", (route) => fails ? route.fulfill({ status: 503, json: { error: "offline" } }) : route.fulfill({ json: { ...data, daily: [], recent: [] } }));
  await page.goto("/admin");
  await expect(page.locator("main [role=alert]")).toContainText("Không tải được dữ liệu");
  fails = false;
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.getByText("Không có thanh toán được xác nhận trong khoảng này.")).toBeVisible();
  await expect(page.getByText("Chưa có giao dịch phù hợp.")).toBeVisible();
});
