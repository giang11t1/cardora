import { expect, test } from "@playwright/test";

test.skip(process.env.CARDORA_PARTNER_UI_TEST !== "true", "Requires isolated local partner fixtures.");
const owner = "11111111-1111-4111-8111-111111111111";
const partnerId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

for (const width of [1440, 390]) {
  test(`partner navigation avoids redundant foreground requests at ${width}px`, async ({ page, context, baseURL, request }) => {
    const expires = Math.floor(Date.now() / 1000) + 3600;
    const user = { id: owner, aud: "authenticated", role: "authenticated", email: "owner@example.test", user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
    const token = `${encode({ alg: "HS256" })}.${encode({ sub: owner, exp: expires, role: "authenticated" })}.signature`;
    await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode({ access_token: token, refresh_token: "mock", expires_at: expires, token_type: "bearer", user })}`, url: baseURL }]);
    const seed = await request.post("http://127.0.0.1:3197/__partner_seed", { data: {
      partners: [{ id: partnerId, studio_name: "Studio Alpha", referral_code: "ST1234567890ABCDEF", contact_name: "Studio Contact", contact_email: "studio@example.test",
        contact_phone: "0900123456", website_url: null, logo_url: null, status: "active", created_by: owner, created_at: "2026-12-22T00:00:00Z", updated_at: "2026-12-23T00:00:00Z",
        terms_version: "foundation-v1", terms_accepted_at: "2026-12-22T00:00:00Z", approved_by: owner, approved_at: "2026-12-23T00:00:00Z", rejected_by: null, rejected_at: null, rejection_reason: null, suspended_by: null, suspended_at: null, suspension_reason: null }],
      members: [{ partner_id: partnerId, user_id: owner, role: "owner" }],
    } });
    expect(seed.ok()).toBe(true);
    await page.setViewportSize({ width, height: 900 });
    const requests: string[] = [];
    page.on("request", (req) => requests.push(new URL(req.url()).pathname));
    const started = Date.now();
    await page.goto("/partner/customers");
    await expect(page.getByRole("heading", { name: "Khách hàng", exact: true }).first()).toBeVisible();
    await expect(page.locator(".partner-dashboard")).toBeVisible();
    await page.waitForTimeout(500);
    const initialMs = Date.now() - started;
    const initial = requests.slice();
    requests.length = 0;
    await page.evaluate(() => { window.dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange")); });
    await page.waitForTimeout(700);
    const foreground = requests.slice();
    console.log(JSON.stringify({ width, initialMs, authRequests: initial.filter((url) => url === "/auth/v1/user").length,
      adminChecks: initial.filter((url) => url === "/api/admin/session").length,
      foregroundInventory: foreground.filter((url) => url === "/api/partner/customers").length,
      foregroundRsc: foreground.filter((url) => url === "/partner/customers").length }));
    if (!process.env.CARDORA_PERF_BASELINE) {
      expect(initial.filter((url) => url === "/auth/v1/user").length).toBeLessThanOrEqual(1);
      expect(initial.filter((url) => url === "/api/admin/session").length).toBeLessThanOrEqual(1);
      expect(foreground.filter((url) => url === "/api/partner/customers")).toHaveLength(0);
      expect(foreground.filter((url) => url === "/partner/customers")).toHaveLength(0);
    }
    if (width < 800) await page.getByRole("button", { name: "Mở điều hướng" }).click();
    const navigation = width < 800 ? page.locator(".partner-drawer") : page.locator(".partner-desktop-sidebar");
    const transition = Date.now();
    await navigation.getByRole("link", { name: "Hoa hồng", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Lịch sử hoa hồng" })).toBeVisible();
    console.log(JSON.stringify({ width, customersToCommissionsMs: Date.now() - transition }));
  });
}
