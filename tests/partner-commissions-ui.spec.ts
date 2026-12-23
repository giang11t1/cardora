import { expect, test, type APIRequestContext, type BrowserContext } from "@playwright/test";

test.skip(process.env.CARDORA_PARTNER_UI_TEST !== "true", "Requires the isolated local partner fixture, never live Supabase.");
test.describe.configure({ mode: "serial" });

const owner = "11111111-1111-4111-8111-111111111111";
const admin = "33333333-3333-4333-8333-333333333333";
const partnerId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const earnedOrder = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const reversedOrder = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const referralCode = "ST1234567890ABCDEF";
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const commissionData = {
  rateBps: 1250, eligibleSales: 1200000, earnedCommissions: 150000, attributedOrders: 1,
  entries: [
    { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", payment_order_id: earnedOrder, source: "referral", plan_key: "premium",
      eligible_amount: 1200000, rate_bps: 1250, amount: 150000, currency: "VND", kind: "credit", status: "earned",
      created_at: "2026-12-20T18:00:00Z", earned_at: "2026-12-20T18:00:00Z" },
    { id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", payment_order_id: reversedOrder, source: "direct_sale", plan_key: "basic",
      eligible_amount: 800000, rate_bps: 1250, amount: 100000, currency: "VND", kind: "credit", status: "reversed",
      created_at: "2026-12-19T12:00:00Z", earned_at: "2026-12-19T12:00:00Z" },
    { id: "ffffffff-ffff-4fff-8fff-ffffffffffff", payment_order_id: reversedOrder, source: "direct_sale", plan_key: "basic",
      eligible_amount: 800000, rate_bps: 1250, amount: -100000, currency: "VND", kind: "reversal", status: "reversed",
      created_at: "2026-12-22T12:00:00Z", earned_at: "2026-12-19T12:00:00Z" },
  ],
};

async function signIn(context: BrowserContext, baseURL: string, id: string, locale: string) {
  const user = { id, aud: "authenticated", role: "authenticated", email: `${id}@example.test`, user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const token = `${encode({ alg: "HS256" })}.${encode({ sub: id, exp: expires, role: "authenticated" })}.signature`;
  await context.addCookies([
    { name: "sb-127-auth-token", value: `base64-${encode({ access_token: token, refresh_token: "mock", expires_at: expires, token_type: "bearer", user })}`, url: baseURL },
    { name: "cardora_locale", value: locale, url: baseURL },
  ]);
}

async function seed(request: APIRequestContext, status = "active", role = "owner") {
  const partner = { id: partnerId, studio_name: "Commission Studio", referral_code: referralCode, contact_name: "Studio Owner",
    contact_email: "studio@example.test", contact_phone: "0900123456", website_url: null, logo_url: null, status,
    created_by: owner, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z", terms_version: "foundation-v1",
    terms_accepted_at: "2026-12-01T00:00:00Z", approved_by: admin, approved_at: "2026-12-02T00:00:00Z",
    rejected_by: null, rejected_at: null, rejection_reason: null, suspended_by: null, suspended_at: null, suspension_reason: null };
  const response = await request.post("http://127.0.0.1:3197/__partner_seed", { data: {
    partners: [partner], members: [{ partner_id: partnerId, user_id: owner, role }],
    commissions: { [partnerId]: commissionData },
  } });
  expect(response.ok()).toBe(true);
}

test("commission history is unavailable to unauthenticated, suspended and non-owner users", async ({ page, context, baseURL, request }) => {
  await seed(request);
  await page.goto("/partner/commissions");
  await expect(page).toHaveURL(/\/dang-nhap\?/);
  await signIn(context, baseURL!, owner, "vi");
  await seed(request, "suspended");
  await page.goto("/partner/commissions");
  await expect(page.getByRole("heading", { name: "Quyền đối tác đã bị tạm ngưng" })).toBeVisible();
  await expect(page.locator(".partner-commission-entries")).toHaveCount(0);
  await seed(request, "active", "manager");
  await page.goto("/partner/commissions");
  await expect(page.locator(".partner-page[role='alert']")).toBeVisible();
  await expect(page.locator(".partner-commission-entries")).toHaveCount(0);
});

const labels = {
  vi: { link: "Liên kết giới thiệu", copy: "Sao chép liên kết", share: "Chia sẻ liên kết", copied: "Đã sao chép liên kết giới thiệu.",
    menu: "Mở điều hướng", commissions: "Hoa hồng", history: "Lịch sử hoa hồng", source: "Nguồn", status: "Trạng thái",
    from: "Từ ngày", to: "Đến ngày", eligible: "Tổng doanh số đủ điều kiện", total: "Tổng hoa hồng", orders: "Đơn hàng được ghi nhận",
    manage: "Quản lý hoa hồng", rate: "Tỷ lệ hoa hồng (điểm cơ bản)", save: "Lưu tỷ lệ", saved: "Đã lưu tỷ lệ hoa hồng.",
    reset: "Dùng tỷ lệ mặc định", resetDone: "Đã khôi phục tỷ lệ mặc định." },
  en: { link: "Referral link", copy: "Copy link", share: "Share link", copied: "Referral link copied.",
    menu: "Open navigation", commissions: "Commissions", history: "Commission history", source: "Source", status: "Status",
    from: "From date", to: "To date", eligible: "Total eligible sales", total: "Total commissions", orders: "Attributed orders",
    manage: "Manage commissions", rate: "Commission rate (basis points)", save: "Save rate", saved: "Commission rate saved.",
    reset: "Use default rate", resetDone: "Default rate restored." },
};

for (const locale of ["vi", "en"] as const) {
  for (const width of [1440, 390]) {
    test(`${locale} referral and net commission history with admin rate management at ${width}px`, async ({ page, context, browser, baseURL, request }, testInfo) => {
      const text = labels[locale];
      await seed(request);
      await signIn(context, baseURL!, owner, locale);
      await page.setViewportSize({ width, height: 900 });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto("/partner");
      const link = await page.getByLabel(text.link).inputValue();
      expect(new URL(link).origin).toBe(new URL(process.env.APP_BASE_URL ?? baseURL!).origin);
      expect(new URL(link).searchParams.get("ref")).toBe(referralCode);
      await page.evaluate(() => {
        Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (value: string) => sessionStorage.setItem("copied", value) } });
        Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
      });
      await page.getByRole("button", { name: text.copy }).click();
      await expect(page.getByRole("status").filter({ hasText: text.copied })).toBeVisible();
      expect(await page.evaluate(() => sessionStorage.getItem("copied"))).toBe(link);
      await page.evaluate(() => sessionStorage.removeItem("copied"));
      await page.getByRole("button", { name: text.share }).click();
      expect(await page.evaluate(() => sessionStorage.getItem("copied"))).toBe(link);
      await page.evaluate(() => {
        Object.defineProperty(navigator, "share", { configurable: true, value: async (data: ShareData) => sessionStorage.setItem("shared", data.url ?? "") });
      });
      await page.getByRole("button", { name: text.share }).click();
      expect(await page.evaluate(() => sessionStorage.getItem("shared"))).toBe(link);
      const money = (amount: number) => new Intl.NumberFormat(locale === "en" ? "en-US" : "vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(amount);
      await expect(page.locator(".partner-metrics > div").filter({ hasText: text.eligible })).toContainText(money(1200000));
      await expect(page.locator(".partner-metrics > div").filter({ hasText: text.total })).toContainText(money(150000));
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`referral-overview-${locale}-${width}.png`), fullPage: true });

      if (width < 800) await page.getByRole("button", { name: text.menu }).click();
      const nav = page.locator(width < 800 ? ".partner-drawer" : ".partner-desktop-sidebar");
      await nav.getByRole("link", { name: text.commissions, exact: true }).click();
      await expect(page).toHaveURL(/\/partner\/commissions$/);
      const history = page.getByRole("region", { name: text.history });
      await expect(history.getByRole("heading", { name: text.history })).toBeVisible();
      const totals = history.locator(".partner-commission-totals");
      await expect(totals.locator("div").filter({ hasText: text.eligible })).toContainText(money(1200000));
      await expect(totals.locator("div").filter({ hasText: text.total })).toContainText(money(150000));
      await expect(totals.locator("div").filter({ hasText: text.orders })).toContainText("1");
      const entries = history.locator(".partner-commission-entries article");
      await expect(entries).toHaveCount(3);
      await expect(entries.filter({ hasText: reversedOrder })).toHaveCount(2);
      await expect(entries.filter({ hasText: reversedOrder }).first()).toContainText(money(-100000));
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`commission-history-${locale}-${width}.png`), fullPage: true });
      await history.getByLabel(text.source).selectOption("direct_sale");
      await expect(entries).toHaveCount(2);
      await history.getByLabel(text.status).selectOption("earned");
      await expect(entries).toHaveCount(0);
      await history.getByLabel(text.source).selectOption("all");
      await expect(entries).toHaveCount(1);
      await expect(entries.first()).toContainText(earnedOrder);
      await history.getByLabel(text.status).selectOption("all");
      await history.getByLabel(text.from).fill("2026-12-21");
      await history.getByLabel(text.to).fill("2026-12-21");
      await expect(entries).toHaveCount(1);
      await expect(entries.first()).toContainText(earnedOrder);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

      const adminContext = await browser.newContext({ baseURL, viewport: { width, height: 900 } });
      try {
        await signIn(adminContext, baseURL!, admin, locale);
        const adminPage = await adminContext.newPage();
        adminPage.on("pageerror", (error) => errors.push(error.message));
        await adminPage.goto("/admin/doi-tac");
        await adminPage.getByRole("button", { name: text.manage }).click();
        const adminPanel = adminPage.locator(".admin-partner-commissions:visible");
        const adminHistory = adminPanel.getByRole("region", { name: text.history });
        await expect(adminPanel.getByLabel(text.rate)).toHaveValue("1250");
        await expect(adminHistory.locator(".partner-commission-entries article")).toHaveCount(3);
        await expect(adminHistory.locator(".partner-commission-entries").getByText(reversedOrder, { exact: false })).toHaveCount(2);
        expect(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await adminPage.screenshot({ path: testInfo.outputPath(`admin-commissions-${locale}-${width}.png`), fullPage: true });
        await adminPanel.getByLabel(text.rate).fill("1800");
        const savedRequest = adminPage.waitForRequest((req) => req.url().endsWith("/api/admin/partners/commissions") && req.method() === "POST");
        await adminPanel.getByRole("button", { name: text.save }).click();
        expect((await savedRequest).postDataJSON()).toEqual({ partnerId, rateBps: 1800 });
        await expect(adminPanel.getByRole("status").filter({ hasText: text.saved })).toBeVisible();
        await expect(adminPanel.getByLabel(text.rate)).toHaveValue("1800");
        await expect(adminHistory.locator(".partner-commission-entries article")).toHaveCount(3);
        const resetRequest = adminPage.waitForRequest((req) => req.url().endsWith("/api/admin/partners/commissions") && req.method() === "POST");
        await adminPanel.getByRole("button", { name: text.reset }).click();
        expect((await resetRequest).postDataJSON()).toEqual({ partnerId, rateBps: null });
        await expect(adminPanel.getByRole("status").filter({ hasText: text.resetDone })).toBeVisible();
        expect(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      } finally { await adminContext.close(); }
      expect(errors).toEqual([]);
    });
  }
}
