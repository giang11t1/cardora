import { expect, test } from "@playwright/test";

const owner = "11111111-1111-4111-8111-111111111111";
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const user = { id: owner, aud: "authenticated", role: "authenticated", user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const token = `${encode({ alg: "HS256" })}.${encode({ sub: owner, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.signature`;
const session = { access_token: token, refresh_token: "mock", expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: "bearer", user };

test("publishes two independent snapshots from one source with controlled payments", async ({ page, context, baseURL }) => {
  let saved: Record<string, unknown> | null = null;
  let revision = 0;
  let current: { id: string; slug: string; plan: string; orderId: string; amount: number } | null = null;
  const publications: { id: string; slug: string; snapshot: string }[] = [];
  const preparations: Record<string, unknown>[] = [];
  let listRequests = 0;
  let paymentReady = false;
  const timestamp = () => `2026-12-20T00:00:${String(++revision).padStart(2, "0")}Z`;
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
      writeText: async (value: string) => { Reflect.set(window, "releaseCopiedAccount", value); },
    } });
    Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
    Object.defineProperty(navigator, "share", { configurable: true, value: async ({ files }: { files: File[] }) => {
      const image = await createImageBitmap(files[0]);
      const canvas = document.createElement("canvas");
      canvas.width = image.width; canvas.height = image.height;
      const drawing = canvas.getContext("2d")!;
      drawing.drawImage(image, 0, 0);
      Reflect.set(window, "releaseSharedQr", { type: files[0].type, width: image.width, height: image.height,
        corner: Array.from(drawing.getImageData(0, 0, 1, 1).data) });
    } });
  });
  await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: baseURL }]);
  await context.route("http://127.0.0.1:3197/**", async (route) => {
    const request = route.request(), url = new URL(request.url());
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, PATCH, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    let result: unknown = [];
    if (url.pathname === "/auth/v1/user") result = user;
    else if (url.pathname === "/rest/v1/rpc/check_wedding_slug_available") {
      const body = request.postDataJSON();
      expect(body.target_id).toBeNull();
      result = body.candidate !== "taken-slug" && !publications.some((item) => item.slug === body.candidate);
    } else if (url.pathname === "/rest/v1/pending_publication_operations") {
      result = current ? [{ id: current.id, plan_key: current.plan, slug: current.slug, payment_order_id: current.orderId,
        expires_at: "2099-01-01T00:00:00Z", status: "reserved" }] : [];
    } else if (url.pathname === "/rest/v1/invitations") {
      if (request.method() === "POST") {
        const time = timestamp();
        saved = { ...request.postDataJSON(), status: "draft", updated_at: time, draft_revision: time };
      } else if (request.method() === "PATCH" && saved) {
        const time = timestamp();
        saved = { ...saved, ...request.postDataJSON(), updated_at: time, draft_revision: time };
      }
      result = request.headers().accept?.includes("application/vnd.pgrst.object") ? saved : saved ? [saved] : [];
    }
    return route.fulfill({ status: 200, headers, json: result });
  });
  await context.route("**/api/invitations/*/publication", (route) => {
    const invitationId = new URL(route.request().url()).pathname.split("/")[3];
    return route.fulfill({ json: { invitationId, status: "draft", slug: null,
      updatedAt: saved?.updated_at ?? "2026-12-20T00:00:00Z", draftRevision: saved?.draft_revision ?? "2026-12-20T00:00:00Z",
      publishedRevision: null, plan: null, expiresAt: null, paid: false, expired: false } });
  });
  await context.route("**/api/invitations/*/publications", (route) => {
    listRequests++;
    return route.fulfill({ json: { invitationId: new URL(route.request().url()).pathname.split("/")[3], publications } });
  });
  await context.route("**/api/payments/prepare", async (route) => {
    const body = route.request().postDataJSON();
    preparations.push(body);
    expect(body.operationType).toBe("publication");
    expect(body.invitationId).toBe(saved?.id);
    expect(body.expectedUpdatedAt).toBe(saved?.updated_at);
    if (body.slug === "taken-slug" || body.slug === "racing-slug" || publications.some((item) => item.slug === body.slug)) {
      return route.fulfill({ status: 409, json: { error: "conflict" } });
    }
    const index = preparations.length;
    current = { id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(index).padStart(12, "0")}`,
      orderId: `bbbbbbbb-bbbb-4bbb-8bbb-${String(index).padStart(12, "0")}`,
      slug: body.slug, plan: body.plan, amount: body.plan === "luxury" ? 349000 : body.plan === "premium" ? 249000 : 129000 };
    return route.fulfill({ json: { operationId: current.id, operationType: "publication", planKey: current.plan, weddingSlug: current.slug } });
  });
  await context.route("**/api/payments/create", async (route) => {
    expect(current).not.toBeNull();
    expect(route.request().postDataJSON()).toEqual({ operationId: current!.id });
    return route.fulfill({ json: { orderId: current!.orderId, orderCode: 12345678901234 + preparations.length,
      amount: current!.amount, currency: "VND", checkoutUrl: "https://example.test/checkout", qrCode: "mock-qr",
      accountNumber: "00123CARD456", accountName: "FIXTURE HOLDER", bankName: "Fixture Bank", description: "Exact fixture transfer",
      expiresAt: "2099-01-01T00:00:00Z", status: "pending" } });
  });
  await context.route("**/api/payments/status", async (route) => {
    expect(current).not.toBeNull();
    const payment = current!;
    if (!paymentReady) return route.fulfill({ json: { orderId: payment.orderId, orderCode: 12345678901234 + preparations.length,
      plan: payment.plan, amount: payment.amount, status: "pending", fulfillmentStatus: "pending",
      expiresAt: "2099-01-01T00:00:00Z" } });
    publications.push({ id: `cccccccc-cccc-4ccc-8ccc-${String(publications.length + 1).padStart(12, "0")}`,
      slug: payment.slug, snapshot: JSON.stringify(saved) });
    current = null;
    return route.fulfill({ json: { orderId: payment.orderId, orderCode: 12345678901234 + preparations.length,
      plan: payment.plan, amount: payment.amount, status: "paid", fulfillmentStatus: "completed",
      expiresAt: "2099-01-01T00:00:00Z", weddingSlug: payment.slug, publicPath: `/w/${payment.slug}` } });
  });

  await page.goto("/editor/hy-su");
  await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
  const dialog = page.locator(".publishing-dialog");
  await expect(dialog).toBeVisible();
  const slugInput = dialog.getByLabel("Đường dẫn thiệp cưới");
  await expect(slugInput).not.toHaveValue("");
  const firstSlug = await slugInput.inputValue();
  await expect(dialog.getByRole("button", { name: "Thanh toán & Xuất bản" })).toBeEnabled();
  await dialog.getByRole("button", { name: "Thanh toán & Xuất bản" }).click();
  if (await dialog.getByRole("button", { name: "Xác nhận chọn gói" }).isVisible()) {
    await dialog.getByRole("button", { name: "Xác nhận chọn gói" }).click();
  }
  const qr = dialog.getByRole("img", { name: "Mã QR thanh toán payOS" });
  await expect(qr).toBeVisible();
  const desktopQr = await qr.boundingBox();
  await expect(qr).toHaveAttribute("width", "220");
  expect(desktopQr!.width).toBeGreaterThanOrEqual(200);
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await qr.boundingBox())!.width).toBe(desktopQr!.width);
  const download = dialog.getByRole("button", { name: "Tải hình ảnh", exact: true });
  const copy = dialog.getByRole("button", { name: "Sao chép STK", exact: true });
  await expect(copy).toBeEnabled();
  const downloadBounds = await download.boundingBox(), copyBounds = await copy.boundingBox();
  expect(Math.abs(downloadBounds!.width - copyBounds!.width)).toBeLessThan(1);
  expect(Math.abs(downloadBounds!.y - copyBounds!.y)).toBeLessThan(1);
  await copy.click();
  expect(await page.evaluate(() => Reflect.get(window, "releaseCopiedAccount"))).toBe("00123CARD456");
  await expect(dialog.locator(".payment-qr-toast")).toHaveText("Đã sao chép STK");
  await download.click();
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "releaseSharedQr"))).toEqual({
    type: "image/png", width: 1024, height: 1024, corner: [255, 255, 255, 255],
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  paymentReady = true;
  await expect(dialog.getByRole("heading", { name: "Thiệp cưới đã sẵn sàng!" })).toBeVisible({ timeout: 20000 });
  await expect(dialog).toContainText(`/w/${firstSlug}`);
  const first = { ...publications[0] };
  await dialog.getByRole("button", { name: "Đóng", exact: true }).click();

  const dismissNotice = page.getByRole("button", { name: "Đóng thông báo" });
  if (await dismissNotice.isVisible()) await dismissNotice.click();
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
  const bride = page.getByLabel("Tên cô dâu", { exact: true });
  await bride.fill("Nguyễn Minh Anh");
  const groom = page.getByLabel("Tên chú rể", { exact: true });
  await groom.fill("Trần Hoàng Nam");
  await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
  await dialog.getByRole("button", { name: "Xuất bản thiệp mới" }).click();
  await expect(slugInput).toHaveValue("nguyen-minh-anh-tran-hoang-nam");
  await slugInput.fill("taken-slug");
  await expect(dialog).toContainText("Đường dẫn này đã được sử dụng.");
  await expect(dialog.getByRole("button", { name: "Thanh toán & Xuất bản" })).toBeDisabled();
  await slugInput.fill("racing-slug");
  await dialog.getByLabel("Tôi muốn xuất bản thiệp song ngữ (cần gói Luxury)").check();
  await expect(dialog.getByRole("button", { name: /Luxury/ }).first()).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByRole("button", { name: "Thanh toán & Xuất bản" })).toBeEnabled();
  await dialog.getByRole("button", { name: "Thanh toán & Xuất bản" }).click();
  await dialog.getByRole("button", { name: "Xác nhận chọn gói" }).click();
  await expect(dialog).toContainText("Đường dẫn có thể đang được sử dụng hoặc bản nháp đã thay đổi.");
  await slugInput.fill("custom-second");
  await expect(slugInput).toHaveValue("custom-second");
  await expect(dialog.getByRole("button", { name: "Thanh toán & Xuất bản" })).toBeEnabled();
  await dialog.getByRole("button", { name: "Thanh toán & Xuất bản" }).click();
  await dialog.getByRole("button", { name: "Xác nhận chọn gói" }).click();
  await expect(dialog.getByRole("heading", { name: "Thiệp cưới đã sẵn sàng!" })).toBeVisible({ timeout: 25000 });
  await expect(dialog).toContainText("/w/custom-second");
  expect(publications).toHaveLength(2);
  expect(publications[0]).toEqual(first);
  expect(publications[1].id).not.toBe(first.id);
  expect(publications[1].slug).not.toBe(first.slug);
  expect(preparations.at(-1)).toMatchObject({ plan: "luxury", bilingual: true, slug: "custom-second" });
  await dialog.getByRole("button", { name: "Đóng", exact: true }).click();
  await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
  await expect.poll(() => listRequests).toBeGreaterThanOrEqual(2);
  await expect(dialog.getByRole("button", { name: "Xuất bản thiệp mới" })).toBeVisible();
});
