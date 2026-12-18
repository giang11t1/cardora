import { expect, test, type Page } from "@playwright/test";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const localSupabase = supabaseUrl && ["127.0.0.1", "localhost"].includes(new URL(supabaseUrl).hostname);

async function authenticate(page: Page) {
  if (!supabaseUrl) throw new Error("A local Supabase URL is required for the mocked session.");
  const user = { id: "c138ac89-6d63-43a8-9984-4c8eb5c93261", aud: "authenticated", role: "authenticated", email: "test@example.test", user_metadata: { display_name: "Mai Anh" }, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const token = ["header", Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url"), "signature"].join(".");
  const session = { access_token: token, refresh_token: "mock", expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: "bearer", user };
  await page.context().addCookies([{ name: `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`, value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`, url: test.info().project.use.baseURL }]);
  await page.route(`${supabaseUrl}/auth/v1/**`, (route) => route.fulfill({ json: user, headers: { "Access-Control-Allow-Origin": "*" } }));
}

for (const width of [320, 390, 768, 1024, 1200, 1440]) {
  for (const locale of ["vi", "en"] as const) test(`header fits and switches themes at ${width}px in ${locale}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript((value) => localStorage.setItem("cardora:application-locale", value), locale);
    await page.goto("/");
    const header = page.locator(".site-header:visible");
    const trigger = header.locator(".header-language-trigger");
    const cta = header.locator(".header-cta");
    await expect(trigger).toHaveText(locale.toUpperCase());
    await expect(cta).toHaveAttribute("aria-label", locale === "vi" ? "Tạo thiệp miễn phí" : "Create for free");
    await expect(trigger).toHaveCSS("color", "rgb(255, 250, 244)");
    const boxes = await Promise.all([header.locator(".brand").boundingBox(), trigger.boundingBox(), cta.boundingBox(), ...(width <= 1000 ? [header.locator(".menu-button").boundingBox()] : [header.locator(".desktop-nav").boundingBox(), header.locator(".account-nav-desktop").boundingBox()])]);
    for (const box of boxes) {
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
    const sorted = boxes.map((box) => box!).sort((a, b) => a.x - b.x);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i - 1].x + sorted[i - 1].width).toBeLessThanOrEqual(sorted[i].x + 0.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await trigger.click();
    const panel = header.locator(".header-language-panel");
    await expect(panel.getByRole("button", { name: locale === "vi" ? "Tiếng Việt" : "English" })).toHaveAttribute("aria-pressed", "true");
    const panelBox = await panel.boundingBox();
    expect(panelBox!.x).toBeGreaterThanOrEqual(0);
    expect(panelBox!.x + panelBox!.width).toBeLessThanOrEqual(width);
    await page.evaluate(() => window.scrollTo({ top: 300, behavior: "instant" }));
    await expect(header).toHaveClass(/is-scrolled/);
    await expect(trigger).toHaveCSS("color", "rgb(64, 55, 44)");
    await expect(panel).toBeVisible();
  });
}

test("language menu supports keyboard, dismissal, navigation and refresh", async ({ page }) => {
  await page.goto("/");
  const trigger = page.locator(".site-header:visible .header-language-trigger");
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Tiếng Việt", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveText("EN");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.click();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.click();
  await page.mouse.click(10, 300);
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("banner").locator(".header-cta").click();
  await expect(page).toHaveURL(/\/templates$/);
  await page.reload();
  await expect(page.locator(".site-header:visible .header-language-trigger")).toHaveText("EN");
  expect(await page.evaluate(() => localStorage.getItem("cardora:application-locale"))).toBe("en");
});

test.describe("authenticated header language", () => {
  test.skip(!localSupabase, "Requires a local mock Supabase URL at build time.");
  for (const width of [320, 768, 1024, 1440]) test(`retains the account session and layout at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await authenticate(page);
    await page.goto("/");
    const header = page.locator(".site-header:visible");
    const trigger = header.locator(".header-language-trigger");
    if (width > 1000) {
      await expect(header.locator(".account-menu summary")).toContainText("Mai Anh");
      const [language, account, cta] = await Promise.all([trigger.boundingBox(), header.locator(".account-nav-desktop").boundingBox(), header.locator(".header-cta").boundingBox()]);
      expect(language!.x + language!.width).toBeLessThanOrEqual(account!.x);
      expect(account!.x + account!.width).toBeLessThanOrEqual(cta!.x);
    }
    else {
      await header.getByRole("button", { name: "Mở menu" }).click();
      await expect(header.locator(".account-nav-user-mobile")).toContainText("Mai Anh");
      await header.getByRole("button", { name: "Đóng menu" }).click();
    }
    await trigger.click();
    await header.getByRole("button", { name: "English", exact: true }).click();
    await expect(trigger).toHaveText("EN");
    await page.evaluate(() => window.scrollTo({ top: 300, behavior: "instant" }));
    await expect(trigger).toHaveCSS("color", "rgb(64, 55, 44)");
    if (width > 1000) await expect(header.locator(".account-menu summary")).toContainText("Mai Anh");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.reload();
    await expect(trigger).toHaveText("EN");
    if (width > 1000) await expect(header.locator(".account-menu summary")).toContainText("Mai Anh");
    await trigger.click();
    await header.getByRole("button", { name: "Tiếng Việt", exact: true }).click();
    await expect(trigger).toHaveText("VI");
  });
});
