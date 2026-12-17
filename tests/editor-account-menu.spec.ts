import { createServer, type Server } from "node:http";
import { expect, test, type Page } from "@playwright/test";
import { activeCount, observeAudio } from "./wedding-music-fixture";

const mockUrl = "http://127.0.0.1:3197";
const owner = "22222222-2222-4222-8222-222222222222";
const user = { id: owner, aud: "authenticated", role: "authenticated", email: "mai.anh@example.test", user_metadata: { display_name: "Mai Anh" }, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: owner, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.signature`;
const session = { access_token: token, refresh_token: "mock-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: "bearer", user };
type Row = Record<string, unknown> & { id: string; owner_id: string; updated_at: string };

async function signIn(page: Page) {
  await page.context().addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: test.info().project.use.baseURL }]);
}

async function noHorizontalOverflow(page: Page) {
  expect(await page.locator(".editor-topbar").evaluate((bar) => {
    const boxes = [...bar.querySelectorAll(".editor-project-name, .editor-save-hint, .editor-top-actions")].map((element) => element.getBoundingClientRect());
    return boxes.every((box, index) => index === 0 || boxes[index - 1].right <= box.left + 0.5);
  })).toBe(true);
  expect(await page.locator(".editor-topbar").evaluate((bar) => bar.scrollWidth <= bar.clientWidth + 1)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test.describe("editor account menu", () => {
  test.skip(process.env.NEXT_PUBLIC_SUPABASE_URL !== mockUrl, "Requires a local mock Supabase build.");
  let server: Server;
  let rows: Row[] = [];
  let version = 0;
  test.beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader("Access-Control-Allow-Origin", "*");
      response.setHeader("Access-Control-Allow-Headers", "*");
      response.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS");
      response.setHeader("Content-Type", "application/json");
      if (request.method === "OPTIONS") { response.writeHead(204).end(); return; }
      if (request.url?.startsWith("/auth/v1/user")) { response.end(JSON.stringify(user)); return; }
      if (request.url?.startsWith("/auth/v1/verify")) { response.end(JSON.stringify(session)); return; }
      if (request.url?.startsWith("/auth/v1/logout")) { response.writeHead(204).end(); return; }
      if (!request.url?.startsWith("/rest/v1/invitations")) { response.end("[]"); return; }
      const url = new URL(request.url, mockUrl);
      const matching = () => rows.filter((row) => url.searchParams.get("owner_id") === `eq.${row.owner_id}` && (!url.searchParams.has("id") || url.searchParams.get("id") === `eq.${row.id}`) && (!url.searchParams.has("updated_at") || url.searchParams.get("updated_at") === `eq.${row.updated_at}`));
      const respond = (found: Row[]) => response.end(JSON.stringify(request.headers.accept?.includes("application/vnd.pgrst.object") ? found[0] ?? null : found));
      if (request.method === "GET") { respond(matching()); return; }
      let body = "";
      request.on("data", (chunk) => { body += chunk; });
      request.on("end", () => {
        const values = JSON.parse(body);
        const time = `2026-12-10T00:00:${String(++version).padStart(2, "0")}Z`;
        if (request.method === "POST") { const row = { status: "draft", ...values, updated_at: time }; rows.push(row); respond([row]); return; }
        const found = matching();
        found.forEach((row) => Object.assign(row, values, { updated_at: time }));
        respond(found);
      });
    });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(3197, "127.0.0.1", resolve); });
  });
  test.afterAll(async () => { if (server) await new Promise<void>((resolve) => server.close(() => resolve())); });
  test.beforeEach(() => { rows = []; version = 0; });

  test("publish guest login restores the editor and synchronizes only one invitation", async ({ page }) => {
    const calls: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("check_wedding_slug_available") || request.url().includes("/api/payments/")) calls.push(request.url());
    });
    await page.route(`${mockUrl}/auth/v1/token**`, (route) => route.fulfill({ json: session, headers: { "Access-Control-Allow-Origin": "*" } }));
    await page.goto("/editor/hy-su?theme=gold");
    await page.getByRole("textbox", { name: "Tên thiệp", exact: true }).fill("Thiệp chờ xuất bản");
    const publish = page.getByRole("button", { name: "Xuất bản", exact: true });
    await expect(publish).toBeEnabled();
    await publish.click();
    await expect(page).toHaveURL(/\/dang-nhap\?/);
    expect(new URL(page.url()).searchParams.get("next")).toBe("/editor/hy-su?theme=gold&publish=1");
    expect(calls).toEqual([]);
    await expect(page.locator(".publishing-dialog")).toHaveCount(0);
    await page.locator(".account-form:visible").getByLabel("Email").fill("mai.anh@example.test");
    await page.locator(".account-form:visible").getByLabel(/^Mật khẩu/).fill("password123");
    await page.locator(".account-form:visible").getByRole("button", { name: "Đăng nhập" }).click();
    await expect(page).toHaveURL(/\/editor\/hy-su\?theme=gold$/);
    await expect(page.getByRole("textbox", { name: "Tên thiệp", exact: true })).toHaveValue("Thiệp chờ xuất bản");
    await expect(page.locator(".publishing-dialog")).toBeVisible();
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe("Thiệp chờ xuất bản");
  });

  test("preview publish guest registration returns to the editor", async ({ page }) => {
    await page.route(`${mockUrl}/auth/v1/signup**`, (route) => route.fulfill({ json: session, headers: { "Access-Control-Allow-Origin": "*" } }));
    await page.goto("/editor/hy-su?theme=gold");
    await page.getByRole("textbox", { name: "Tên thiệp", exact: true }).fill("Thiệp từ xem trước");
    await page.getByRole("textbox", { name: "Tên thiệp", exact: true }).blur();
    const preview = page.getByRole("link", { name: "Xem trước" });
    await expect(preview).toHaveAttribute("href", /returnTo=.*theme%3Dgold/);
    await page.goto((await preview.getAttribute("href"))!);
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    await expect(page).toHaveURL(/\/dang-nhap\?/);
    await page.locator(".account-card:visible").getByRole("link", { name: "Tạo tài khoản" }).click();
    await expect(page.getByRole("heading", { name: "Tạo tài khoản" })).toBeVisible();
    expect(new URL(page.url()).searchParams.get("next")).toBe("/editor/hy-su?theme=gold&publish=1");
    const form = page.locator(".account-form:visible");
    await form.getByLabel("Email").fill("mai.anh@example.test");
    await form.locator("#account-password").fill("password123");
    await form.locator("#account-confirmation").fill("password123");
    await form.getByRole("button", { name: "Tạo tài khoản" }).click();
    await expect(page).toHaveURL(/\/editor\/hy-su\?theme=gold$/);
    await expect(page.locator(".publishing-dialog")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Tên thiệp", exact: true })).toHaveValue("Thiệp từ xem trước");
    expect(rows).toHaveLength(1);
  });

  test("expired cloud session preserves its local changes and resumes publish", async ({ page }) => {
    await signIn(page);
    await page.goto("/editor/hy-su");
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
    const cloudId = rows[0].id;
    await page.goto(`/editor/cloud/${cloudId}`);
    const name = page.getByRole("textbox", { name: "Tên thiệp", exact: true });
    await name.fill("Thiệp sau khi hết phiên");
    let expired = true;
    await page.route(`${mockUrl}/auth/v1/user`, (route) => expired
      ? route.fulfill({ status: 401, json: { code: "session_not_found", msg: "Session expired" }, headers: { "Access-Control-Allow-Origin": "*" } })
      : route.continue());
    await page.route(`${mockUrl}/auth/v1/token**`, (route) => route.fulfill({ json: session, headers: { "Access-Control-Allow-Origin": "*" } }));
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    await expect(page).toHaveURL(/\/dang-nhap\?/);
    const next = new URL(page.url()).searchParams.get("next")!;
    expect(next).toMatch(new RegExp(`^/editor/cloud/${cloudId}\\?localDraft=[a-f0-9-]+&publish=1$`));
    expired = false;
    const form = page.locator(".account-form:visible");
    await form.getByLabel("Email").fill("mai.anh@example.test");
    await form.locator("#account-password").fill("password123");
    await form.getByRole("button", { name: "Đăng nhập" }).click();
    await expect(page).toHaveURL(new RegExp(`/editor/cloud/${cloudId}$`));
    await expect(page.getByRole("textbox", { name: "Tên thiệp", exact: true })).toHaveValue("Thiệp sau khi hết phiên");
    await expect(page.locator(".publishing-dialog")).toBeVisible();
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe("Thiệp sau khi hết phiên");
  });

  test("email confirmation retains publish intent and resumes the local draft", async ({ page }) => {
    let confirmation = "";
    await page.route(`${mockUrl}/auth/v1/signup**`, (route) => {
      confirmation = new URL(route.request().url()).searchParams.get("redirect_to") ?? "";
      return route.fulfill({ json: { user }, headers: { "Access-Control-Allow-Origin": "*" } });
    });
    await page.goto("/editor/hy-su");
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    await page.locator(".account-card:visible").getByRole("link", { name: "Tạo tài khoản" }).click();
    await expect(page.getByRole("heading", { name: "Tạo tài khoản" })).toBeVisible();
    const form = page.locator(".account-form:visible");
    await form.getByLabel("Email").fill("mai.anh@example.test");
    await form.locator("#account-password").fill("password123");
    await form.locator("#account-confirmation").fill("password123");
    await form.getByRole("button", { name: "Tạo tài khoản" }).click();
    await expect(form.getByRole("status")).toContainText("xác nhận tài khoản");
    const confirmUrl = new URL(confirmation);
    expect(confirmUrl.searchParams.get("next")).toBe("/editor/hy-su?publish=1");
    confirmUrl.searchParams.set("token_hash", "test-token");
    confirmUrl.searchParams.set("type", "email");
    await page.goto(confirmUrl.toString());
    await expect(page.locator(".publishing-dialog")).toBeVisible();
    await expect(page).toHaveURL(/\/editor\/hy-su$/);
    expect(rows).toHaveLength(1);
  });

  test("authenticated publish still opens the existing editor and preview dialogs", async ({ page }) => {
    await signIn(page);
    await page.goto("/editor/hy-su");
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    await expect(page.locator(".publishing-dialog")).toBeVisible();
    expect(rows).toHaveLength(0);
    await page.locator(".publishing-dialog").getByRole("button", { name: "Đóng", exact: true }).click();
    await page.goto("/demo/hy-su?autoPreview=true&returnTo=%2Feditor%2Fhy-su");
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    await expect(page.locator(".publishing-dialog")).toBeVisible();
    expect(rows).toHaveLength(0);
  });

  test("provides payment history in the editor account menu", async ({ page }) => {
    await signIn(page);
    await page.goto("/editor/hy-su");
    await page.getByRole("button", { name: "Tài khoản Mai Anh" }).click();
    await expect(page.getByRole("region", { name: "Menu tài khoản" }).getByRole("link", { name: "Lịch sử thanh toán" })).toHaveAttribute("href", "/lich-su-thanh-toan");
  });

  test("guests get a login button that returns to the editor with the draft preserved", async ({ page }) => {
    await page.goto("/editor/hy-su");
    const actions = page.locator(".editor-top-actions");
    const login = actions.getByRole("link", { name: "Đăng nhập" });
    await expect(login).toBeVisible();
    expect(await actions.evaluate((element) => element.lastElementChild?.previousElementSibling?.textContent)).toBe("Xuất bản");
    await expect(login).toHaveAttribute("href", "/dang-nhap?next=%2Feditor%2Fhy-su");
    await expect(page.locator(".editor-save-hint")).toHaveText("Lưu trên thiết bị");
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
    await page.getByRole("button", { name: "Chọn mẫu & cá nhân hóa" }).click();
    // The ceremony form is intentionally left unsaved: navigation must commit it to the device draft.
    await page.getByLabel("Tên cô dâu", { exact: true }).fill("Ngọc Hân");
    await page.getByRole("textbox", { name: "Tên thiệp", exact: true }).fill("Thiệp giữ khi đăng nhập");
    await login.click();
    await expect(page).toHaveURL(/\/dang-nhap\?next=%2Feditor%2Fhy-su$/);
    await page.goto("/editor/hy-su");
    await expect(page.getByRole("textbox", { name: "Tên thiệp", exact: true })).toHaveValue("Thiệp giữ khi đăng nhập");
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
    await page.getByRole("button", { name: "Chọn mẫu & cá nhân hóa" }).click();
    await expect(page.getByLabel("Tên cô dâu", { exact: true })).toHaveValue("Ngọc Hân");
  });

  test("shows identity, is never clipped, and closes on outside click, iframe click and Escape", async ({ page }) => {
    await signIn(page);
    await page.goto("/editor/the-eternity");
    const trigger = page.getByRole("button", { name: "Tài khoản Mai Anh" });
    await expect(trigger.locator(".account-avatar")).toHaveText("MA");
    await expect(trigger.locator("svg")).toBeVisible();
    const publish = await page.getByRole("button", { name: "Xuất bản", exact: true }).boundingBox();
    const triggerBox = await trigger.boundingBox();
    expect(triggerBox!.x).toBeGreaterThan(publish!.x + publish!.width);
    expect(Math.abs((triggerBox!.y + triggerBox!.height / 2) - (publish!.y + publish!.height / 2))).toBeLessThan(2);

    await trigger.click();
    const panel = page.getByRole("region", { name: "Menu tài khoản" });
    await expect(panel).toContainText("Mai Anh");
    await expect(panel).toContainText("mai.anh@example.test");
    await expect(panel.getByRole("link", { name: "Tài khoản của tôi" })).toHaveAttribute("href", "/tai-khoan");
    await expect(panel.getByRole("link", { name: "Thiệp của tôi" })).toHaveAttribute("href", "/thiep-cua-toi");
    await expect(panel.getByRole("link", { name: "Lịch sử thanh toán" })).toHaveAttribute("href", "/lich-su-thanh-toan");
    await expect(panel.getByRole("link", { name: "Kho mẫu thiệp" })).toHaveAttribute("href", "/templates");
    await expect(panel.getByRole("link", { name: "Về trang chủ" })).toHaveAttribute("href", "/");
    await expect(panel.getByRole("button", { name: "Đăng xuất" })).toBeVisible();
    await expect(panel.getByRole("link", { name: "Tài khoản của tôi" })).toBeFocused();
    // Every item must be the topmost element at its centre: nothing (iframe, panels) overlaps it.
    expect(await panel.evaluate((element) => [...element.querySelectorAll("a, button")].every((item) => {
      const box = item.getBoundingClientRect();
      return box.bottom <= innerHeight && box.right <= innerWidth && item.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    }))).toBe(true);

    await page.mouse.click(10, 400);
    await expect(panel).toHaveCount(0);
    await trigger.click();
    await expect(panel).toBeVisible();
    const previewFrame = page.locator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
    const heroText = previewFrame.contentFrame().locator('[data-text-id="hero.bride"]');
    await expect(heroText).toBeVisible();
    const target = await heroText.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    });
    const frameBox = await previewFrame.boundingBox();
    const scale = await previewFrame.evaluate((element) => element.getBoundingClientRect().width / (element as HTMLIFrameElement).offsetWidth);
    await page.mouse.click(frameBox!.x + target.x * scale, frameBox!.y + target.y * scale);
    await expect(panel).toHaveCount(0);
    await expect(heroText).toHaveAttribute("data-text-selected", "true");
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(panel).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");

    await trigger.click();
    await panel.getByRole("link", { name: "Kho mẫu thiệp" }).click();
    await expect(page).toHaveURL("/templates");
  });

  for (const viewport of [{ width: 1024, height: 768 }, { width: 820, height: 1180 }, { width: 768, height: 1024 }, { width: 701, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 640 }]) {
    test(`fits the header and viewport at ${viewport.width}px`, async ({ page }) => {
      await signIn(page);
      await page.setViewportSize(viewport);
      await page.goto("/editor/hy-su");
      const trigger = page.getByRole("button", { name: "Tài khoản Mai Anh" });
      await expect(trigger).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole("button", { name: "Xuất bản", exact: true })).toBeInViewport({ ratio: 1 });
      await noHorizontalOverflow(page);
      await trigger.click();
      const panel = page.getByRole("region", { name: "Menu tài khoản" });
      await expect(panel).toBeInViewport({ ratio: 1 });
      await expect(panel.getByRole("button", { name: "Đăng xuất" })).toBeInViewport({ ratio: 1 });
      await noHorizontalOverflow(page);
    });
  }

  test("guest login button fits on small phones", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("/editor/hy-su");
    await expect(page.getByRole("link", { name: "Đăng nhập" })).toBeInViewport({ ratio: 1 });
    await noHorizontalOverflow(page);
  });

  test("cloud editor reports sync states and warns before discarding unsynced changes", async ({ page }) => {
    await signIn(page);
    await page.goto("/editor/hy-su");
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
    await page.goto(`/editor/cloud/${rows[0].id}`);
    const status = page.locator(".editor-save-hint");
    await expect(status).toHaveText("Đã lưu vào tài khoản");
    await expect(status).toHaveAttribute("data-status", "saved");

    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa", exact: true }).click();
    await page.getByRole("group", { name: "Màu thiệp Hỷ Sự" }).getByRole("button", { name: "Vàng champagne" }).click();
    await expect(status).toHaveText("Chưa đồng bộ");

    const trigger = page.getByRole("button", { name: "Tài khoản Mai Anh" });
    const messages: string[] = [];
    page.once("dialog", (dialog) => { messages.push(dialog.message()); void dialog.dismiss(); });
    await trigger.click();
    await page.getByRole("link", { name: "Về trang chủ" }).click();
    await expect.poll(() => messages.length).toBe(1);
    expect(messages[0]).toContain("chưa lưu vào tài khoản");
    await expect(page).toHaveURL(`/editor/cloud/${rows[0].id}`);

    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(status).toHaveText("Đã lưu vào tài khoản");
    page.on("dialog", (dialog) => { messages.push(dialog.message()); void dialog.dismiss(); });
    await trigger.click();
    await page.getByRole("link", { name: "Thiệp của tôi" }).click();
    await expect(page).toHaveURL("/thiep-cua-toi");
    expect(messages).toHaveLength(1);
  });

  test("cloud editor recalculates the plan from unsaved effects", async ({ page }) => {
    await signIn(page);
    await page.goto("/editor/hy-su");
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
    await page.goto(`/editor/cloud/${rows[0].id}`);
    const indicator = page.locator(".editor-app:visible .editor-minimum-plan");
    await expect(indicator).toContainText("Premium · 249.000đ");
    await page.getByRole("button", { name: "Hiệu ứng rơi", exact: true }).click();
    await page.getByRole("button", { name: "Bướm", exact: true }).click();
    await expect(indicator).toContainText("Luxury · 349.000đ");
    await page.getByRole("button", { name: "Không hiệu ứng", exact: true }).click();
    await expect(indicator).toContainText("Premium · 249.000đ");
  });

  test("real configured gift QR raises the cloud editor plan and disabling it lowers the plan", async ({ page }) => {
    await signIn(page);
    await page.goto("/editor/hy-su");
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
    const content = rows[0].content as { wedding: { gift: { demo: boolean } } };
    content.wedding.gift.demo = false;
    await page.goto(`/editor/cloud/${rows[0].id}`);
    const indicator = page.locator(".editor-app:visible .editor-minimum-plan");
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
    await page.getByRole("button", { name: "Chọn mẫu & cá nhân hóa" }).click();
    await page.getByRole("checkbox", { name: /Xác nhận tham dự/ }).uncheck();
    await expect(indicator).toContainText("Basic · 129.000đ");
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find((item) => /^hy:presentation:[0-9a-f-]{36}:v1$/.test(item))!;
      const presentation = JSON.parse(localStorage.getItem(key)!);
      presentation.giftSettings = {
        enabled: true, style: "traditional",
        recipients: {
          bride: { enabled: true, name: "An", bankName: "Ngân hàng", accountHolder: "An", accountNumber: "123", qrImage: "/images/couple.jpg" },
          groom: { enabled: false },
        },
      };
      localStorage.setItem(key, JSON.stringify(presentation));
      window.dispatchEvent(new Event("hy-studio-storage"));
    });
    await expect(indicator).toContainText("Premium · 249.000đ");
    await indicator.locator("summary").click();
    await expect(indicator.getByRole("note")).toContainText("Mã QR quà mừng cưới");
    await indicator.locator("summary").click();
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Quà mừng cưới", exact: true }).click();
    await page.getByLabel("Bật phần quà mừng cưới").uncheck();
    await expect(indicator).toContainText("Basic · 129.000đ");
  });

  test("sign out leaves the editor through the guarded flow", async ({ page }) => {
    await signIn(page);
    await page.goto("/editor/hy-su");
    await page.getByRole("button", { name: "Tài khoản Mai Anh" }).click();
    await page.getByRole("button", { name: "Đăng xuất" }).click();
    await expect(page).toHaveURL("/");
  });

  test("navigating away pauses editor music and Back resumes it", async ({ page }) => {
    await page.addInitScript(observeAudio);
    await signIn(page);
    await page.goto("/editor/the-eternity");
    const element = page.locator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
    const frame = (await (await element.elementHandle())!.contentFrame())!;
    const toggle = frame.locator(".wedding-music-toggle");
    await expect(toggle).toHaveAttribute("aria-busy", "false");
    if (await toggle.getAttribute("aria-pressed") !== "true") await toggle.evaluate((button: HTMLButtonElement) => button.click());
    await expect.poll(() => activeCount(page)).toBe(1);
    await page.getByRole("button", { name: "Tài khoản Mai Anh" }).click();
    await page.getByRole("link", { name: "Kho mẫu thiệp" }).click();
    await expect(page).toHaveURL("/templates");
    await expect.poll(() => activeCount(page)).toBe(0);
    await page.goBack();
    await expect(page).toHaveURL("/editor/the-eternity");
    await expect.poll(() => activeCount(page)).toBe(1);
  });
});
