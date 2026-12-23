import { expect, test, type BrowserContext } from "@playwright/test";

const owner = "11111111-1111-4111-8111-111111111111";
const admin = "33333333-3333-4333-8333-333333333333";
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
test.skip(process.env.CARDORA_PARTNER_UI_TEST !== "true", "Requires the isolated local partner mock service, never a live Supabase project.");
test.describe.configure({ mode: "serial" });

async function signIn(context: BrowserContext, baseURL: string, id: string) {
  const user = { id, aud: "authenticated", role: "authenticated", email: `${id}@example.test`, user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const token = `${encode({ alg: "HS256" })}.${encode({ sub: id, exp: expires, role: "authenticated" })}.signature`;
  await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode({ access_token: token, refresh_token: "mock", expires_at: expires, token_type: "bearer", user })}`, url: baseURL }]);
}
test.beforeEach(async ({ request }) => {
  const result = await request.post("http://127.0.0.1:3197/__partner_reset");
  expect(result.ok()).toBe(true);
});

for (const width of [1440, 390]) {
  test(`registration, duplicate submission, admin approval and suspension at ${width}px`, async ({ page, context, baseURL, browser, request }, testInfo) => {
    test.setTimeout(60000);
    await signIn(context, baseURL!, owner);
    await page.setViewportSize({ width, height: 844 });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    await page.locator("#partner").getByRole("link", { name: "Trở thành đối tác" }).click();
    await expect(page).toHaveURL(/\/partner\/register$/);
    await expect(page.locator(".partner-onboarding").getByText("Cardora sẽ phản hồi yêu cầu rút tiền trong vòng 48 giờ.")).toBeVisible();
    await expect(page.getByLabel("Các bước trở thành đối tác").locator("li[aria-current=step]")).toContainText("Đăng ký");
    const terms = page.locator("details.partner-terms");
    await expect(terms).not.toHaveAttribute("open", "");
    await terms.locator("summary").click();
    await expect(terms).toHaveAttribute("open", "");
    await terms.locator("summary").click();
    await expect(page.getByLabel("Tên Studio hoặc doanh nghiệp")).toHaveAttribute("required", "");
    await expect(page.getByLabel("Tôi đồng ý với điều khoản đăng ký đối tác.")).toHaveAttribute("required", "");
    await page.getByLabel("Tên Studio hoặc doanh nghiệp").fill("Studio Partner Test");
    await page.getByRole("textbox", { name: "Người liên hệ", exact: true }).fill("Studio Owner");
    await page.getByLabel("Email liên hệ").fill("studio@example.test");
    await page.getByRole("textbox", { name: "Số điện thoại", exact: true }).fill("+84 900 123 456");
    await page.getByLabel("Website hoặc liên kết mạng xã hội (không bắt buộc)").fill("https://studio.example.test");
    await page.getByLabel("Tôi đồng ý với điều khoản đăng ký đối tác.").check();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: testInfo.outputPath("registration.png"), fullPage: true });
    let submissions = 0;
    page.on("request", (req) => { if (req.url().endsWith("/api/partner/register")) submissions++; });
    await page.getByRole("button", { name: "Gửi đơn đăng ký", exact: true }).dblclick();
    await expect(page).toHaveURL(/\/partner$/);
    await expect(page.getByRole("heading", { name: "Đơn đăng ký đang chờ phê duyệt" })).toBeVisible();
    expect(submissions).toBe(1);
    const state = await (await request.get("http://127.0.0.1:3197/__partner_state")).json();
    expect(state.partners).toHaveLength(1);
    expect(state.members).toHaveLength(1);
    expect(state.members[0].role).toBe("owner");
    await page.reload();
    await expect(page.getByRole("heading", { name: "Đơn đăng ký đang chờ phê duyệt" })).toBeVisible();
    await expect(page.getByLabel("Các bước trở thành đối tác").locator("li[aria-current=step]")).toContainText("Xét duyệt");
    await expect(page.locator(".partner-nav").getByRole("link", { name: "Tài khoản cá nhân" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: testInfo.outputPath("pending-workspace.png"), fullPage: true });
    await page.goto("/");
    await page.locator("#partner").getByRole("link", { name: "Trở thành đối tác" }).click();
    await expect(page).toHaveURL(/\/partner$/);
    const ordinary = await page.request.get("/api/admin/partners");
    expect(ordinary.status()).toBe(403);

    const adminContext = await browser.newContext({ baseURL });
    try {
      await signIn(adminContext, baseURL!, admin);
      const adminPage = await adminContext.newPage();
      await adminPage.goto("/admin/doi-tac");
      await expect(adminPage.getByRole("heading", { name: "Đơn đăng ký đối tác" })).toBeVisible();
      await adminPage.getByRole("button", { name: "Xử lý đơn" }).click();
      await adminPage.getByRole("button", { name: "Phê duyệt", exact: true }).click();
      await expect(adminPage.getByRole("status").filter({ hasText: "Đã lưu quyết định đối tác." })).toBeVisible();
      await page.reload();
      await expect(page.locator(".partner-status")).toHaveText("Đang hoạt động");
      await page.goto("/");
      await page.locator("#partner").getByRole("link", { name: "Trở thành đối tác" }).click();
      await expect(page).toHaveURL(/\/partner$/);
      await expect(page.locator(".partner-studio-summary").getByRole("heading", { name: "Studio Partner Test" })).toBeVisible();
      await expect(page.locator("#main-content:visible")).not.toContainText("Tài khoản và thiệp cá nhân của bạn vẫn được giữ nguyên.");
      await adminPage.getByRole("button", { name: "Xử lý đơn" }).click();
      await adminPage.getByLabel("Lý do từ chối hoặc tạm ngưng").fill("Verification needed");
      await adminPage.getByRole("button", { name: "Tạm ngưng", exact: true }).click();
      await expect(adminPage.getByRole("status").filter({ hasText: "Đã lưu quyết định đối tác." })).toBeVisible();
      await page.reload();
      await expect(page.getByRole("heading", { name: "Quyền đối tác đã bị tạm ngưng" })).toBeVisible();
      await page.goto("/");
      await page.locator("#partner").getByRole("link", { name: "Trở thành đối tác" }).click();
      await expect(page.getByRole("heading", { name: "Quyền đối tác đã bị tạm ngưng" })).toBeVisible();
      await expect(page.locator(".partner-nav").getByRole("link", { name: "Studio Partner Test" })).toHaveCount(0);
      await expect(page.locator("#main-content:visible")).toContainText("Verification needed");
      const result = await (await request.get("http://127.0.0.1:3197/__partner_state")).json();
      expect(result.partners[0].approved_by).toBe(admin);
      expect(result.partners[0].suspended_by).toBe(admin);
    } finally { await adminContext.close(); }
    expect(errors).toEqual([]);
  });
}

test("unauthenticated partner access redirects to existing login and English registration is available", async ({ page, context, baseURL }) => {
  await page.goto("/");
  await page.locator("#partner").getByRole("link", { name: "Trở thành đối tác" }).click();
  await expect(page).toHaveURL(/\/dang-nhap\?/);
  expect(new URL(page.url()).searchParams.get("next")).toBe("/partner/register");
  await signIn(context, baseURL!, owner);
  await context.addCookies([{ name: "cardora_locale", value: "en", url: baseURL! }]);
  await page.goto("/partner/register");
  await expect(page.getByRole("heading", { name: "Register as a Studio Partner" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Submit application" })).toBeVisible();
  await expect(page.getByLabel("I accept the partner registration terms.")).toBeVisible();
  await expect(page.getByText("Cardora will respond to withdrawal requests within 48 hours.")).toBeVisible();
  await expect(page.getByLabel("Steps to become a partner")).toContainText("Start earning");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("ambiguous registration retries preserve the original application and admin rejection is visible", async ({ page, context, baseURL, browser, request }) => {
  await signIn(context, baseURL!, owner);
  await page.goto("/partner/register");
  await page.getByLabel("Tên Studio hoặc doanh nghiệp").fill("Retry Studio");
  await page.getByRole("textbox", { name: "Người liên hệ", exact: true }).fill("Studio Owner");
  await page.getByLabel("Email liên hệ").fill("studio@example.test");
  await page.getByRole("textbox", { name: "Số điện thoại", exact: true }).fill("0900123456");
  await page.getByLabel("Tôi đồng ý với điều khoản đăng ký đối tác.").check();
  let first = true;
  await page.route("**/api/partner/register", async (route) => {
    if (!first) return route.continue();
    first = false;
    await route.fetch();
    return route.fulfill({ status: 503, json: { error: "Không xác nhận được đơn đăng ký. Hãy thử lại; đơn hiện có sẽ được giữ nguyên." } });
  });
  await page.getByRole("button", { name: "Gửi đơn đăng ký", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Không xác nhận được đơn đăng ký." })).toBeVisible();
  const original = await (await request.get("http://127.0.0.1:3197/__partner_state")).json();
  expect(original.partners).toHaveLength(1);
  await page.getByRole("button", { name: "Gửi đơn đăng ký", exact: true }).click();
  await expect(page).toHaveURL(/\/partner$/);
  const afterRetry = await (await request.get("http://127.0.0.1:3197/__partner_state")).json();
  expect(afterRetry.partners[0].id).toBe(original.partners[0].id);
  expect(afterRetry.members).toHaveLength(1);
  const adminContext = await browser.newContext({ baseURL });
  try {
    await signIn(adminContext, baseURL!, admin);
    const adminPage = await adminContext.newPage();
    await adminPage.goto("/admin/doi-tac");
    await adminPage.getByRole("button", { name: "Xử lý đơn" }).click();
    await adminPage.getByLabel("Lý do từ chối hoặc tạm ngưng").fill("Business details need verification");
    await adminPage.getByRole("button", { name: "Từ chối", exact: true }).click();
    await expect(adminPage.getByRole("status").filter({ hasText: "Đã lưu quyết định đối tác." })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Đơn đăng ký chưa được chấp thuận" })).toBeVisible();
    await expect(page.locator("#main-content")).toContainText("Business details need verification");
  } finally { await adminContext.close(); }
});
