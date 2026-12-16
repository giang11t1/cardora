import { expect, test, type Page } from "@playwright/test";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const localSupabase = supabaseUrl && ["127.0.0.1", "localhost"].includes(new URL(supabaseUrl).hostname);

async function authenticated(page: Page, name?: string) {
  if (!supabaseUrl) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL for the mocked account header tests.");
  const project = new URL(supabaseUrl);
  const user = { id: "c138ac89-6d63-43a8-9984-4c8eb5c93261", aud: "authenticated", role: "authenticated", email: "mai.anh@example.test", user_metadata: name ? { display_name: name } : {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const token = ["eyJhbGciOiJub25lIn0", Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url"), "signature"].join(".");
  const session = { access_token: token, refresh_token: "mock-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: "bearer", user };
  await page.context().addCookies([{ name: `sb-${project.hostname.split(".")[0]}-auth-token`, value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`, url: test.info().project.use.baseURL }]);
  await page.route(`${supabaseUrl}/auth/v1/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/user")) await route.fulfill({ json: user, headers: { "Access-Control-Allow-Origin": "*" } });
    else await route.fulfill({ status: 200, json: {}, headers: { "Access-Control-Allow-Origin": "*" } });
  });
}

test("guest header stays legible, aligned and responsive while scrolling", async ({ page }) => {
  await page.goto("/");
  const header = page.locator(".site-header:visible");
  const login = header.locator(".account-nav-desktop").getByRole("link", { name: "Đăng nhập" });
  const register = header.locator(".account-nav-desktop").getByRole("link", { name: "Đăng ký" });
  await expect(login).toBeVisible();
  await expect(register).toHaveCSS("border-top-color", "rgb(255, 250, 244)");
  await expect(login).toHaveCSS("color", "rgb(255, 250, 244)");
  await page.evaluate(() => window.scrollTo(0, 300));
  await expect(header).toHaveClass(/is-scrolled/);
  await expect(login).toHaveCSS("color", "rgb(64, 55, 44)");
  for (const width of [1440, 1200, 1024, 800, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (width <= 1000) {
      await header.getByRole("button", { name: "Mở menu" }).click();
      await expect(header.getByRole("navigation", { name: "Điều hướng di động" }).getByRole("link", { name: "Đăng ký" })).toBeVisible();
      await header.getByRole("button", { name: "Đóng menu" }).click();
    } else {
      const boxes = await Promise.all([header.locator(".desktop-nav").boundingBox(), header.locator(".account-nav-desktop").boundingBox(), header.locator(".header-cta").boundingBox()]);
      expect(boxes[0]!.x + boxes[0]!.width).toBeLessThanOrEqual(boxes[1]!.x);
      expect(boxes[1]!.x + boxes[1]!.width).toBeLessThanOrEqual(boxes[2]!.x);
    }
  }
});

test.describe("authenticated header with mocked Supabase session", () => {
  test.skip(!localSupabase, "Requires a local test-only Supabase URL and publishable key at build time.");
  test("shows session identity and closes the menu on outside click, Escape and navigation", async ({ page }) => {
    await authenticated(page, "Mai Anh");
    await page.goto("/");
    const menu = page.locator(".account-nav-desktop .account-menu");
    const trigger = menu.locator("summary");
    await expect(trigger).toContainText("Mai Anh");
    await expect(trigger.locator(".account-avatar")).toHaveText("M");
    await trigger.click();
    await expect(menu.locator(".account-menu-panel")).toContainText("mai.anh@example.test");
    const bounds = await menu.locator(".account-menu-panel").boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(1440);
    await expect(menu.getByRole("link", { name: "Thông tin tài khoản" })).toBeVisible();
    await expect(menu.getByRole("link", { name: "Lịch sử thanh toán" })).toHaveAttribute("href", "/lich-su-thanh-toan");
    await expect(menu.locator(".account-menu-panel")).toHaveCSS("color", "rgb(64, 55, 44)");
    await page.mouse.click(10, 300);
    await expect(menu).not.toHaveAttribute("open");
    await trigger.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await expect(menu).not.toHaveAttribute("open");
    await expect(trigger).toBeFocused();
    await page.evaluate(() => window.scrollTo(0, 300));
    await expect(page.locator(".site-header:visible")).toHaveClass(/is-scrolled/);
    await expect(trigger).toHaveCSS("color", "rgb(64, 55, 44)");
    await trigger.click();
    await menu.getByRole("link", { name: "Thiệp của tôi" }).click();
    await expect(menu).not.toHaveAttribute("open");
  });

  test("uses email fallback and provides mobile account actions", async ({ page }) => {
    await authenticated(page);
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto("/");
    await page.getByRole("button", { name: "Mở menu" }).click();
    const mobile = page.getByRole("navigation", { name: "Điều hướng di động" });
    await expect(mobile.locator(".account-identity")).toContainText("mai.anh");
    await expect(mobile.locator(".account-avatar")).toHaveText("M");
    await expect(mobile.getByRole("link", { name: "Thông tin tài khoản" })).toBeVisible();
    await expect(mobile.getByRole("link", { name: "Lịch sử thanh toán" })).toHaveAttribute("href", "/lich-su-thanh-toan");
    await expect(mobile.getByRole("button", { name: "Đăng xuất" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});
