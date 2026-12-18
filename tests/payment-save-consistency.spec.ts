import { expect, test, type Locator, type Page } from "@playwright/test";

const owner = "11111111-1111-4111-8111-111111111111";
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const user = { id: owner, aud: "authenticated", role: "authenticated", user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const token = `${encode({ alg: "HS256" })}.${encode({ sub: owner, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.signature`;
const session = { access_token: token, refresh_token: "mock", expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: "bearer", user };
const revision = "2026-12-11T00:00:00Z";
async function startCheckout(dialog: Locator) {
  await dialog.getByRole("button", { name: "Thanh toán & Xuất bản" }).click();
  await expect(dialog.getByRole("alertdialog", { name: "Xác nhận gói thanh toán?" })).toBeVisible();
  await dialog.getByRole("button", { name: "Xác nhận chọn gói" }).click();
  await dialog.getByRole("button", { name: "Thanh toán & Xuất bản" }).click();
}
async function enableRsvp(page: Page) {
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích", exact: true }).click();
  await page.getByRole("checkbox", { name: /Xác nhận tham dự/ }).check();
}
test.skip(process.env.NEXT_PUBLIC_CARDORA_DEV_PAYMENTS !== "true" || process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:3197",
  "Requires the isolated development server and mock Supabase configuration.");

async function setup(page: Page, mode: "success" | "save-failure" | "stale" | "unsaved" | "upgrade" | "upgrade-create") {
  let saved: Record<string, unknown> | null = null;
  const preparations: Record<string, unknown>[] = [];
  let creations = 0;
  let releaseCheck = () => {};
  const checkBlocked = new Promise<void>((resolve) => { releaseCheck = resolve; });
  await page.context().addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: test.info().project.use.baseURL }]);
  await page.route("**/api/invitations/*/publication", (route) => route.fulfill({ json: {
    invitationId: new URL(route.request().url()).pathname.split("/")[3], status: "draft", slug: null,
    updatedAt: revision, draftRevision: revision, publishedRevision: null, plan: null, expiresAt: null, paid: false, expired: false,
  } }));
  await page.route("http://127.0.0.1:3197/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, PATCH, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    let result: unknown = {};
    if (url.pathname === "/auth/v1/user") result = user;
    else if (url.pathname === "/rest/v1/rpc/check_wedding_slug_available") result = request.postDataJSON().candidate !== "already-taken";
    else if (url.pathname === "/rest/v1/payment_orders" || url.pathname === "/rest/v1/payment_preparations") {
      if (mode === "unsaved" && url.pathname.endsWith("/payment_preparations")) await checkBlocked;
      result = [];
    }
    else if (url.pathname === "/rest/v1/invitations") {
      if (request.method() === "POST") {
        if (mode === "save-failure") return route.fulfill({ status: 503, headers, json: { message: "offline" } });
        saved = { ...request.postDataJSON(), status: "draft", updated_at: revision, draft_revision: revision };
      }
      result = mode === "stale" && request.method() === "GET" && saved
        ? { ...saved, updated_at: "2026-12-12T00:00:00Z" } : saved;
    }
    return route.fulfill({ status: 200, headers, json: result });
  });
  await page.route("**/api/payments/prepare", async (route) => {
    preparations.push(route.request().postDataJSON());
    if (mode === "upgrade") return route.fulfill({ status: 422, json: { code: "PLAN_UPGRADE_REQUIRED", minimumPlan: "luxury", upgradeReasons: [{ kind: "images", id: "image-count", minimumPlan: "luxury", imageCount: 51 }] } });
    await route.fulfill({ json: { preparationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" } });
  });
  await page.route("**/api/payments/create", async (route) => {
    creations++;
    if (mode === "upgrade-create") return route.fulfill({ status: 422, json: { code: "PLAN_UPGRADE_REQUIRED", minimumPlan: "luxury" } });
    await route.fulfill({ json: { orderId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", orderCode: 12345678901234,
      amount: preparations.at(-1)?.plan === "basic" ? 129000 : preparations.at(-1)?.plan === "luxury" ? 349000 : 249000, currency: "VND", checkoutUrl: "https://pay.payos.vn/mock", qrCode: "mock",
      expiresAt: "2099-01-01T00:00:00Z", status: "pending" } });
  });
  return { get saved() { return saved; }, preparations, get creations() { return creations; }, releaseCheck };
}

test("recommends the live minimum and confirms higher selections", async ({ page }) => {
  const state = await setup(page, "success");
  await page.goto("/editor/hy-su");
  await enableRsvp(page);
  await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
  const dialog = page.locator(".publishing-dialog");
  const basic = dialog.locator(".publishing-plan").filter({ has: page.getByText("Basic", { exact: true }) });
  const premium = dialog.locator(".publishing-plan").filter({ has: page.getByText("Premium", { exact: true }) });
  const luxury = dialog.locator(".publishing-plan").filter({ has: page.getByText("Luxury", { exact: true }) });
  await expect(basic).toBeDisabled();
  await expect(premium).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByRole("note")).toContainText("Xác nhận tham dự (RSVP)");
  await luxury.click();
  await expect(dialog.getByRole("alertdialog")).toContainText("249.000đ");
  await dialog.getByRole("button", { name: "Giữ gói hiện tại" }).click();
  await expect(premium).toHaveAttribute("aria-pressed", "true");
  await luxury.click();
  await dialog.getByRole("button", { name: "Xác nhận chọn gói" }).click();
  await expect(luxury).toHaveAttribute("aria-pressed", "true");
  expect(state.preparations).toHaveLength(0);
  expect(state.creations).toBe(0);
  await dialog.getByRole("button", { name: "Quay lại chỉnh sửa thiệp" }).click();
  await expect(dialog).toHaveCount(0);
});

test("fresh Basic checkout saves the matching RSVP-disabled revision", async ({ page }) => {
  const state = await setup(page, "success");
  await page.goto("/editor/hy-su");
  await expect(page.locator(".editor-minimum-plan")).toContainText("Basic");
  await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
  const dialog = page.locator(".publishing-dialog");
  await expect(dialog.locator(".publishing-plan.selected")).toContainText("Basic");
  await dialog.getByRole("button", { name: "Thanh toán & Xuất bản" }).click();
  await expect(dialog.getByRole("heading", { name: "Thanh toán thiệp cưới" })).toBeVisible();
  expect(state.saved).toMatchObject({ content: { draft: { rsvpEnabled: false } } });
  expect(state.preparations[0]).toMatchObject({ plan: "basic", expectedUpdatedAt: revision });
  expect(state.creations).toBe(1);
});

test("requesting bilingual publishing selects Luxury and lower plans turn it off", async ({ page }) => {
  await setup(page, "success");
  await page.goto("/editor/hy-su");
  await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
  const dialog = page.locator(".publishing-dialog");
  const bilingual = dialog.getByRole("checkbox", { name: "Tôi muốn xuất bản thiệp song ngữ (cần gói Luxury)" });
  const basic = dialog.locator(".publishing-plan").filter({ has: page.getByText("Basic", { exact: true }) });
  const luxury = dialog.locator(".publishing-plan").filter({ has: page.getByText("Luxury", { exact: true }) });
  await expect(basic).toHaveAttribute("aria-pressed", "true");
  await bilingual.check();
  await expect(luxury).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.locator(".publishing-summary")).toContainText("349.000");
  await expect(dialog.getByRole("button", { name: "Thanh toán & Xuất bản" })).toBeEnabled();
  await bilingual.uncheck();
  await expect(luxury).toHaveAttribute("aria-pressed", "true");
  await bilingual.check();
  await basic.click();
  await expect(bilingual).not.toBeChecked();
  await expect(basic).toHaveAttribute("aria-pressed", "true");
  await expect(dialog).toContainText("Đã tắt song ngữ");
});

test("Luxury checkout sends the explicit bilingual request", async ({ page }) => {
  const state = await setup(page, "success");
  await page.goto("/editor/hy-su");
  await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
  const dialog = page.locator(".publishing-dialog");
  await dialog.getByRole("checkbox", { name: "Tôi muốn xuất bản thiệp song ngữ (cần gói Luxury)" }).check();
  await dialog.getByRole("button", { name: "Thanh toán & Xuất bản" }).click();
  await dialog.getByRole("button", { name: "Xác nhận chọn gói" }).click();
  await dialog.getByRole("button", { name: "Thanh toán & Xuất bản" }).click();
  await expect(dialog.getByRole("heading", { name: "Thanh toán thiệp cưới" })).toBeVisible();
  expect(state.preparations[0]).toMatchObject({ plan: "luxury", bilingual: true });
});

for (const width of [390, 1440]) test(`Premium bilingual checkout auto-selects Luxury at ${width}px`, async ({ page }) => {
  const state = await setup(page, "success");
  await page.setViewportSize({ width, height: 900 });
  await page.goto("/editor/hy-su");
  if (width === 390) {
    await page.getByRole("button", { name: "Thêm công cụ" }).click();
    await page.getByRole("button", { name: "Tiện ích", exact: true }).click();
    await page.getByRole("checkbox", { name: /Xác nhận tham dự/ }).check();
  } else await enableRsvp(page);
  await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
  const dialog = page.locator(".publishing-dialog");
  const checkbox = dialog.getByRole("checkbox", { name: "Tôi muốn xuất bản thiệp song ngữ (cần gói Luxury)" });
  await expect(dialog.locator(".publishing-plan.selected")).toContainText("Premium");
  await dialog.getByLabel("Đường dẫn thiệp cưới").fill("available-wedding");
  await checkbox.check();
  await expect(dialog.locator(".publishing-plan.selected")).toContainText("Luxury");
  await expect(dialog.locator(".publishing-summary")).toContainText("349.000");
  const alignment = await dialog.locator(".publishing-bilingual").evaluate((label) => {
    const input = label.querySelector("input")!.getBoundingClientRect();
    const text = label.querySelector("span")!.getBoundingClientRect();
    return { leftToRight: input.right <= text.left, verticalOverlap: input.top < text.bottom && text.top < input.bottom };
  });
  expect(alignment).toEqual({ leftToRight: true, verticalOverlap: true });
  const payment = dialog.getByRole("button", { name: "Thanh toán & Xuất bản" });
  await expect(payment).toBeEnabled();
  await dialog.locator(".publishing-plan").filter({ has: page.getByText("Premium", { exact: true }) }).click();
  await expect(checkbox).not.toBeChecked();
  await expect(dialog.locator(".publishing-plan.selected")).toContainText("Premium");
  await checkbox.check();
  await expect(payment).toBeEnabled();
  await startCheckout(dialog);
  await expect(dialog.getByRole("heading", { name: "Thanh toán thiệp cưới" })).toBeVisible();
  expect(state.preparations[0]).toMatchObject({ plan: "luxury", bilingual: true, slug: "available-wedding" });
});

test("English publishing dialog localizes plans and explains link validation", async ({ page }) => {
  await setup(page, "success");
  await page.addInitScript(() => localStorage.setItem("cardora:application-locale", "en"));
  await page.goto("/editor/hy-su");
  await page.getByRole("button", { name: "Publishing", exact: true }).click();
  const dialog = page.locator(".publishing-dialog");
  await expect(dialog.getByRole("heading", { name: "Your special day is almost here!" })).toBeVisible();
  await expect(dialog).toContainText("Choose a plan to publish your invitation.");
  await expect(dialog.locator(".publishing-plan").first()).toContainText("One-time");
  await expect(dialog.locator(".publishing-plan").first()).not.toContainText("not included");
  const slug = dialog.getByLabel("Invitation link");
  const payment = dialog.getByRole("button", { name: "Pay & publish" });
  await slug.fill("!");
  await expect(payment).toBeDisabled();
  await expect(dialog.locator("#publishing-blocker")).toContainText("3–60");
  await slug.fill("already-taken");
  await expect(dialog.locator("#publishing-blocker")).toContainText("already");
  await expect(payment).toBeDisabled();
  await slug.fill("available-wedding");
  await expect(payment).toBeEnabled();
  const bilingual = dialog.getByRole("checkbox", { name: "I want to publish a bilingual invitation (Luxury required)" });
  await bilingual.check();
  await expect(dialog.locator(".publishing-summary")).toContainText("349,000");
  await dialog.locator(".publishing-plan").filter({ has: page.getByText("Basic", { exact: true }) }).click();
  await expect(bilingual).not.toBeChecked();
  await expect(dialog).toContainText("Bilingual publishing was turned off");
});

test("public demo header uses website language without offering checkout", async ({ page }) => {
  await setup(page, "success");
  await page.addInitScript(() => localStorage.setItem("cardora:application-locale", "en"));
  await page.goto("/demo/hy-su?autoPreview=true");
  await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
  const header = page.locator(".demo-toolbar");
  await expect(header.getByRole("link", { name: "Edit" })).toHaveAttribute("href", "/editor/hy-su");
  await expect(header.getByRole("button", { name: /Publish|Publishing/i })).toHaveCount(0);
  await expect(page.locator(".publishing-dialog")).toHaveCount(0);
});

test("upgrade rejection after preparation keeps the existing reservation blocked", async ({ page }) => {
  const state = await setup(page, "upgrade-create");
  await page.goto("/editor/hy-su");
  await enableRsvp(page);
  await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
  const dialog = page.locator(".publishing-dialog");
  await startCheckout(dialog);
  await expect(dialog.getByRole("alert")).toContainText("Bản chuẩn bị cũ vẫn giữ đường dẫn");
  await dialog.locator(".publishing-plan").filter({ has: page.getByText("Luxury", { exact: true }) }).click();
  await dialog.getByRole("button", { name: "Xác nhận chọn gói" }).click();
  await expect(dialog.getByRole("button", { name: "Thanh toán & Xuất bản" })).toBeDisabled();
  expect(state.preparations).toHaveLength(1);
  expect(state.creations).toBe(1);
});

test("server upgrade requirement never changes plan or creates a payment automatically", async ({ page }) => {
  const state = await setup(page, "upgrade");
  await page.goto("/editor/hy-su");
  await enableRsvp(page);
  await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
  const dialog = page.locator(".publishing-dialog");
  await startCheckout(dialog);
  await expect(dialog).toContainText("Máy chủ yêu cầu tối thiểu gói Luxury");
  await expect(dialog.getByRole("note")).toContainText("51 ảnh cần gói Luxury");
  await expect(dialog.getByRole("button", { name: "Thanh toán & Xuất bản" })).toBeDisabled();
  await dialog.locator(".publishing-plan").filter({ has: page.getByText("Luxury", { exact: true }) }).click();
  await expect(dialog.getByRole("alertdialog")).toBeVisible();
  expect(state.preparations).toHaveLength(1);
  expect(state.creations).toBe(0);
  await dialog.getByRole("button", { name: "Xác nhận chọn gói" }).click();
  await expect(dialog.getByRole("button", { name: "Thanh toán & Xuất bản" })).toBeEnabled();
  expect(state.preparations).toHaveLength(1);
  expect(state.creations).toBe(0);
});

test("over-limit designs cannot start checkout on mobile", async ({ page }) => {
  const state = await setup(page, "success");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/editor/hy-su");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hiệu ứng", exact: true }).click();
  await page.getByRole("button", { name: "Hiệu ứng rơi", exact: true }).click();
  await page.getByRole("button", { name: "Không hiệu ứng", exact: true }).click();
  await page.evaluate(() => {
    const key = "hy:presentation:hy-su:v1";
    const presentation = JSON.parse(localStorage.getItem(key)!);
    presentation.galleryImages = Array.from({ length: 100 }, (_, i) => ({ id: `photo-${i}`, src: "/images/couple.jpg", alt: `Ảnh ${i}` }));
    localStorage.setItem(key, JSON.stringify(presentation));
    localStorage.setItem("hy:invitation-images:hy-su:v1", JSON.stringify({ bride: "local-image:11111111-1111-4111-8111-111111111111" }));
    window.dispatchEvent(new Event("hy-studio-storage"));
  });
  await expect(page.locator(".editor-minimum-plan")).toContainText("Vượt giới hạn 100 ảnh");
  await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
  const dialog = page.locator(".publishing-dialog");
  await expect(dialog.getByRole("note")).toContainText("Thiệp có 101 ảnh");
  await expect(dialog.getByRole("button", { name: "Thanh toán & Xuất bản" })).toBeDisabled();
  await expect(dialog.locator(".publishing-plan:disabled")).toHaveCount(3);
  const box = await dialog.locator(".publishing-dialog-surface").boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(16);
  expect(box!.x + box!.width).toBeLessThanOrEqual(374);
  expect(state.preparations).toHaveLength(0);
});

test("changes during checkout abort before preparing payment", async ({ page }) => {
  const state = await setup(page, "unsaved");
  await page.goto("/editor/hy-su");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
  await page.getByLabel("Tên cô dâu", { exact: true }).fill("Ngọc Anh");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích", exact: true }).click();
  await page.getByRole("checkbox", { name: /Xác nhận tham dự/ }).check();
  await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
  await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
  const dialog = page.locator(".publishing-dialog");
  const check = page.waitForRequest((request) => new URL(request.url()).pathname === "/rest/v1/payment_preparations");
  await startCheckout(dialog);
  await check;
  await page.evaluate(() => {
    const key = "hy:draft:hy-su";
    const draft = JSON.parse(localStorage.getItem(key)!);
    draft.brideName = "Thay đổi mới";
    localStorage.setItem(key, JSON.stringify(draft));
    window.dispatchEvent(new Event("hy-studio-storage"));
  });
  state.releaseCheck();
  await expect(dialog).toContainText("Thiệp vừa thay đổi");
  expect(state.preparations).toHaveLength(0);
  expect(state.creations).toBe(0);
});

for (const mode of ["success", "save-failure", "stale"] as const) {
  test(`checkout ${mode} uses only a successfully saved current revision`, async ({ page }) => {
    const state = await setup(page, mode);
    await page.goto("/editor/hy-su");
    const nav = page.getByRole("navigation", { name: "Công cụ thiết kế" });
    await nav.getByRole("button", { name: "Thông tin", exact: true }).click();
    await page.getByLabel("Tên cô dâu", { exact: true }).fill("Ngọc Anh");
    await nav.getByRole("button", { name: "Tiện ích", exact: true }).click();
    await page.getByRole("checkbox", { name: /Xác nhận tham dự/ }).check();
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    const dialog = page.locator(".publishing-dialog");
    await startCheckout(dialog);
    if (mode === "success") {
      await expect(dialog.getByRole("heading", { name: "Thanh toán thiệp cưới" })).toBeVisible();
      expect(state.saved).toMatchObject({ content: { draft: { brideName: "Ngọc Anh" } } });
      expect(state.preparations).toHaveLength(1);
      expect(state.preparations[0]).toMatchObject({ expectedUpdatedAt: revision });
      expect(state.creations).toBe(1);
    } else {
      await expect(dialog).toContainText(mode === "stale" ? "Thiệp đã thay đổi ở nơi khác" : "Không thể tạo bản nháp");
      expect(state.preparations).toHaveLength(0);
      expect(state.creations).toBe(0);
    }
  });
}
