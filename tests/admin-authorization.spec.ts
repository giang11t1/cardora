import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";

const mockUrl = "http://127.0.0.1:3197";
const id = "11111111-1111-4111-8111-111111111111";
const user = { id, aud: "authenticated", role: "authenticated", email: "mai@example.test", user_metadata: { role: "admin", is_admin: true }, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: id, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.signature`;
const session = { access_token: token, refresh_token: "mock-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: "bearer", user };

test.describe("admin authorization", () => {
  test.skip(process.env.NEXT_PUBLIC_SUPABASE_URL !== mockUrl, "Requires local mock Supabase.");
  let server: Server;
  let isAdmin = false;
  let failRole = false;
  test.beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader("Access-Control-Allow-Origin", "*");
      response.setHeader("Access-Control-Allow-Headers", "*");
      response.setHeader("Content-Type", "application/json");
      if (request.method === "OPTIONS") { response.writeHead(204).end(); return; }
      if (request.url?.startsWith("/auth/v1/user")) { response.end(JSON.stringify(user)); return; }
      if (request.url?.startsWith("/rest/v1/rpc/is_cardora_admin")) {
        if (failRole) response.writeHead(503).end('{"message":"unavailable"}');
        else response.end(JSON.stringify(isAdmin));
        return;
      }
      response.writeHead(404).end("{}");
    });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(3197, "127.0.0.1", resolve); });
  });
  test.afterAll(async () => { if (server) await new Promise<void>((resolve) => server.close(() => resolve())); });
  test.beforeEach(async ({ context, baseURL }) => {
    isAdmin = false; failRole = false;
    await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: baseURL }]);
  });

  test("anonymous and metadata-spoofing customer are rejected on pages and future API routes", async ({ page, context }) => {
    expect((await page.request.get("/api/admin/session")).status()).toBe(403);
    expect((await page.request.get("/api/admin/dashboard")).status()).toBe(403);
    expect((await page.request.get("/api/admin/future")).status()).toBe(403);
    expect((await page.request.get("/admin")).status()).toBe(403);
    await page.goto("/");
    const menu = page.locator(".account-nav-desktop .account-menu");
    await menu.locator("summary").click();
    await expect(menu.getByRole("link", { name: "Trang quản trị" })).toHaveCount(0);
    await context.clearCookies();
    expect((await page.request.get("/api/admin/session")).status()).toBe(401);
    expect((await page.request.get("/api/admin/dashboard")).status()).toBe(401);
    const redirect = await page.request.get("/admin", { maxRedirects: 0 });
    expect(redirect.status()).toBe(307);
    expect(redirect.headers().location).toContain("/dang-nhap");
  });

  test("authorized admin sees navigation and revocation immediately blocks API", async ({ page }) => {
    isAdmin = true;
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Tổng quan" })).toBeVisible();
    for (const title of ["Tổng quan", "Thanh toán", "Khách hàng", "Thiệp cưới"]) await expect(page.getByRole("navigation", { name: "Điều hướng quản trị" }).getByRole("link", { name: title })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.goto("/");
    await page.getByRole("button", { name: "Mở menu" }).click();
    await expect(page.getByRole("navigation", { name: "Điều hướng di động" }).getByRole("link", { name: "Trang quản trị" })).toBeVisible();
    isAdmin = false;
    expect((await page.request.get("/api/admin/session")).status()).toBe(403);
  });

  test("role lookup failure fails closed", async ({ page }) => {
    failRole = true;
    expect((await page.request.get("/api/admin/session")).status()).toBe(503);
    expect((await page.request.get("/admin")).status()).toBe(503);
  });

  test("editor menu displays admin entry only for an authorized user", async ({ page }) => {
    isAdmin = true;
    await page.goto("/editor/hy-su");
    const trigger = page.getByRole("button", { name: "Tài khoản mai" });
    await trigger.click();
    const panel = page.getByRole("region", { name: "Menu tài khoản" });
    await expect(panel.getByRole("link", { name: "Trang quản trị" })).toHaveAttribute("href", "/admin");
  });
});
