import { expect, test, type BrowserContext, type APIRequestContext } from "@playwright/test";

test.skip(process.env.CARDORA_PARTNER_UI_TEST !== "true", "Requires isolated local partner fixtures, never live Supabase.");
const owner = "11111111-1111-4111-8111-111111111111";
const a = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const b = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const foreign = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
async function signIn(context: BrowserContext, baseURL: string) {
  const user = { id: owner, aud: "authenticated", role: "authenticated", email: "owner@example.test", user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const token = `${encode({ alg: "HS256" })}.${encode({ sub: owner, exp: expires, role: "authenticated" })}.signature`;
  await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode({ access_token: token, refresh_token: "mock", expires_at: expires, token_type: "bearer", user })}`, url: baseURL }]);
}
async function seed(request: APIRequestContext, role = "owner", status = "active") {
  const base = { referral_code: "ST1234567890ABCDEF", contact_name: "Studio Contact", contact_email: "studio@example.test",
    contact_phone: "0900123456", website_url: "https://studio.example.test", logo_url: null, status,
    created_by: owner, created_at: "2026-12-22T00:00:00Z", updated_at: "2026-12-23T00:00:00Z", terms_version: "foundation-v1", terms_accepted_at: "2026-12-22T00:00:00Z",
    approved_by: owner, approved_at: "2026-12-23T00:00:00Z", rejected_by: null, rejected_at: null, rejection_reason: null,
    suspended_by: null, suspended_at: null, suspension_reason: null };
  const response = await request.post("http://127.0.0.1:3197/__partner_seed", { data: {
    partners: [{ ...base, id: a, studio_name: "Studio Alpha" }, { ...base, id: b, studio_name: "Studio Beta", created_by: b },
      { ...base, id: foreign, studio_name: "Unrelated Studio", created_by: foreign }],
    members: [{ partner_id: a, user_id: owner, role }, { partner_id: b, user_id: owner, role: "manager" }],
  } });
  expect(response.ok()).toBe(true);
}
for (const width of [1440, 390]) {
  test(`single owner dashboard and settings with preserved legacy membership at ${width}px`, async ({ page, context, baseURL, request }, info) => {
    await seed(request);
    await signIn(context, baseURL!);
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/partner");
    await expect(page.locator(".partner-studio-summary h2")).toHaveText("Studio Alpha");
    await expect(page.locator(".partner-metrics").getByText("Chưa khả dụng", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("combobox")).toHaveCount(0);
    await expect(page.locator("#main-content")).not.toContainText("Studio Beta");
    await expect(page.locator("#main-content")).not.toContainText("Vai trò của bạn");
    await expect(page.getByRole("heading", { name: "Giao dịch hoa hồng gần đây" })).toBeVisible();
    const nav = width < 800 ? page.locator(".partner-drawer") : page.locator(".partner-desktop-sidebar");
    if (width < 800) {
      await page.getByRole("button", { name: "Mở điều hướng" }).click();
      await expect(nav).toBeVisible();
    }
    await expect(nav.getByRole("link", { name: "Tổng quan", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(nav.getByRole("link", { name: "Khách hàng", exact: true })).toHaveAttribute("href", "/partner/customers");
    await expect(nav.locator(".partner-dashboard-nav").getByRole("link")).toHaveCount(6);
    await expect(nav.locator(".partner-dashboard-nav").getByRole("button")).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Hoa hồng", exact: true })).toHaveAttribute("href", "/partner/commissions");
    await expect(nav.getByRole("link", { name: "Rút tiền", exact: true })).toHaveAttribute("href", "/partner/withdrawals");
    await expect(nav.getByRole("link", { name: "Tài khoản cá nhân" })).toHaveAttribute("href", "/tai-khoan");
    if (width < 800) {
      await page.keyboard.press("Escape");
      await expect(nav).not.toBeVisible();
      await expect(page.getByRole("button", { name: "Mở điều hướng" })).toBeFocused();
    }
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => { sessionStorage.setItem("copied", text); } } });
    });
    await page.getByRole("button", { name: "Sao chép mã giới thiệu" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Đã sao chép mã giới thiệu." })).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem("copied"))).toBe("ST1234567890ABCDEF");
    const referralUrl = await page.getByLabel("Liên kết giới thiệu").inputValue();
    expect(new URL(referralUrl).searchParams.get("ref")).toBe("ST1234567890ABCDEF");
    await page.getByRole("button", { name: "Sao chép liên kết" }).click();
    expect(await page.evaluate(() => sessionStorage.getItem("copied"))).toBe(referralUrl);
    await page.screenshot({ path: info.outputPath("dashboard.png"), fullPage: true });
    if (width < 800) await page.getByRole("button", { name: "Mở điều hướng" }).click();
    await nav.getByRole("link", { name: "Hoa hồng", exact: true }).click();
    await expect(page).toHaveURL(/\/partner\/commissions$/);
    await expect(page.getByRole("heading", { name: "Lịch sử hoa hồng" })).toBeVisible();
    await expect(page.getByLabel("Nguồn")).toBeVisible();
    if (width < 800) await page.getByRole("button", { name: "Mở điều hướng" }).click();
    await nav.getByRole("link", { name: "Rút tiền", exact: true }).click();
    await expect(page).toHaveURL(/\/partner\/withdrawals$/);
    if (width < 800) await page.getByRole("button", { name: "Mở điều hướng" }).click();
    await expect(nav.getByRole("link", { name: "Rút tiền", exact: true })).toHaveAttribute("aria-current", "page");
    if (width < 800) await page.keyboard.press("Escape");
    if (width < 800) await page.getByRole("button", { name: "Mở điều hướng" }).click();
    await nav.getByRole("link", { name: "Cài đặt", exact: true }).click();
    await expect(page).toHaveURL(/\/partner\/settings$/);
    await page.getByRole("textbox", { name: "Tên Studio hoặc doanh nghiệp", exact: true }).fill("Updated Alpha");
    await page.getByRole("button", { name: "Lưu thay đổi" }).dblclick();
    await expect(page.getByRole("status").filter({ hasText: "Đã lưu thông tin Studio." })).toBeVisible();
    const state = await (await request.get("http://127.0.0.1:3197/__partner_state")).json();
    expect(state.partners.find((item: { id: string }) => item.id === b).studio_name).toBe("Studio Beta");
    expect(state.partners.find((item: { id: string }) => item.id === a).studio_name).toBe("Updated Alpha");
    expect(state.members).toHaveLength(2);
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Tên Studio hoặc doanh nghiệp", exact: true })).toHaveValue("Updated Alpha");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: info.outputPath("settings.png"), fullPage: true });
    await page.goto(`/partner?partner=${foreign}`);
    await expect(page.getByRole("alert").filter({ hasText: "Không có quyền truy cập Studio này." })).toBeVisible();
    await page.goto(`/partner?partner=${b}`);
    await expect(page.getByRole("alert").filter({ hasText: "Không có quyền truy cập Studio này." })).toBeVisible();
    const denied = await page.request.post("/api/partner/settings", { headers: { origin: baseURL! }, data: {
      partnerId: b, studioName: "Hacked", contactName: "Contact", email: "studio@example.test", phone: "0900123456", website: "",
    } });
    expect(denied.status()).toBe(403);
    expect(errors).toEqual([]);
  });
}
test("non-active owners and all legacy non-owner roles are denied; safe settings retry", async ({ page, context, baseURL, request }) => {
  await signIn(context, baseURL!);
  for (const status of ["pending", "suspended", "rejected"]) {
    await seed(request, "owner", status);
    await page.goto(`/partner/settings?partner=${a}`);
    await expect(page.locator(".partner-dashboard")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Lưu thay đổi" })).toHaveCount(0);
  }
  for (const role of ["manager", "designer", "sales"]) {
    await seed(request, role);
    await page.goto(`/partner/settings?partner=${a}`);
    await expect(page.locator(".partner-dashboard")).toHaveCount(0);
    await expect(page.getByRole("alert").filter({ hasText: "Không xác định được tài khoản chủ đối tác duy nhất." })).toBeVisible();
    const response = await page.request.post("/api/partner/settings", { headers: { origin: baseURL! }, data: {
      partnerId: a, studioName: "Hacked", contactName: "Contact", email: "studio@example.test", phone: "0900123456", website: "",
    } });
    expect(response.status()).toBe(403);
  }
  await seed(request);
  await page.goto(`/partner/settings?partner=${a}`);
  let first = true;
  await page.route("**/api/partner/settings", async (route) => {
    if (!first) return route.continue();
    first = false;
    return route.fulfill({ status: 503, json: { error: "Không xác nhận được thay đổi. Hãy tải lại hoặc thử lưu lại." } });
  });
  await page.getByLabel("Tên Studio hoặc doanh nghiệp").fill("Retried Alpha");
  await page.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Không xác nhận được thay đổi." })).toBeVisible();
  await page.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đã lưu thông tin Studio." })).toBeVisible();
});
test("English workspace retains language on main website and personal account navigation", async ({ page, context, baseURL, request }) => {
  await seed(request);
  await signIn(context, baseURL!);
  await context.addCookies([{ name: "cardora_locale", value: "en", url: baseURL! }]);
  await page.goto("/partner");
  await expect(page.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
  const sidebar = page.locator(".partner-desktop-sidebar");
  await expect(sidebar.getByRole("link", { name: "Customers", exact: true })).toBeVisible();
  await sidebar.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(page.getByLabel("Contact person")).toHaveValue("Studio Contact");
  await expect(page.getByRole("button", { name: "Save changes" })).toBeVisible();
  await sidebar.getByRole("link", { name: "Back to Cardora" }).click();
  expect((await context.cookies()).find((cookie) => cookie.name === "cardora_locale")?.value).toBe("en");
  await page.goto("/partner");
  await expect(page.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
  await sidebar.getByRole("link", { name: "Personal account" }).click();
  await expect(page).toHaveURL(/\/tai-khoan$/);
  expect(await page.evaluate(() => document.documentElement.lang)).toBe("en");
});

test("ambiguous legacy owner records fail closed without deleting organizations or memberships", async ({ page, context, baseURL, request }) => {
  await seed(request);
  const state = await (await request.get("http://127.0.0.1:3197/__partner_state")).json();
  state.partners.find((item: { id: string }) => item.id === b).created_by = owner;
  state.members.find((item: { partner_id: string }) => item.partner_id === b).role = "owner";
  expect((await request.post("http://127.0.0.1:3197/__partner_seed", { data: state })).ok()).toBe(true);
  await signIn(context, baseURL!);
  await page.goto("/partner");
  await expect(page.getByRole("alert").filter({ hasText: "Không xác định được tài khoản chủ đối tác duy nhất." })).toBeVisible();
  await expect(page.locator(".partner-dashboard")).toHaveCount(0);
  await expect(page.locator("#main-content")).not.toContainText("Studio Beta");
  const preserved = await (await request.get("http://127.0.0.1:3197/__partner_state")).json();
  expect(preserved.partners).toHaveLength(3);
  expect(preserved.members).toHaveLength(2);
});

for (const locale of ["vi", "en"] as const) for (const width of [1440, 390]) {
  test(`${locale} polished overview uses authoritative cards and contextual referral actions at ${width}px`, async ({ page, context, baseURL, request }, info) => {
    await seed(request);
    const state = await (await request.get("http://127.0.0.1:3197/__partner_state")).json();
    state.commissions = { [a]: { rateBps: 1250, eligibleSales: 349000, earnedCommissions: 43625, attributedOrders: 1, entries: [] } };
    state.withdrawals = { [a]: {
      config: { minimumAmount: 1, feeAmount: 0, holdingDays: 0 },
      balance: { grossEarned: 43625, reversed: -43625, netEarned: 0, holding: 0, available: -200000, reserved: 0, paid: 200000 },
      bank: null, requests: [],
    } };
    expect((await request.post("http://127.0.0.1:3197/__partner_seed", { data: state })).ok()).toBe(true);
    await signIn(context, baseURL!);
    await context.addCookies([{ name: "cardora_locale", value: locale, url: baseURL! }]);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/partner");
    const cards = page.locator(".partner-metrics > .partner-metric");
    await expect(cards).toHaveCount(5);
    await expect(cards.locator(".partner-metric-icon svg")).toHaveCount(5);
    const money = (amount: number) => new Intl.NumberFormat(locale === "en" ? "en-US" : "vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(amount);
    await expect(cards.nth(2).locator("p")).toHaveText(money(349000));
    await expect(cards.nth(3).locator("p")).toHaveText(money(43625));
    await expect(cards.nth(4).locator("p")).toHaveText(money(-200000));
    await expect(cards.nth(4)).toHaveCSS("background-color", "rgb(121, 46, 61)");
    await expect(cards.nth(4).locator("p")).toHaveCSS("color", "rgb(255, 255, 255)");
    await expect(page.locator(".partner-current-rate strong")).toHaveText(locale === "en" ? "12.5%" : "12,5%");
    await expect(page.locator(".partner-personal-note")).toHaveCount(0);
    await expect(page.locator(".partner-empty-state")).toContainText(locale === "en" ? "No matching commission transactions." : "Không có giao dịch hoa hồng phù hợp.");
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (value: string) => sessionStorage.setItem("polishCopied", value) } });
      Object.defineProperty(navigator, "share", { configurable: true, value: async ({ url }: { url: string }) => sessionStorage.setItem("polishShared", url) });
    });
    const copyCode = page.getByRole("button", { name: locale === "en" ? "Copy referral code" : "Sao chép mã giới thiệu", exact: true });
    await copyCode.click();
    await expect(copyCode.locator("..").getByRole("status")).toHaveText(locale === "en" ? "Referral code copied." : "Đã sao chép mã giới thiệu.");
    expect(await page.evaluate(() => sessionStorage.getItem("polishCopied"))).toBe("ST1234567890ABCDEF");
    await expect(copyCode.locator("..").getByRole("status")).toHaveCount(0);
    const copyLink = page.getByRole("button", { name: locale === "en" ? "Copy link" : "Sao chép liên kết", exact: true });
    const url = await page.getByLabel(locale === "en" ? "Referral link" : "Liên kết giới thiệu").inputValue();
    await copyLink.click();
    await expect(copyLink.locator("..").getByRole("status")).toHaveText(locale === "en" ? "Referral link copied." : "Đã sao chép liên kết giới thiệu.");
    expect(await page.evaluate(() => sessionStorage.getItem("polishCopied"))).toBe(url);
    await page.getByRole("button", { name: locale === "en" ? "Share link" : "Chia sẻ liên kết", exact: true }).click();
    expect(await page.evaluate(() => sessionStorage.getItem("polishShared"))).toBe(url);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); window.scrollTo(0, 0); });
    await page.screenshot({ path: info.outputPath("polished-overview.png"), fullPage: true });
    if (width === 1440) {
      await page.setViewportSize({ width: 1920, height: 1080 });
      expect((await page.locator(".partner-dashboard").boundingBox())!.width).toBeLessThanOrEqual(1440);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await page.locator(".partner-quick-actions").getByRole("link", { name: locale === "en" ? "Add customer" : "Thêm khách hàng", exact: true }).click();
    await expect(page).toHaveURL(/\/partner\/customers\?new=1$/);
    await expect(page.getByLabel(locale === "en" ? "Bride's name" : "Tên cô dâu", { exact: true })).toBeVisible();
    await page.goto("/partner");
    await page.locator(".partner-quick-actions").getByRole("link", { name: locale === "en" ? "Create an invitation" : "Tạo thiệp", exact: true }).click();
    await expect(page).toHaveURL(/\/partner\/customers$/);
    await expect(page.getByRole("group", { name: locale === "en" ? "Customer source" : "Nguồn khách hàng", exact: true })).toBeVisible();
    await expect(page.getByRole("textbox", { name: locale === "en" ? "Search by name or phone" : "Tìm tên hoặc số điện thoại", exact: true })).toBeVisible();
  });
}
