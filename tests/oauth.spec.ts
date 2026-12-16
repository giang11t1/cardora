import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";

const mockUrl = "http://127.0.0.1:3197";
const enabled = process.env.NEXT_PUBLIC_SUPABASE_URL === mockUrl;
const user = { id: "c138ac89-6d63-43a8-9984-4c8eb5c93261", aud: "authenticated", role: "authenticated", email: "mai@example.test", user_metadata: { full_name: "Mai Anh", avatar_url: "https://images.example.test/avatar.png" }, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.signature`;
const session = { access_token: token, refresh_token: "mock-refresh", expires_in: 3600, token_type: "bearer", user };

test("social controls and password visibility are responsive", async ({ page }) => {
  for (const route of ["/dang-nhap", "/dang-ky"]) {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto(route);
    await expect(page.getByRole("button", { name: "Tiếp tục với Google" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Tiếp tục với Facebook" })).toBeVisible();
    await expect(page.getByText("Hoặc sử dụng email")).toBeVisible();
    const password = page.getByLabel("Mật khẩu", { exact: true });
    await expect(password).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Hiện mật khẩu", exact: true }).click();
    await expect(password).toHaveAttribute("type", "text");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test.describe("OAuth with a local mock Supabase server", () => {
  test.skip(!enabled, "Requires a build configured for the local mock Supabase URL.");
  let server: Server;
  const exchanges: unknown[] = [];
  test.beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader("Content-Type", "application/json");
      response.setHeader("Access-Control-Allow-Origin", "*");
      if (request.method === "OPTIONS") {
        response.setHeader("Access-Control-Allow-Headers", "*");
        response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
        response.writeHead(204).end();
      } else if (request.url?.includes("/token?grant_type=pkce")) {
        let body = "";
        request.on("data", (chunk) => { body += chunk; });
        request.on("end", () => { exchanges.push(JSON.parse(body)); response.end(JSON.stringify(session)); });
      } else if (request.url?.includes("/token?grant_type=password")) {
        response.end(JSON.stringify(session));
      } else if (request.url?.startsWith("/auth/v1/user")) {
        response.end(JSON.stringify(user));
      } else if (request.url?.startsWith("/auth/v1/logout")) {
        response.end("{}");
      } else {
        response.writeHead(404).end("{}");
      }
    });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(3197, "127.0.0.1", resolve); });
  });
  test.afterAll(async () => { if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); });

  for (const [provider, route] of [["google", "/dang-nhap"], ["google", "/dang-ky"], ["facebook", "/dang-nhap"], ["facebook", "/dang-ky"]] as const) {
    test(`${provider}: ${route} starts PKCE and exchanges code for a persistent session`, async ({ page, context }) => {
      await page.route(`${mockUrl}/auth/v1/authorize**`, async (route) => route.fulfill({ contentType: "text/html", body: "Mock provider" }));
      await page.route("https://images.example.test/avatar.png", (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1" />' }));
      await page.goto(`${route}?next=%2Ftai-khoan`);
      await page.getByRole("button", { name: `Tiếp tục với ${provider === "google" ? "Google" : "Facebook"}` }).click();
      await page.waitForURL(/\/auth\/v1\/authorize/);
      const authorize = new URL(page.url());
      expect(authorize.searchParams.get("provider")).toBe(provider);
      expect(authorize.searchParams.get("code_challenge")).toBeTruthy();
      expect(authorize.searchParams.get("code_challenge_method")).toBe("s256");
      const callback = new URL(authorize.searchParams.get("redirect_to")!);
      expect(callback.pathname).toBe("/auth/callback");
      expect(callback.searchParams.get("next")).toBe("/tai-khoan");
      callback.searchParams.set("code", "mock-code");
      await page.goto(callback.toString());
      await expect(page).toHaveURL(/\/tai-khoan$/);
      expect(exchanges.at(-1)).toMatchObject({ auth_code: "mock-code" });
      expect((exchanges.at(-1) as { code_verifier: string }).code_verifier).toBeTruthy();
      expect((await context.cookies()).some((cookie) => cookie.name.includes("auth-token") && !cookie.name.includes("code-verifier"))).toBe(true);
      await page.reload();
      await expect(page.locator(".account-nav-desktop summary")).toContainText("Mai Anh");
      await expect(page.locator(".account-nav-desktop summary .account-avatar img")).toBeVisible();
      await page.locator(".account-nav-desktop summary").click();
      await expect(page.locator(".account-nav-desktop .account-identity")).toContainText("mai@example.test");
      await page.locator(".account-nav-desktop summary .account-avatar img").dispatchEvent("error");
      await expect(page.locator(".account-nav-desktop summary .account-avatar")).toHaveText("M");
      await page.locator(".account-nav-desktop").getByRole("button", { name: "Đăng xuất" }).click();
      await expect(page.locator(".account-nav-desktop").getByRole("link", { name: "Đăng nhập" })).toBeVisible();
    });
  }

  test("email and password sign-in still works and returns to the intended page", async ({ page }) => {
    await page.goto("/dang-nhap?next=%2Ftai-khoan");
    await page.getByLabel("Email", { exact: true }).fill("mai@example.test");
    await page.getByLabel("Mật khẩu", { exact: true }).fill("password123");
    await page.locator(".account-form").getByRole("button", { name: "Đăng nhập" }).click();
    await expect(page).toHaveURL(/\/tai-khoan$/);
    await expect(page.locator(".account-nav-desktop:visible summary")).toContainText("Mai Anh");
  });

  test("cancelled and invalid callbacks fail closed without an external redirect", async ({ page }) => {
    await page.goto("/auth/callback?error=access_denied&next=%2F%2Fevil.test");
    await expect(page).toHaveURL(/\/dang-nhap\?auth_error=oauth/);
    await expect(page.locator(".account-error[role=alert]")).toContainText("bị hủy");
    await page.goto("/auth/callback?code=invalid&next=%2F%5Cevil.test");
    await expect(page).toHaveURL(/\/dang-nhap\?auth_error=oauth/);
    expect(new URL(page.url()).searchParams.get("next")).toBe("/thiep-cua-toi");
  });
});
