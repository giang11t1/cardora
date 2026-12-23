import { expect, test, type APIRequestContext, type BrowserContext } from "@playwright/test";

test.skip(process.env.CARDORA_PARTNER_UI_TEST !== "true", "Requires the isolated local partner fixture, never live Supabase.");
test.describe.configure({ mode: "serial" });

const owner = "11111111-1111-4111-8111-111111111111";
const admin = "33333333-3333-4333-8333-333333333333";
const partnerId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const receiptImage = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lS8AAAAASUVORK5CYII=", "base64");
const receiptFile = { name: "receipt.png", mimeType: "image/png", buffer: receiptImage };
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
async function signIn(context: BrowserContext, baseURL: string, id: string, locale: string) {
  const user = { id, aud: "authenticated", role: "authenticated", email: `${id}@example.test`, user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const token = `${encode({ alg: "HS256" })}.${encode({ sub: id, exp: expires, role: "authenticated" })}.signature`;
  await context.addCookies([
    { name: "sb-127-auth-token", value: `base64-${encode({ access_token: token, refresh_token: "mock", expires_at: expires, token_type: "bearer", user })}`, url: baseURL },
    { name: "cardora_locale", value: locale, url: baseURL },
  ]);
}
async function seed(request: APIRequestContext, risk = false) {
  const partner = { id: partnerId, studio_name: "Payout Studio", referral_code: "ST1234567890ABCDEF", contact_name: "Studio Owner",
    contact_email: "studio@example.test", contact_phone: "0900123456", website_url: null, logo_url: null, status: "active",
    created_by: owner, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z", terms_version: "foundation-v1",
    terms_accepted_at: "2026-12-01T00:00:00Z", approved_by: admin, approved_at: "2026-12-02T00:00:00Z",
    rejected_by: null, rejected_at: null, rejection_reason: null, suspended_by: null, suspended_at: null, suspension_reason: null };
  const bank = { bankName: "Example Bank", accountNumber: "1234567890", accountHolder: "STUDIO OWNER" };
  const riskRequest = (id: string, requestedAmount: number, status: "pending" | "processing") => ({
    id, partnerId, partnerName: "Payout Studio", requestedAmount, feeAmount: 0, netAmount: requestedAmount,
    currency: "VND", bank, status, createdAt: "2026-12-01T00:00:00Z",
    processingAt: status === "processing" ? "2026-12-02T00:00:00Z" : null, completedAt: null,
    processingAdmin: status === "processing" ? admin : null, transferReference: null, reason: "Reversal", reconciliationRequired: true,
    history: [{ from: null, to: "pending", at: "2026-12-01T00:00:00Z", actor: owner, reason: null, acknowledged: false },
      ...(status === "processing" ? [{ from: "pending", to: "processing", at: "2026-12-02T00:00:00Z", actor: admin, reason: null, acknowledged: false }] : [])],
  });
  const withdrawalData = {
    config: { minimumAmount: 1, feeAmount: 0, holdingDays: 0 },
    balance: { grossEarned: 113400, reversed: 0, netEarned: 113400, holding: 0, available: 113400, reserved: 0, paid: 0 },
    bank: { ...bank, updatedAt: "2026-12-01T00:00:00Z" },
    requests: risk ? [
      riskRequest("11111111-aaaa-4111-8111-111111111111", 450000, "processing"),
      riskRequest("22222222-aaaa-4222-8222-222222222222", 350000, "processing"),
      riskRequest("33333333-aaaa-4333-8333-333333333333", 500000, "pending"),
    ] : [],
  };
  if (risk) withdrawalData.balance = { grossEarned: 2000000, reversed: -750000, netEarned: 1250000, holding: 0, available: -50000, reserved: 1300000, paid: 0 };
  const response = await request.post("http://127.0.0.1:3197/__partner_seed", { data: {
    partners: [partner], members: [{ partner_id: partnerId, user_id: owner, role: "owner" }], withdrawals: { [partnerId]: withdrawalData },
  } });
  expect(response.ok()).toBe(true);
}
const words = {
  vi: { title: "Rút tiền", amount: "Số tiền rút (VND)", submit: "Gửi yêu cầu rút tiền", maximum: "Rút tối đa", cancelReason: "Lý do hủy", cancel: "Hủy yêu cầu",
    bank: "Ngân hàng", number: "Số tài khoản", holder: "Chủ tài khoản", bankSave: "Lưu tài khoản ngân hàng", bankSaved: "Đã lưu tài khoản ngân hàng.",
    admin: "Rút tiền đối tác", detail: "Xem chi tiết", process: "Bắt đầu xử lý", receipt: "Ảnh biên lai chuyển khoản", preview: "Xem trước biên lai", remove: "Xóa biên lai", viewReceipt: "Xem biên lai chuyển khoản", notes: "Ghi chú (không bắt buộc)", confirm: "Tôi xác nhận đã chuyển khoản thủ công.",
    paid: "Đánh dấu đã chi trả", config: "Lưu cấu hình", min: "Tối thiểu (VND)", fee: "Phí (VND)", days: "Thời gian giữ (ngày)",
    available: "Số dư có thể rút", risk: "Cần đối soát trước khi đánh dấu đã chi trả.", reason: "Lý do đối soát",
    ack: "Tôi đã đối soát và chấp nhận rủi ro.", rejectReason: "Lý do từ chối", reject: "Từ chối yêu cầu", noTransfer: "Tôi xác nhận chưa chuyển tiền.",
    status: "Trạng thái", from: "Từ ngày", to: "Đến ngày", info: "Yêu cầu rút tiền của bạn sẽ được Cardora phản hồi trong vòng 48 giờ kể từ khi gửi yêu cầu." },
  en: { title: "Withdrawals", amount: "Withdrawal amount (VND)", submit: "Request withdrawal", maximum: "Withdraw maximum", cancelReason: "Cancellation reason", cancel: "Cancel request",
    bank: "Bank", number: "Account number", holder: "Account holder", bankSave: "Save bank account", bankSaved: "Bank account saved.",
    admin: "Partner withdrawals", detail: "View details", process: "Start processing", receipt: "Transfer receipt image", preview: "Receipt preview", remove: "Remove receipt", viewReceipt: "View transfer receipt", notes: "Notes (optional)", confirm: "I confirm that I have transferred the money manually.",
    paid: "Mark paid", config: "Save settings", min: "Minimum (VND)", fee: "Fee (VND)", days: "Holding period (days)",
    available: "Available withdrawal balance", risk: "Reconciliation is required before marking this paid.", reason: "Reconciliation reason",
    ack: "I have reconciled this request and accept the risk.", rejectReason: "Rejection reason", reject: "Reject request", noTransfer: "I confirm that no transfer has been made.",
    status: "Status", from: "From date", to: "To date", info: "Cardora will respond to your withdrawal request within 48 hours of submission." },
};

for (const locale of ["vi", "en"] as const) for (const width of [1440, 390]) {
  test(`${locale} partner withdrawals and manual admin payout at ${width}px`, async ({ page, context, browser, baseURL, request }, testInfo) => {
    test.setTimeout(120000);
    const text = words[locale];
    await seed(request);
    await signIn(context, baseURL!, owner, locale);
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/partner/withdrawals");
    await expect(page.getByRole("heading", { name: text.title, exact: true })).toBeVisible();
    await expect(page.locator(".partner-withdrawal-balances > div")).toHaveCount(4);
    await expect(page.locator(".partner-withdrawal-info")).toHaveText(text.info);
    await expect(page.locator(".partner-withdrawal-balances")).not.toContainText(locale === "en" ? "On hold" : "Đang giữ");
    await expect(page.locator(".partner-withdrawal-info")).not.toContainText(locale === "en" ? "transfer" : "chuyển khoản");
    const money = (amount: number) => new Intl.NumberFormat(locale === "en" ? "en-US" : "vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(amount);
    await expect(page.locator(".partner-withdrawal-balances > div").filter({ hasText: text.available })).toHaveText(new RegExp("113[,.]400"));
    await expect(page.locator(".partner-withdrawal-request:visible")).toContainText("7890");
    await expect(page.locator(".partner-withdrawal-request:visible")).not.toContainText("1234567890");
    const requestForm = page.locator(".partner-withdrawal-request:visible");
    await expect(requestForm.getByLabel(text.amount)).toBeEnabled();
    await expect(requestForm.getByLabel(text.amount)).toHaveValue("");
    await expect(requestForm.getByRole("button", { name: text.submit })).toBeDisabled();
    await expect(requestForm.getByRole("button", { name: text.maximum })).toBeEnabled();
    await requestForm.getByLabel(text.amount).fill("0");
    await expect(requestForm.getByRole("button", { name: text.submit })).toBeDisabled();
    await requestForm.getByLabel(text.amount).fill("-1");
    await expect(requestForm.getByRole("button", { name: text.submit })).toBeDisabled();
    await requestForm.getByLabel(text.amount).fill("1.5");
    await expect(requestForm.getByRole("button", { name: text.submit })).toBeDisabled();
    await requestForm.getByLabel(text.amount).fill("113401");
    await expect(requestForm.getByRole("button", { name: text.submit })).toBeDisabled();
    await requestForm.getByRole("button", { name: text.maximum }).click();
    await expect(requestForm.getByLabel(text.amount)).toHaveValue("113400");
    await expect(requestForm.getByRole("button", { name: text.submit })).toBeEnabled();
    await requestForm.getByLabel(text.amount).fill("");
    await expect(requestForm.getByRole("button", { name: text.submit })).toBeDisabled();
    await page.screenshot({ path: testInfo.outputPath(`withdrawals-${locale}-${width}.png`), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    await page.goto("/partner/settings");
    await page.getByLabel(text.bank, { exact: true }).fill("New Bank");
    await page.getByLabel(text.number, { exact: true }).fill("9876543210");
    await page.getByLabel(text.holder, { exact: true }).fill("STUDIO OWNER");
    await page.getByRole("button", { name: text.bankSave }).click();
    await expect(page.getByRole("status").filter({ hasText: text.bankSaved })).toBeVisible();
    await page.goto("/partner/withdrawals");
    await expect(page.locator(".partner-withdrawal-request:visible")).toContainText("3210");
    await expect(page.locator(".partner-withdrawal-request:visible")).not.toContainText("9876543210");
    await page.getByLabel(text.amount).fill("113400");
    const keys: string[] = [];
    await page.route("**/api/partner/withdrawals", async (route) => {
      if (route.request().method() === "POST") {
        keys.push(route.request().postDataJSON().idempotencyKey);
        if (keys.length === 1) { await route.abort(); return; }
      }
      await route.continue();
    });
    await page.getByRole("button", { name: text.submit }).click();
    await expect(page.locator(".partner-withdrawal-request:visible [role=alert]")).toBeVisible();
    await page.getByRole("button", { name: text.submit }).click();
    await expect(page.locator(".partner-withdrawal-list article")).toHaveCount(1);
    expect(keys).toHaveLength(2); expect(keys[0]).toBe(keys[1]);
    await page.getByLabel(text.cancelReason).fill("Change amount");
    await page.getByRole("button", { name: text.cancel }).click();
    await expect(page.getByRole("button", { name: text.cancel })).toHaveCount(0);
    await page.getByLabel(text.amount).fill("40000");
    await page.getByRole("button", { name: text.submit }).click();
    await expect(page.locator(".partner-withdrawal-list article")).toHaveCount(2);
    expect(keys[2]).not.toBe(keys[1]);

    const adminContext = await browser.newContext({ baseURL, viewport: { width, height: 900 } });
    try {
      await signIn(adminContext, baseURL!, admin, locale);
      const adminPage = await adminContext.newPage();
      adminPage.on("pageerror", (error) => errors.push(error.message));
      await adminPage.goto("/admin/rut-tien");
      await expect(adminPage.getByRole("heading", { name: text.admin })).toBeVisible();
      await expect(adminPage.locator(".admin-withdrawal-summary > div")).toHaveCount(4);
      const search = adminPage.getByLabel(locale === "en" ? "Search partner or request ID" : "Tìm đối tác hoặc mã yêu cầu");
      await search.fill("no matching partner");
      await expect(adminPage.locator(".admin-withdrawal-list article")).toHaveCount(0);
      await search.fill("payout studio");
      await expect(adminPage.locator(".admin-withdrawal-list article")).toHaveCount(2);
      await search.fill("");
      await adminPage.getByLabel(text.status).selectOption("pending");
      await expect(adminPage.locator(".admin-withdrawal-list article")).toHaveCount(1);
      await adminPage.getByLabel(text.status).selectOption("all");
      await adminPage.getByLabel(text.from, { exact: true }).fill("2000-01-01");
      await adminPage.getByLabel(text.to, { exact: true }).fill("2000-01-02");
      await expect(adminPage.locator(".admin-withdrawal-list article")).toHaveCount(0);
      await adminPage.getByLabel(text.from, { exact: true }).fill("");
      await adminPage.getByLabel(text.to, { exact: true }).fill("");
      await expect(adminPage.locator(".admin-withdrawal-list article")).toHaveCount(2);
      await expect(adminPage.getByLabel(text.min, { exact: true })).toHaveCount(0);
      await expect(adminPage.getByLabel(text.days, { exact: true })).toHaveCount(0);
      const pending = adminPage.locator(".admin-withdrawal-list article").filter({ has: adminPage.locator("p").filter({ hasText: /^₫?\s*40[.,]000\s*₫?\s*·/ }) });
      await expect(pending).toHaveCount(1);
      await pending.getByRole("button", { name: text.detail }).click();
      await expect(adminPage.locator(".admin-withdrawal-review")).toContainText("9876543210");
      await expect(adminPage.locator(".admin-withdrawal-balances > div")).toHaveCount(7);
      await adminPage.screenshot({ path: testInfo.outputPath(`admin-withdrawals-${locale}-${width}.png`), fullPage: true });
      const processed = adminPage.waitForResponse((response) => response.url().endsWith("/api/admin/withdrawals") && response.request().method() === "POST");
      await adminPage.getByRole("button", { name: text.process }).click();
      expect((await processed).ok()).toBe(true);
      await expect(pending.locator(".admin-payment-status")).toHaveText(locale === "en" ? "Processing" : "Đang xử lý");
      await expect(pending.getByRole("button", { name: text.detail })).toBeEnabled();
      await pending.getByRole("button", { name: text.detail }).click();
      await adminPage.getByRole("dialog", { name: locale === "en" ? "Request details" : "Chi tiết yêu cầu" }).getByRole("button", { name: text.paid }).click();
      const paid = adminPage.getByRole("button", { name: text.paid });
      await expect(paid).toBeDisabled();
      await adminPage.getByLabel(text.receipt).setInputFiles(receiptFile);
      await expect(adminPage.getByAltText(text.preview)).toBeVisible();
      await adminPage.getByRole("button", { name: text.remove }).click();
      await expect(adminPage.getByAltText(text.preview)).toHaveCount(0);
      await adminPage.getByLabel(text.receipt).setInputFiles(receiptFile);
      await adminPage.getByLabel(text.notes).fill("Đã chuyển khoản");
      await adminPage.getByLabel(text.confirm).check();
      await expect(paid).toBeEnabled();
      const paidRequest = adminPage.waitForResponse((response) => response.url().endsWith("/api/admin/withdrawals/receipt") && response.request().method() === "POST");
      await paid.click();
      const paidResponse = await paidRequest;
      expect(paidResponse.ok()).toBe(true);
      await expect(adminPage.locator(".admin-withdrawal-review")).toHaveCount(0);
      await expect(pending.locator(".admin-payment-status")).toHaveText(locale === "en" ? "Paid" : "Đã thanh toán");
      await pending.getByRole("button", { name: text.detail }).click();
      await expect(adminPage.getByRole("dialog")).toContainText("Đã chuyển khoản");
      const receiptLink = adminPage.getByRole("link", { name: text.viewReceipt });
      await expect(receiptLink).toBeVisible();
      const receiptResponse = await adminPage.request.get((await receiptLink.getAttribute("href"))!, { maxRedirects: 0 });
      expect(receiptResponse.status()).toBe(303);
      const partnerReceiptResponse = await page.request.get((await receiptLink.getAttribute("href"))!, { maxRedirects: 0 });
      expect(partnerReceiptResponse.status()).toBe(403);
      await adminPage.getByRole("dialog").getByRole("button", { name: locale === "en" ? "Close" : "Đóng" }).click();
      expect(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

      await seed(request, true);
      await page.goto("/partner/withdrawals");
      await expect(page.locator(".partner-withdrawal-balances > div").filter({ hasText: text.available })).toContainText(money(-50000));
      await expect(page.locator(".partner-withdrawal-list article")).toHaveCount(3);
      await expect(page.locator(".partner-withdrawal-request:visible").getByRole("button", { name: text.maximum })).toBeDisabled();
      await expect(page.locator(".partner-withdrawal-list article").first()).toContainText("Reversal");
      await adminPage.goto("/admin/rut-tien");
      const risky = (amount: number) => adminPage.locator(".admin-withdrawal-list article").filter({
        has: adminPage.locator("p").filter({ hasText: new RegExp(`^₫?\\s*${String(amount).replace(/(\d{3})$/, "[,.]$1")}\\s*₫?\\s*·`) }),
      });
      await risky(500000).getByRole("button", { name: text.detail }).click();
      await expect(adminPage.getByRole("button", { name: text.process })).toBeDisabled();
      await expect(adminPage.locator(".admin-withdrawal-review")).toContainText(text.risk);
      await adminPage.getByRole("dialog").getByRole("button", { name: locale === "en" ? "Close" : "Đóng" }).click();
      await risky(450000).getByRole("button", { name: text.detail }).click();
      await expect(adminPage.locator(".admin-withdrawal-balances > div").filter({ hasText: text.available })).toContainText(money(-50000));
      await adminPage.getByRole("dialog").getByRole("button", { name: text.paid }).click();
      await adminPage.getByLabel(text.receipt).setInputFiles(receiptFile);
      await adminPage.getByLabel(text.confirm).check();
      await expect(adminPage.getByRole("button", { name: text.paid })).toBeDisabled();
      await adminPage.getByLabel(text.reason).fill("Reconciled reversal");
      await adminPage.getByLabel(text.ack).check();
      const riskPaid = adminPage.waitForResponse((response) => response.url().endsWith("/api/admin/withdrawals/receipt") && response.request().method() === "POST");
      await adminPage.getByRole("button", { name: text.paid }).click();
      const riskPaidResponse = await riskPaid;
      expect(riskPaidResponse.ok()).toBe(true);
      await expect(risky(450000).locator(".admin-payment-status")).toHaveText(locale === "en" ? "Paid" : "Đã thanh toán");
      await risky(450000).getByRole("button", { name: text.detail }).click();
      await expect(adminPage.getByRole("dialog")).toContainText("Reconciled reversal");
      await adminPage.getByRole("dialog").getByRole("button", { name: locale === "en" ? "Close" : "Đóng" }).click();
      await expect(risky(350000).getByRole("button", { name: text.detail })).toBeEnabled();
      await risky(350000).getByRole("button", { name: text.detail }).click();
      await adminPage.getByRole("dialog").getByRole("button", { name: text.reject }).click();
      await adminPage.getByLabel(text.rejectReason).fill("No bank transfer");
      await expect(adminPage.getByRole("button", { name: text.reject })).toBeDisabled();
      await adminPage.getByLabel(text.noTransfer).check();
      const rejected = adminPage.waitForResponse((response) => response.url().endsWith("/api/admin/withdrawals") && response.request().method() === "POST");
      await adminPage.getByRole("button", { name: text.reject }).click();
      const rejectedResponse = await rejected;
      expect(rejectedResponse.ok()).toBe(true);
      expect(rejectedResponse.request().postDataJSON()).toMatchObject({ action: "reject", confirmNoTransfer: true, reason: "No bank transfer" });
      await expect(risky(350000).locator(".admin-payment-status")).toHaveText(locale === "en" ? "Rejected" : "Đã từ chối");
    } finally { await adminContext.close(); }
    expect(errors).toEqual([]);
  });
}
