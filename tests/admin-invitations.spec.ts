import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";

const mockUrl = "http://127.0.0.1:3197";
const owner = "11111111-1111-4111-8111-111111111111";
const id = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`;
const user = { id: owner, aud: "authenticated", role: "authenticated", email: "mai@example.test", user_metadata: { display_name: "Mai", secret: "metadata-secret" }, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: owner, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.signature`;
const session = { access_token: token, refresh_token: "mock", expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: "bearer", user };
const invitations = Array.from({ length: 12 }, (_, i) => ({
  id: id(i + 1), owner_id: owner, title: `Thiệp ${i + 1}`, template_id: i === 1 ? "amour" : "hy-su",
  status: i === 4 ? "draft" : "published", wedding_slug: `thiep-${i + 1}`, created_at: "2026-01-01T00:00:00Z",
  published_at: i === 4 ? null : "2026-01-02T00:00:00Z", content: "private-secret", published_snapshot: "snapshot-secret",
}));
const grants = [
  { invitation_id: id(1), owner_id: owner, source: "payment", package_id: "basic", status: "active", expires_at: "2099-01-01T00:00:00Z" },
  { invitation_id: id(1), owner_id: owner, source: "development", package_id: "luxury", status: "active", expires_at: "2099-01-01T00:00:00Z" },
  { invitation_id: id(2), owner_id: owner, source: "payment", package_id: "premium", status: "active", expires_at: "2020-01-01T00:00:00Z" },
  { invitation_id: id(3), owner_id: owner, source: "development", package_id: "luxury", status: "active", expires_at: "2099-01-01T00:00:00Z" },
  { invitation_id: id(6), owner_id: owner, source: "payment", package_id: "luxury", status: "revoked", expires_at: "2099-01-01T00:00:00Z" },
];
const orders = [
  { invitation_id: id(1), user_id: owner, plan_key: "basic", amount: 99000, status: "paid", fulfillment_status: "completed", paid_at: "2026-01-01T00:00:00Z", fulfilled_at: "2026-01-01T00:00:00Z", checkout_url: "payment-secret" },
  { invitation_id: id(2), user_id: owner, plan_key: "premium", amount: 199000, status: "paid", fulfillment_status: "completed", paid_at: "2026-01-01T00:00:00Z", fulfilled_at: "2026-01-01T00:00:00Z" },
  { invitation_id: id(3), user_id: owner, plan_key: "luxury", amount: 349000, status: "pending", fulfillment_status: "pending", paid_at: null, fulfilled_at: null },
];
let server: Server;
let admin = true;
let selects: string[] = [];
test.skip(process.env.NEXT_PUBLIC_SUPABASE_URL !== mockUrl, "Requires local mock Supabase.");
test.beforeAll(async () => {
  server = createServer((request, response) => {
    response.setHeader("Content-Type", "application/json");
    const url = new URL(request.url ?? "/", mockUrl);
    if (url.pathname === "/auth/v1/user") response.end(JSON.stringify(user));
    else if (url.pathname === "/rest/v1/rpc/is_cardora_admin") response.end(JSON.stringify(admin));
    else if (url.pathname === "/auth/v1/admin/users") response.end(JSON.stringify({ users: [user] }));
    else if (url.pathname === "/rest/v1/invitations") {
      selects.push(url.searchParams.get("select") ?? "");
      const target = url.searchParams.get("id")?.replace("eq.", "");
      response.end(JSON.stringify(target ? invitations.find((item) => item.id === target) ?? null : invitations));
    } else if (url.pathname === "/rest/v1/invitation_publication_entitlements") response.end(JSON.stringify(grants));
    else if (url.pathname === "/rest/v1/payment_orders") response.end(JSON.stringify(orders));
    else if (url.pathname === "/rest/v1/rpc/get_published_invitation") {
      let body = "";
      request.on("data", (chunk: Buffer) => { body += chunk.toString(); });
      request.on("end", () => {
        const { candidate } = JSON.parse(body);
        response.end(JSON.stringify(candidate === "thiep-7" ? null : candidate === "thiep-2" || candidate === "thiep-6" ? { status: "expired" } : { template_id: "hy-su", snapshot: { content: "snapshot-secret" } }));
      });
    } else response.writeHead(404).end("{}");
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(3197, "127.0.0.1", resolve); });
});
test.afterAll(async () => { if (server) await new Promise<void>((resolve) => server.close(() => resolve())); });
test.beforeEach(async ({ context, baseURL }) => {
  admin = true; selects = [];
  await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: baseURL }]);
});

test("guarded listing classifies, filters, paginates and never returns private content", async ({ page, context }) => {
  const response = await page.request.get("/api/admin/invitations");
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  const text = await response.text();
  expect(text).not.toContain("secret");
  const result = JSON.parse(text);
  expect(result.total).toBe(12);
  expect(result.items).toHaveLength(10);
  expect(result.summary).toEqual({ total: 12, draft: 1, published: 11, active: 1, expired: 1, development: 1, legacy: 7 });
  expect(result.items[0]).toMatchObject({ source: "payment", plan: "basic", amount: 99000 });
  expect(result.items[2]).toMatchObject({ source: "development", plan: null, amount: null });
  expect(result.items[5]).toMatchObject({ source: "payment", entitlementStatus: "revoked", plan: null });
  const filtered = await (await page.request.get("/api/admin/invitations?q=mai%40example.test&source=payment&plan=premium&template=amour&status=published&from=2026-01-01&to=2026-01-01")).json();
  expect(filtered.total).toBe(1);
  expect(filtered.items[0].id).toBe(id(2));
  expect((await (await page.request.get("/api/admin/invitations?q=thiep-3")).json()).items[0].id).toBe(id(3));
  expect((await (await page.request.get("/api/admin/invitations?page=2")).json()).items).toHaveLength(2);
  expect((await page.request.get("/api/admin/invitations?from=2026-02-30")).status()).toBe(400);
  expect(selects.every((value) => !value.includes("content") && !value.includes("snapshot"))).toBe(true);
  const access = await page.request.get(`/api/admin/invitations/${id(1)}/access`);
  expect(await access.json()).toEqual({ path: "/w/thiep-1" });
  expect(await (await page.request.get(`/api/admin/invitations/${id(2)}/access`)).json()).toEqual({ path: null });
  expect(await (await page.request.get(`/api/admin/invitations/${id(5)}/access`)).json()).toEqual({ path: null });
  expect(await (await page.request.get(`/api/admin/invitations/${id(7)}/access`)).json()).toEqual({ path: null });
  admin = false;
  expect((await page.request.get("/api/admin/invitations")).status()).toBe(403);
  expect((await page.request.get(`/api/admin/invitations/${id(1)}/access`)).status()).toBe(403);
  await context.clearCookies();
  expect((await page.request.get("/api/admin/invitations")).status()).toBe(401);
  expect((await page.request.get(`/api/admin/invitations/${id(1)}/access`)).status()).toBe(401);
});

test("mobile drawer gates links and filters display empty state", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/admin/thiep-cuoi");
  await page.getByRole("button", { name: "Chi tiết thiệp Thiệp 1", exact: true }).click();
  let drawer = page.getByRole("dialog", { name: "Chi tiết thiệp" });
  await expect(drawer.getByRole("link", { name: "Mở thiệp" })).toHaveAttribute("href", "/w/thiep-1");
  await expect(drawer).toContainText("99.000đ");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Chi tiết thiệp Thiệp 2", exact: true }).click();
  drawer = page.getByRole("dialog", { name: "Chi tiết thiệp" });
  await expect(drawer).toContainText("Thiệp hiện không truy cập công khai.");
  await expect(drawer.getByRole("link", { name: "Mở thiệp" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByLabel("Tên thiệp, email hoặc đường dẫn").fill("không tìm thấy");
  await page.getByRole("button", { name: "Áp dụng" }).click();
  await expect(page.getByText("Không có thiệp phù hợp.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("list failure can be retried", async ({ page }) => {
  let fail = true;
  await page.route("**/api/admin/invitations?**", (route) => fail ? route.fulfill({ status: 503 }) : route.continue());
  await page.goto("/admin/thiep-cuoi");
  await expect(page.locator("main [role=alert]")).toContainText("Không tải được");
  fail = false;
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.getByRole("row").filter({ hasText: "mai@example.test" }).first()).toBeVisible();
});
