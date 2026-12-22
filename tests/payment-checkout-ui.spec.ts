import { expect, test, type Locator, type Page } from "@playwright/test";

const owner = "11111111-1111-4111-8111-111111111111";
const preparation = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const order = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const user = { id: owner, aud: "authenticated", role: "authenticated", user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const token = `${encode({ alg: "HS256" })}.${encode({ sub: owner, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.signature`;
const session = { access_token: token, refresh_token: "mock", expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: "bearer", user };
async function startCheckout(dialog: Locator, confirm = true) {
  await dialog.getByRole("button", { name: "Thanh toán & Xuất bản" }).click();
  if (confirm) {
    await dialog.getByRole("button", { name: "Xác nhận chọn gói" }).click();
  }
}
async function enableRsvp(page: Page) {
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích", exact: true }).click();
  await page.getByRole("checkbox", { name: /Xác nhận tham dự/ }).check();
}

test.skip(process.env.NEXT_PUBLIC_CARDORA_DEV_PAYMENTS !== "true" || process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:3197",
  "Requires the isolated development server and mock Supabase configuration.");

test.beforeEach(async ({ context }) => {
  await context.route("**/api/payments/status", (route) => route.fulfill({ status: 503, json: {} }));
  await context.route("**/api/invitations/*/publication", (route) => route.fulfill({ json: {
    invitationId: new URL(route.request().url()).pathname.split("/")[3], status: "draft", slug: null,
    updatedAt: "2026-12-11T00:00:00Z", draftRevision: "2026-12-11T00:00:00Z",
    publishedRevision: null, plan: null, expiresAt: null, paid: false, expired: false,
  } }));
});

test("development checkout shows the real-provider payload and resumes without another preparation", async ({ page, context, baseURL }) => {
  let saved: Record<string, unknown> | null = null;
  let linked = false, prepares = 0, creates = 0;
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (value: string) => { (window as unknown as { copiedAccount: string }).copiedAccount = value; } } });
    Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
    Object.defineProperty(navigator, "share", { configurable: true, value: async ({ files }: { files: File[] }) => {
      const image = await createImageBitmap(files[0]);
      const canvas = document.createElement("canvas");
      canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      (window as unknown as { sharedQr: object }).sharedQr = { name: files[0].name, type: files[0].type,
        width: image.width, height: image.height, corner: Array.from(context.getImageData(0, 0, 1, 1).data) };
    } });
  });
  await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: baseURL }]);
  await page.route("http://127.0.0.1:3197/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, PATCH, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    let result: unknown = {};
    if (url.pathname === "/auth/v1/user") result = user;
    else if (url.pathname === "/rest/v1/rpc/check_wedding_slug_available") result = true;
    else if (url.pathname === "/rest/v1/payment_orders") result = [];
    else if (url.pathname === "/rest/v1/payment_preparations") result = linked ? [{ id: preparation, plan_key: "premium", wedding_slug: "minh-an-thanh-ha", payment_order_id: order, status: "active", expires_at: "2099-01-01T00:00:00Z" }] : [];
    else if (url.pathname === "/rest/v1/invitations") {
      if (request.method() === "POST") saved = { ...request.postDataJSON(), status: "draft", updated_at: "2026-12-11T00:00:00Z", draft_revision: "2026-12-11T00:00:00Z" };
      if (request.method() === "PATCH") saved = { ...saved, ...request.postDataJSON(), updated_at: "2026-12-11T00:00:00Z", draft_revision: "2026-12-11T00:00:00Z" };
      result = request.headers().accept?.includes("application/vnd.pgrst.object") ? saved : saved ? [saved] : [];
    }
    return route.fulfill({ status: 200, headers, json: result });
  });
  await page.route("**/api/payments/prepare", async (route) => {
    prepares++;
    expect(route.request().postDataJSON()).toMatchObject({ plan: "premium", assetMap: {} });
    await route.fulfill({ json: { preparationId: preparation } });
  });
  await page.route("**/api/payments/create", async (route) => {
    creates++;
    expect(route.request().postDataJSON()).toEqual({ preparationId: preparation });
    linked = true;
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.fulfill({ json: { orderId: order, orderCode: 12345678901234, amount: 249000, currency: "VND",
      checkoutUrl: "https://pay.payos.vn/mock", qrCode: "actual-test-payos-qr", accountNumber: "00CARD1234567890",
      bin: "970422", bankName: "Provider bank", accountName: "Provider holder", description: "Exact provider description",
      expiresAt: new Date(Date.now() + 6000).toISOString(), status: "pending" } });
  });
  await page.goto("/editor/hy-su");
  await enableRsvp(page);
  await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
  const dialog = page.locator(".publishing-dialog");
  await expect(dialog.locator("p.publishing-notice")).toHaveCount(0);
  await expect(dialog).not.toContainText("Thanh toán an toàn qua payOS để xuất bản thiệp.");
  const recovery = dialog.getByRole("button", { name: "Kiểm tra đơn thanh toán hiện có" });
  await expect(recovery).toBeVisible();
  expect(await recovery.evaluate((button) => button.previousElementSibling?.textContent)).toBe("Chọn gói phù hợp để xuất bản tấm thiệp của riêng bạn.");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(recovery).toBeVisible();
  expect(await recovery.evaluate((button) => button.previousElementSibling?.textContent)).toBe("Chọn gói phù hợp để xuất bản tấm thiệp của riêng bạn.");
  await page.setViewportSize({ width: 1440, height: 1000 });
  for (const price of ["129.000đ", "249.000đ", "349.000đ"]) {
    await expect(dialog).toContainText(price);
  }
  await expect(dialog.getByRole("button", { name: "Thanh toán & Xuất bản" })).toBeEnabled();
  await startCheckout(dialog);
  await expect(dialog.getByRole("button", { name: "Đang tạo hoặc đối soát đơn payOS…" })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Đóng", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("heading", { name: "Thanh toán thiệp cưới" })).toBeVisible();
  await expect(dialog).toContainText("249.000đ");
  await expect(dialog).toContainText("12345678901234");
  await expect(dialog).toContainText("Chế độ phát triển – giao dịch thật. Không chuyển tiền.");
  await expect(dialog).toContainText("Quét mã QR bằng ứng dụng ngân hàng để thanh toán");
  await expect(dialog).toContainText("Thanh toán an toàn qua payOS");
  await expect(dialog.getByRole("button", { name: "Sao chép", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Đổi gói dịch vụ" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Hủy thanh toán", exact: true })).toBeVisible();
  await expect(dialog.getByRole("img", { name: "Mã QR payOS thật, không chuyển tiền" })).toBeVisible();
  await expect(dialog).not.toContainText("https://pay.payos.vn/mock");
  await expect(dialog.getByRole("button", { name: "Sao chép đường dẫn payOS" })).toHaveCount(0);
  await expect(dialog.getByRole("link", { name: "Mở trang payOS" })).toHaveCount(0);
  const desktop = await dialog.locator(".publishing-dialog-surface").boundingBox();
  expect(desktop!.width).toBeLessThanOrEqual(500);
  expect(Math.abs(desktop!.x + desktop!.width / 2 - 720)).toBeLessThan(2);
  expect(Math.abs(desktop!.y + desktop!.height / 2 - 500)).toBeLessThan(2);
  const qr = await dialog.getByRole("img", { name: "Mã QR payOS thật, không chuyển tiền" }).boundingBox();
  const download = dialog.getByRole("button", { name: "Tải hình ảnh" });
  const copyAccount = dialog.getByRole("button", { name: "Sao chép STK" });
  const downloadBounds = await download.boundingBox();
  const copyBounds = await copyAccount.boundingBox();
  expect(downloadBounds!.y).toBeGreaterThanOrEqual(qr!.y + qr!.height);
  expect(Math.abs(downloadBounds!.width - copyBounds!.width)).toBeLessThan(1);
  expect(downloadBounds!.y).toBe(copyBounds!.y);
  const transfer = dialog.locator(".payment-transfer-details");
  await expect(transfer).not.toHaveAttribute("open", "");
  await transfer.locator("summary").click();
  await expect(transfer).toContainText("Provider bank");
  await expect(transfer).toContainText("Provider holder");
  await expect(transfer).toContainText("Exact provider description");
  await transfer.getByRole("button", { name: "Sao chép số tiền", exact: true }).click();
  expect(await page.evaluate(() => (window as unknown as { copiedAccount: string }).copiedAccount)).toBe("249000");
  await transfer.locator("summary").click();
  await copyAccount.click();
  expect(await page.evaluate(() => (window as unknown as { copiedAccount: string }).copiedAccount)).toBe("00CARD1234567890");
  await expect(dialog.locator(".payment-qr-copy .payment-qr-toast")).toHaveText("Đã sao chép STK");
  await expect(dialog.locator(".payment-qr-help")).toHaveCount(0);
  await expect(copyAccount.locator("svg.lucide-check")).toBeVisible();
  await download.click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { sharedQr: object }).sharedQr)).toEqual({
    name: "cardora-payos-qr.png", type: "image/png", width: 1024, height: 1024, corner: [255, 255, 255, 255],
  });
  const summary = await dialog.locator(".payment-checkout-summary").boundingBox();
  expect(qr!.width).toBeGreaterThanOrEqual(200);
  expect(summary!.y + summary!.height).toBeLessThan(qr!.y);
  expect(Math.abs(qr!.x + qr!.width / 2 - 720)).toBeLessThan(2);
  await expect(dialog.locator(".payment-countdown").first()).toHaveText(/Thời gian còn lại \(ước tính\): 00:0[1-6]/);
  await expect(dialog.locator(".payment-countdown").first()).toHaveText(/00:00/, { timeout: 10000 });
  await expect(dialog).toContainText("Đồng hồ đã về 00:00; trạng thái chưa được xác minh.");
  await expect(dialog).toContainText("Đang chờ thanh toán...");
  await expect(dialog).toContainText("Hệ thống tự động kiểm tra giao dịch");
  await page.setViewportSize({ width: 390, height: 844 });
  const bounds = await dialog.locator(".publishing-dialog-surface").boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(12);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(378);
  expect(Math.abs(bounds!.y + bounds!.height / 2 - 422)).toBeLessThan(2);
  const mobileQr = await dialog.getByRole("img", { name: "Mã QR payOS thật, không chuyển tiền" }).boundingBox();
  expect(Math.abs(mobileQr!.x + mobileQr!.width / 2 - 195)).toBeLessThan(2);
  expect(mobileQr!.width).toBe(qr!.width);
  await page.setViewportSize({ width: 390, height: 600 });
  expect(await dialog.locator(".publishing-dialog-surface").evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await dialog.getByRole("button", { name: "Đóng", exact: true }).click();
  await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
  const resume = dialog.getByRole("button", { name: "Xem đơn hiện có" });
  const check = dialog.getByRole("button", { name: "Kiểm tra đơn thanh toán hiện có" });
  await expect(resume.or(check)).toBeVisible();
  if (await resume.isVisible()) await resume.click();
  else await check.click();
  await expect(dialog.getByRole("heading", { name: "Thanh toán thiệp cưới" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Sao chép STK" })).toBeEnabled();
  expect(prepares).toBe(1);
  expect(creates).toBe(2);
});

for (const [first, second, firstPrice, secondPrice] of [
  ["Basic", "Premium", 129000, 249000],
  ["Premium", "Luxury", 249000, 349000],
] as const) {
  test(`switches ${first} to ${second} only after verified cancellation`, async ({ page, context, baseURL }) => {
    let saved: Record<string, unknown> | null = null;
    let currentPlan = "", active = false, prepares = 0, creates = 0, cancels = 0, refreshes = 0;
    const secondPreparation = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const secondOrder = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: baseURL }]);
    await page.route("http://127.0.0.1:3197/**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, PATCH, OPTIONS" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      let result: unknown = {};
      if (url.pathname === "/auth/v1/user") result = user;
      else if (url.pathname === "/rest/v1/rpc/check_wedding_slug_available") result = true;
      else if (url.pathname === "/rest/v1/payment_orders") { if (url.searchParams.has("id") && url.searchParams.get("id")?.startsWith("eq.")) refreshes++; result = url.searchParams.has("fulfillment_status") ? [] : [{ id: order, status: "cancelled" }]; }
      else if (url.pathname === "/rest/v1/payment_preparations") {
        const row = { id: creates > 1 ? secondPreparation : preparation, plan_key: currentPlan, wedding_slug: "minh-an-thanh-ha", payment_order_id: creates > 1 ? secondOrder : order, status: active ? "active" : "released", expires_at: "2099-01-01T00:00:00Z" };
        result = request.headers().accept?.includes("application/vnd.pgrst.object") ? row : currentPlan ? [row] : [];
      } else if (url.pathname === "/rest/v1/invitations") {
        if (request.method() === "POST") saved = { ...request.postDataJSON(), status: "draft", updated_at: "2026-12-11T00:00:00Z", draft_revision: "2026-12-11T00:00:00Z" };
        if (request.method() === "PATCH") saved = { ...saved, ...request.postDataJSON(), updated_at: "2026-12-11T00:00:00Z", draft_revision: "2026-12-11T00:00:00Z" };
        result = request.headers().accept?.includes("application/vnd.pgrst.object") ? saved : saved ? [saved] : [];
      }

      return route.fulfill({ status: 200, headers, json: result });
    });
    await page.route("**/api/payments/prepare", async (route) => {
      prepares++;
      currentPlan = route.request().postDataJSON().plan;
      await route.fulfill({ json: { preparationId: prepares === 1 ? preparation : secondPreparation } });
    });
    await page.route("**/api/payments/create", async (route) => {
      creates++;
      expect(route.request().postDataJSON()).toEqual({ preparationId: creates === 1 ? preparation : secondPreparation });
      active = true;
      const amount = currentPlan === "basic" ? 129000 : currentPlan === "premium" ? 249000 : 349000;
      await route.fulfill({ json: { orderId: creates === 1 ? order : secondOrder, orderCode: 12345678901234, amount, currency: "VND", checkoutUrl: "https://pay.payos.vn/mock", qrCode: "mock-qr", expiresAt: "2099-01-01T00:00:00Z", status: "pending" } });
    });
    await page.route("**/api/payments/cancel", async (route) => {
      cancels++;
      expect(route.request().postDataJSON()).toEqual({ orderId: order });
      await new Promise((resolve) => setTimeout(resolve, 200));
      active = false;
      await route.fulfill({ json: { orderId: order, status: "cancelled" } });
    });
    await page.goto("/editor/hy-su");
    if (first === "Premium") await enableRsvp(page);
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    const dialog = page.locator(".publishing-dialog");
    await dialog.locator(".publishing-plan").filter({ has: page.getByText(first, { exact: true }) }).click();
    await expect(dialog.getByRole("button", { name: "Thanh toán & Xuất bản" })).toBeEnabled();
    await startCheckout(dialog, first !== "Basic");
    await expect(dialog).toContainText(firstPrice.toLocaleString("vi-VN") + "đ");
    await dialog.getByRole("button", { name: "Đổi gói dịch vụ" }).click();
    await expect(dialog.getByRole("alertdialog")).toBeVisible();
    expect(cancels).toBe(0);
    await dialog.getByRole("button", { name: "Xác nhận hủy thanh toán" }).click();
    await expect(dialog.getByRole("button", { name: "Đang xác nhận với payOS…" })).toBeDisabled();
    await expect(dialog.locator(".publishing-plan")).toHaveCount(3);
    expect(refreshes).toBe(1);
    await dialog.locator(".publishing-plan").filter({ has: page.getByText(second, { exact: true }) }).click();
    await expect(dialog.getByRole("alertdialog", { name: "Xác nhận chọn gói cao hơn?" })).toBeVisible();
    expect(prepares).toBe(1);
    expect(creates).toBe(1);
    await dialog.getByRole("button", { name: "Xác nhận chọn gói" }).click();
    await expect(dialog.getByRole("button", { name: "Thanh toán & Xuất bản" })).toBeEnabled();
    await startCheckout(dialog, false);
    await expect(dialog.getByRole("heading", { name: "Thanh toán thiệp cưới" })).toBeVisible();
    await expect(dialog).toContainText(secondPrice.toLocaleString("vi-VN") + "đ");
    expect(prepares).toBe(2);
    expect(creates).toBe(2);
    expect(cancels).toBe(1);
  });
}

for (const status of [503, 409]) {
  test(`cancellation status ${status} preserves the existing checkout`, async ({ page, context, baseURL }) => {
    let saved: Record<string, unknown> | null = null;
    await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: baseURL }]);
    await page.route("http://127.0.0.1:3197/**", async (route) => {
      const request = route.request(), url = new URL(request.url());
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, PATCH, OPTIONS" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      let result: unknown = {};
      if (url.pathname === "/auth/v1/user") result = user;
      else if (url.pathname === "/rest/v1/rpc/check_wedding_slug_available") result = true;
      else if (url.pathname === "/rest/v1/payment_preparations") result = [{ id: preparation, plan_key: "basic", payment_order_id: order, status: "active", expires_at: "2099-01-01T00:00:00Z" }];
      else if (url.pathname === "/rest/v1/invitations") {
        if (request.method() === "POST") saved = { ...request.postDataJSON(), status: "draft", updated_at: "2026-12-11T00:00:00Z", draft_revision: "2026-12-11T00:00:00Z" };
        if (request.method() === "PATCH") saved = { ...saved, ...request.postDataJSON(), updated_at: "2026-12-11T00:00:00Z", draft_revision: "2026-12-11T00:00:00Z" };
        result = request.headers().accept?.includes("application/vnd.pgrst.object") ? saved : saved ? [saved] : [];
      }
      return route.fulfill({ status: 200, headers, json: result });
    });
    let cancels = 0, creates = 0;
    await page.route("**/api/payments/create", async (route) => { creates++; await route.fulfill({ status: 503, json: {} }); });
    await page.route("**/api/payments/cancel", async (route) => { cancels++; await route.fulfill({ status, json: {} }); });
    await page.goto("/editor/hy-su");
    await enableRsvp(page);
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    const dialog = page.locator(".publishing-dialog");
    await expect(dialog.getByRole("button", { name: "Thanh toán & Xuất bản" })).toBeEnabled();
    await startCheckout(dialog);
    await expect(dialog.getByLabel("Đơn thanh toán hiện có")).toContainText("Basic");
    await dialog.getByRole("button", { name: "Hủy thanh toán", exact: true }).click();
    await dialog.getByRole("button", { name: "Xác nhận hủy thanh toán" }).click();
    await expect(dialog.getByRole("alertdialog")).toContainText(status === 409 ? "đã nhận thanh toán" : "Chưa xác nhận được");
    await dialog.getByRole("button", { name: "Giữ đơn hiện tại" }).click();
    await expect(dialog.getByLabel("Đơn thanh toán hiện có")).toContainText("Basic");
    expect(cancels).toBe(1);
    expect(creates).toBe(0);
  });
}

for (const outcome of ["paid", "expired", "cancelled", "partially_paid", "reconciliation"] as const) {
  test(`polls and safely displays ${outcome} payment`, async ({ page, context, baseURL }) => {
    let saved: Record<string, unknown> | null = null, linked = false, calls = 0, released = false;
    await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: baseURL }]);
    await page.route("http://127.0.0.1:3197/**", async (route) => {
      const request = route.request(), url = new URL(request.url());
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, PATCH, OPTIONS" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      let result: unknown = {};
      if (url.pathname === "/auth/v1/user") result = user;
      else if (url.pathname === "/rest/v1/rpc/check_wedding_slug_available") result = true;
      else if (url.pathname === "/rest/v1/payment_orders") result = url.searchParams.has("fulfillment_status") ? [] : [{ id: order, status: outcome }];
      else if (url.pathname === "/rest/v1/payment_preparations") {
        const row = { id: preparation, plan_key: "premium", payment_order_id: order, status: released ? "released" : "active", expires_at: "2099-01-01T00:00:00Z" };
        result = linked ? [row] : [];
      } else if (url.pathname === "/rest/v1/invitations") {
        if (request.method() === "POST") saved = { ...request.postDataJSON(), status: "draft", updated_at: "2026-12-11T00:00:00Z", draft_revision: "2026-12-11T00:00:00Z" };
        if (request.method() === "PATCH") saved = { ...saved, ...request.postDataJSON(), updated_at: "2026-12-11T00:00:00Z", draft_revision: "2026-12-11T00:00:00Z" };
        result = request.headers().accept?.includes("application/vnd.pgrst.object") ? saved : saved ? [saved] : [];
      }

      return route.fulfill({ status: 200, headers, json: result });
    });
    await page.route("**/api/payments/prepare", (route) => route.fulfill({ json: { preparationId: preparation } }));
    await page.route("**/api/payments/create", async (route) => {
      linked = true;
      await route.fulfill({ json: { orderId: order, orderCode: 12345678901234, amount: 249000, currency: "VND", checkoutUrl: "https://pay.payos.vn/mock", qrCode: "mock-qr", expiresAt: "2099-01-01T00:00:00Z", status: "pending" } });
    });
    await page.route("**/api/payments/status", async (route) => {
      calls++;
      expect(route.request().postDataJSON()).toEqual({ orderId: order });
      if (outcome === "reconciliation") return route.fulfill({ status: 409, json: {} });
      const state = outcome === "paid" && calls === 1 ? "pending" : outcome;
      await route.fulfill({ json: { orderId: order, orderCode: 12345678901234, amount: 249000, plan: "premium", status: state, fulfillmentStatus: "pending", expiresAt: "2099-01-01T00:00:00Z" } });
    });
    await page.goto("/editor/hy-su");
    await enableRsvp(page);
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    const dialog = page.locator(".publishing-dialog");
    await expect(dialog.getByRole("button", { name: "Thanh toán & Xuất bản" })).toBeEnabled();
    await startCheckout(dialog);
    if (outcome === "paid") {
      await expect(dialog).toContainText("Đang chờ thanh toán...");
      await expect(dialog.getByRole("heading", { name: "Thanh toán thành công!" })).toBeVisible({ timeout: 15000 });
      await expect(dialog).toContainText("Đang xuất bản thiệp...");
      await expect(dialog).toContainText("249.000đ");
      await expect(dialog.locator(".payment-checkout-qr")).toHaveCount(0);
      await expect(dialog.getByRole("button", { name: "Hủy thanh toán", exact: true })).toHaveCount(0);
      await dialog.getByRole("button", { name: "Đóng", exact: true }).click();
      await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
      await expect(dialog.getByRole("heading", { name: "Thanh toán thành công!" })).toBeVisible({ timeout: 20000 });
    } else if (outcome === "expired" || outcome === "cancelled") {
      await expect(dialog.getByRole("button", { name: "Chọn gói mới" })).toBeVisible();
      await dialog.getByRole("button", { name: "Chọn gói mới" }).click();
      await expect(dialog).toContainText("Chưa kiểm tra được trạng thái");
      await expect(dialog.locator(".publishing-plan")).toHaveCount(0);
      released = true;
      await dialog.getByRole("button", { name: "Chọn gói mới" }).click();
      await expect(dialog.locator(".publishing-plan")).toHaveCount(3);
    } else {
      await expect(dialog).toContainText(outcome === "partially_paid" ? "Đã nhận một phần thanh toán" : "Giao dịch cần đối soát");
      await expect(dialog.getByRole("button", { name: "Đổi gói dịch vụ" })).toHaveCount(0);
      await expect(dialog.getByRole("button", { name: "Hủy thanh toán", exact: true })).toHaveCount(0);
    }
  });
}

for (const scenario of ["completed", "failed", "invalid-path", "reconciliation"] as const) {
  test(`fulfillment ${scenario} preserves the paid order and exposes only verified links`, async ({ page, context, baseURL }) => {
    let saved: Record<string, unknown> | null = null, linked = false, checks = 0, prepares = 0, creates = 0;
    await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: baseURL }]);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (value: string) => {
        (window as Window & { copied?: string }).copied = value;
      } } });
    });
    await page.route("http://127.0.0.1:3197/**", async (route) => {
      const request = route.request(), url = new URL(request.url());
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, PATCH, OPTIONS" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      let result: unknown = {};
      if (url.pathname === "/auth/v1/user") result = user;
      else if (url.pathname === "/rest/v1/rpc/check_wedding_slug_available") result = true;
      else if (url.pathname === "/rest/v1/payment_orders") result = [];
      else if (url.pathname === "/rest/v1/payment_preparations") result = linked
        ? [{ id: preparation, plan_key: "premium", payment_order_id: order, status: "active", expires_at: "2099-01-01T00:00:00Z" }] : [];
      else if (url.pathname === "/rest/v1/invitations") {
        if (request.method() === "POST") saved = { ...request.postDataJSON(), status: "draft", updated_at: "2026-12-11T00:00:00Z", draft_revision: "2026-12-11T00:00:00Z" };
        if (request.method() === "PATCH") saved = { ...saved, ...request.postDataJSON(), updated_at: "2026-12-11T00:00:00Z", draft_revision: "2026-12-11T00:00:00Z" };
        result = request.headers().accept?.includes("application/vnd.pgrst.object") ? saved : saved ? [saved] : [];
      }
      return route.fulfill({ status: 200, headers, json: result });
    });
    await page.route("**/api/payments/prepare", async (route) => { prepares++; await route.fulfill({ json: { preparationId: preparation } }); });
    await page.route("**/api/payments/create", async (route) => {
      creates++; linked = true;
      await route.fulfill({ json: { orderId: order, orderCode: 12345678901234, amount: 249000, currency: "VND",
        checkoutUrl: "https://pay.payos.vn/mock", qrCode: "mock-qr", expiresAt: "2099-01-01T00:00:00Z", status: "pending" } });
    });
    await page.route("**/api/payments/status", async (route) => {
      checks++;
      if (scenario === "reconciliation" && checks > 1) return route.fulfill({ status: 409, json: {} });
      const phase = checks === 1 ? "processing" : scenario === "failed" && checks === 2 ? "failed" : "completed";
      const path = scenario === "invalid-path" ? "//evil.example/w/our-wedding" : "/w/our-wedding";
      return route.fulfill({ json: { orderId: order, orderCode: 12345678901234, amount: 249000, plan: "premium",
        status: "paid", fulfillmentStatus: phase, expiresAt: "2099-01-01T00:00:00Z",
        ...(phase === "completed" ? { weddingSlug: "our-wedding", publicPath: path } : {}) } });
    });
    await page.goto("/editor/hy-su");
    await enableRsvp(page);
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    const dialog = page.locator(".publishing-dialog");
    await expect(dialog.getByRole("button", { name: "Thanh toán & Xuất bản" })).toBeEnabled();
    await startCheckout(dialog);
    await expect(dialog.getByRole("heading", { name: "Thanh toán thành công!" })).toBeVisible();
    await expect(dialog).toContainText("Đang xuất bản thiệp...");
    await expect(dialog.locator(".payment-checkout-qr")).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Hủy thanh toán", exact: true })).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Đổi gói dịch vụ" })).toHaveCount(0);
    if (scenario === "failed") {
      await expect(dialog).toContainText("Chưa thể xuất bản thiệp", { timeout: 15000 });
      await expect(dialog).toContainText("không cần thanh toán lại");
      await dialog.getByRole("button", { name: "Thử xuất bản lại" }).click();
    }
    if (scenario === "completed" || scenario === "failed") {
      await expect(dialog.getByRole("heading", { name: "Thiệp cưới đã sẵn sàng!" })).toBeVisible({ timeout: 20000 });
      const url = `${baseURL}/w/our-wedding`;
      await expect(dialog.getByRole("link", { name: "Xem thiệp cưới" })).toHaveAttribute("href", url);
      await expect(dialog.getByRole("link", { name: "Quản lý khách mời" })).toHaveAttribute("href", /\/thiep-cua-toi\/.*\/khach-moi/);
      await dialog.getByRole("button", { name: "Sao chép đường dẫn" }).click();
      await expect.poll(() => page.evaluate(() => (window as Window & { copied?: string }).copied)).toBe(url);
      await dialog.getByRole("button", { name: "Chia sẻ thiệp cưới" }).click();
      await expect(dialog).toContainText("Đã sao chép đường dẫn.");
      await dialog.getByRole("button", { name: "Đóng", exact: true }).click();
      await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
      await expect(dialog.getByRole("heading", { name: "Thiệp cưới đã sẵn sàng!" })).toBeVisible({ timeout: 20000 });
      if (scenario === "completed") {
        await page.reload();
        await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
        await expect(dialog.getByRole("heading", { name: "Thiệp cưới đã sẵn sàng!" })).toBeVisible({ timeout: 20000 });
      }
    } else {
      await expect(dialog).toContainText(scenario === "reconciliation" ? "Giao dịch cần đối soát" : "Không xác nhận được thông tin giao dịch", { timeout: 15000 });
      await expect(dialog.getByRole("link", { name: "Xem thiệp cưới" })).toHaveCount(0);
      await expect(dialog.getByRole("button", { name: "Thử xuất bản lại" })).toHaveCount(0);
    }
    expect(prepares).toBe(1);
    expect(creates).toBe(1);
  });
}
