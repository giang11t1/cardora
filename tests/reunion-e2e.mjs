import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { PayOS } from "@payos/node";

test("actual Reunion editor, Basic payment, public snapshot, republication and organizer partner lifecycle", { timeout: 600_000 }, async () => {
  const url = process.env.CARDORA_E2E_SUPABASE_URL;
  const anon = process.env.CARDORA_E2E_SUPABASE_ANON_KEY, service = process.env.CARDORA_E2E_SUPABASE_SERVICE_KEY;
  assert.equal(process.env.CARDORA_E2E_ISOLATED, "yes");
  assert.equal(url, "http://127.0.0.1:55321", "All operations must use the existing disposable Reunion stack.");
  assert.ok(anon && service);
  const admin = createClient(url, service, { auth: { persistSession: false } });
  async function account() {
    const email = `reunion-${randomUUID()}@example.test`, password = randomUUID();
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    assert.ifError(created.error);
    const client = createClient(url, anon, { auth: { persistSession: false } });
    const login = await client.auth.signInWithPassword({ email, password });
    assert.ifError(login.error);
    return { id: created.data.user.id, client, session: login.data.session };
  }
  const owner = await account(), reviewer = await account(), outsider = await account();
  const checksum = "isolated-reunion-checksum";
  const sdk = new PayOS({ clientId: "local-reunion", apiKey: "local-reunion", checksumKey: checksum, logLevel: "off" });
  const links = new Map(), paid = new Set();
  const mock = createServer(async (request, response) => {
    try {
      let data;
      if (request.method === "POST" && request.url === "/v2/payment-requests") {
        let raw = ""; for await (const chunk of request) raw += chunk;
        const input = JSON.parse(raw);
        assert.equal(input.amount, 129000);
        data = { orderCode: input.orderCode, amount: input.amount, currency: "VND", status: "PENDING",
          paymentLinkId: `reunion-${randomUUID()}`, checkoutUrl: "https://example.test/checkout", qrCode: "local-qr", expiredAt: input.expiredAt };
        links.set(input.orderCode, data);
      } else {
        const code = Number(request.url?.split("/").pop()), link = links.get(code);
        if (request.method !== "GET" || !link) { response.writeHead(404).end(); return; }
        data = { id: link.paymentLinkId, orderCode: code, amount: link.amount, amountPaid: paid.has(code) ? link.amount : 0,
          amountRemaining: paid.has(code) ? 0 : link.amount, status: paid.has(code) ? "PAID" : "PENDING",
          transactions: paid.has(code) ? [{ reference: `reunion-${code}`, amount: link.amount }] : [] };
      }
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
        code: "00", desc: "OK", data, signature: await sdk.crypto.createSignatureFromObj(data, checksum),
      }));
    } catch { response.writeHead(500).end("Local provider verification failed."); }
  });
  mock.listen(0, "127.0.0.1"); await once(mock, "listening");
  const directory = mkdtempSync(join(tmpdir(), "cardora-reunion-e2e-"));
  let app, browser, page, logs = "";
  const navigations = [];
  try {
    execFileSync("rsync", ["-a", "--exclude=.next", "--exclude=.git", "--exclude=node_modules", "--exclude=.env*",
      "--exclude=test-results", "--exclude=playwright-report", `${process.cwd()}/`, `${directory}/`]);
    symlinkSync(resolve("node_modules"), join(directory, "node_modules"));
    const probe = createServer(); probe.listen(0, "127.0.0.1"); await once(probe, "listening");
    const port = probe.address().port; await new Promise((resolveClose) => probe.close(resolveClose));
    const base = `http://127.0.0.1:${port}`;
    app = spawn(process.execPath, [join(directory, "node_modules/next/dist/bin/next"), "dev", "--webpack", "--hostname", "127.0.0.1", "--port", String(port)], {
      cwd: directory, env: {
        PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "development",
        NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: anon, SUPABASE_SERVICE_ROLE_KEY: service,
        NEXT_PUBLIC_CARDORA_REUNION: "local", NEXT_PUBLIC_CARDORA_DEV_PAYMENTS: "true", ENABLE_LIVE_PARTNER_COMMISSIONS: "true",
        APP_BASE_URL: base, PAYOS_BASE_URL: `http://127.0.0.1:${mock.address().port}`,
        PAYOS_CLIENT_ID: "local-reunion", PAYOS_API_KEY: "local-reunion", PAYOS_CHECKSUM_KEY: checksum,
      }, stdio: ["ignore", "pipe", "pipe"],
    });
    const capture = (chunk) => { logs = (logs + chunk.toString().replaceAll(service, "[redacted]").replaceAll(anon, "[redacted]")).slice(-14000); };
    app.stdout.on("data", capture); app.stderr.on("data", capture);
    let ready = false;
    for (let attempt = 0; attempt < 120; attempt++) {
      if (app.exitCode !== null) throw new Error(`Local application exited: ${logs}`);
      try { if ((await fetch(base)).ok) { ready = true; break; } } catch {}
      await sleep(1000);
    }
    assert.ok(ready, "The isolated local application must respond.");
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${Buffer.from(JSON.stringify(owner.session)).toString("base64url")}`, url: base }]);
    // First-time dev compilation emits a hot reload that can cancel a pending navigation.
    for (const path of ["/demo/the-reunion", "/editor/the-reunion", "/editor/00000000-0000-4000-8000-000000000000",
      "/editor/cloud/00000000-0000-4000-8000-000000000000", "/partner/customers", "/api/music-library",
      "/api/payments/prepare", "/api/payments/create", "/api/payments/webhook", "/api/payments/status",
      "/api/invitations/00000000-0000-4000-8000-000000000000/publications",
      "/api/invitations/00000000-0000-4000-8000-000000000000/publication/00000000-0000-4000-8000-000000000000",
      "/api/partner/customers", "/api/partner/invitations", "/api/public-invitation-asset"]) await context.request.get(`${base}${path}`);
    page = await context.newPage();
    page.on("framenavigated", (frame) => { if (frame === page.mainFrame()) logs += `\nNavigation: ${frame.url()}`; });
    const errors = []; page.on("pageerror", (error) => errors.push(error.message));
    const post = async (path, body) => {
      const response = await context.request.post(`${base}${path}`, { headers: { origin: base }, data: body });
      assert.ok(response.ok(), `${path}: ${response.status()} ${await response.text()}\n${logs}`);
      return response.json();
    };
    async function saved(id) {
      const result = await admin.from("invitations").select("*").eq("owner_id", owner.id).eq("id", id).single();
      assert.ifError(result.error); return result.data;
    }
    async function pay(invitation, slug, existingCheckout) {
      const identities = await admin.from("invitation_asset_identities").select("asset_key,object_name,status").eq("invitation_id", invitation.id).eq("owner_id", owner.id);
      assert.ifError(identities.error);
      const map = Object.fromEntries(identities.data.filter((asset) => asset.status === "ready").map((asset) => [asset.asset_key, asset.object_name]));
      let checkout = existingCheckout;
      if (!checkout) {
        const prepared = await post("/api/payments/prepare", { operationType: "publication", invitationId: invitation.id,
          expectedUpdatedAt: invitation.updated_at, plan: "basic", slug, assetMap: map, bilingual: false });
        assert.equal(prepared.amount, 129000);
        checkout = await post("/api/payments/create", { operationId: prepared.operationId });
      }
      const link = links.get(checkout.orderCode); assert.ok(link);
      paid.add(checkout.orderCode);
      const data = { orderCode: checkout.orderCode, amount: 129000, description: "Cardora", accountNumber: "local",
        reference: `reunion-${checkout.orderCode}`, transactionDateTime: "2027-01-07 12:00:00", currency: "VND",
        paymentLinkId: link.paymentLinkId, code: "00", desc: "OK" };
      const webhook = { code: "00", desc: "success", success: true, data, signature: await sdk.crypto.createSignatureFromObj(data, checksum) };
      await post("/api/payments/webhook", webhook);
      const status = await post("/api/payments/status", { orderId: checkout.orderId });
      assert.equal(status.status, "paid"); assert.equal(status.fulfillmentStatus, "completed");
      assert.equal(status.publicPath, `/w/${slug}`);
      await post("/api/payments/webhook", webhook);
      const publication = await admin.from("invitation_publications").select("*").eq("slug", slug).single();
      assert.ifError(publication.error);
      const entitlement = await admin.from("invitation_publication_entitlements").select("*").eq("publication_id", publication.data.id).single();
      assert.ifError(entitlement.error); assert.equal(entitlement.data.package_id, "basic"); assert.equal(entitlement.data.source, "payment");
      const order = await admin.from("payment_orders").select("*").eq("id", checkout.orderId).single(); assert.ifError(order.error);
      assert.ok(Math.abs((Date.parse(entitlement.data.expires_at) - Date.parse(order.data.fulfilled_at)) / 86400000 - 90) < .001);
      const expectedContent = structuredClone(invitation.content.reunion);
      for (const image of [expectedContent.cover, ...expectedContent.gallery].filter(Boolean)) if (map[image.src]) image.src = `storage://${map[image.src]}`;
      assert.deepEqual(publication.data.published_snapshot.content.reunion, expectedContent);
      assert.ok(!publication.data.published_snapshot.bilingual);
      assert.equal(publication.data.published_snapshot.theme_configuration.music.enabled, false);
      return { publication: publication.data, order: order.data };
    }
    await page.goto(`${base}/templates`);
    await page.getByRole("button", { name: "Họp lớp", exact: true }).click();
    await expect(page.locator(".template-card")).toHaveCount(1);
    await page.getByRole("link", { name: "Xem chi tiết mẫu The Reunion", exact: true }).click();
    await expect(page.getByRole("heading", { name: "The Reunion", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Dùng mẫu này", exact: true }).click();
    try { await expect(page.getByLabel("Tên lớp", { exact: true })).toBeVisible({ timeout: 30000 }); }
    catch (error) { throw new Error(`${error.message}\nEditor URL: ${page.url()}\n${await page.locator("body").innerText()}\nLocal drafts: ${await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("hy:reunion")).map((key) => [key, localStorage.getItem(key)]))}\nErrors: ${errors.join(", ")}`); }
    const id = page.url().split("/").pop();
    const before = await admin.from("invitations").select("id").eq("owner_id", owner.id);
    assert.ifError(before.error); assert.equal(before.data.length, 0, "Editing must not autosave a cloud draft.");
    await page.setViewportSize({ width: 390, height: 844 });
    const fields = { "Tên lớp": "12A Reunion E2E", "Tên trường": "Trường kiểm thử", "Niên khóa": "2004–2007",
      "Kỷ niệm ngày gặp lại": "20 năm ngày trở về", "Tiêu đề sự kiện": "Hẹn nhau dưới mái trường",
      "Thư mời": "Mời các bạn về trường xưa.", "Người tổ chức": "Ban liên lạc 12A", "Thông tin liên hệ": "0900123456",
      "Tên địa điểm": "Sân trường kỷ niệm", "Địa chỉ": "12 Phố Huế, Hà Nội", "Lời nhắn": "Gặp lại thanh xuân.",
      "Ngày và giờ gặp mặt": "2028-08-02T09:30" };
    for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: !["Thư mời", "Lời nhắn"].includes(label) }).fill(value);
    await page.getByLabel("Ngày và giờ", { exact: true }).fill("2028-08-02T10:00");
    await page.getByLabel("Hoạt động", { exact: true }).first().fill("Gặp lại thầy cô");
    await page.getByLabel("Liên kết Google Maps", { exact: true }).fill("https://www.google.com/maps/search/?api=1&query=Hanoi");
    await page.getByRole("button", { name: "Thêm địa điểm", exact: true }).click();
    await page.getByLabel("Tên địa điểm", { exact: true }).nth(1).fill("Nhà hàng họp lớp");
    await page.getByLabel("Địa chỉ", { exact: true }).nth(1).fill("Hà Nội");
    await page.getByLabel("Liên kết Google Maps", { exact: true }).nth(1).fill("https://maps.google.com/?q=21.0285,105.8542");
    await page.getByLabel("Màu thiệp", { exact: true }).selectOption("school");
    await page.getByLabel("Ảnh bìa", { exact: true }).setInputFiles(resolve("public/images/reunion/classroom.webp"));
    await expect(page.getByRole("button", { name: "Lưu bản nháp", exact: true })).toBeEnabled();
    await page.getByLabel("Chú thích ảnh", { exact: true }).fill("Kỷ niệm lớp học");
    await page.getByLabel("Vị trí ngang", { exact: true }).fill("65");
    await expect(page.frameLocator('iframe[title="Xem trước thiệp họp lớp"]').getByText("12A Reunion E2E", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.getByText("Đã lưu vào tài khoản.", { exact: true })).toBeVisible({ timeout: 30000 });
    const initial = await saved(id);
    assert.equal(initial.template_id, "the-reunion");
    assert.equal(initial.content.reunion.locations.length, 2);
    assert.equal(initial.content.reunion.schedule[0].title, "Gặp lại thầy cô");
    assert.equal(initial.theme_configuration.themeVariant, "school");
    await page.goto(`${base}/editor/cloud/${id}`);
    for (const [label, value] of Object.entries(fields)) await expect(page.getByLabel(label, { exact: !["Thư mời", "Lời nhắn"].includes(label) }).first()).toHaveValue(value);
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    await expect(page.locator(".publishing-plan.selected")).toContainText("Basic");
    await expect(page.locator(".publishing-bilingual")).toHaveCount(0);
    const slug = `reunion-${randomUUID()}`;
    await page.getByLabel("Đường dẫn thiệp cưới", { exact: true }).fill(slug);
    await expect(page.getByRole("button", { name: "Thanh toán & Xuất bản", exact: true })).toBeEnabled({ timeout: 30000 });
    const createdCheckout = page.waitForResponse((response) => response.url().endsWith("/api/payments/create") && response.request().method() === "POST");
    await page.getByRole("button", { name: "Thanh toán & Xuất bản", exact: true }).click();
    const checkoutResponse = await createdCheckout;
    assert.ok(checkoutResponse.ok(), await checkoutResponse.text());
    const checkout = await checkoutResponse.json();
    const first = await pay(await saved(id), slug, checkout);
    await page.getByRole("button", { name: "Đóng", exact: true }).click();
    const publicPage = await (await browser.newContext()).newPage();
    await publicPage.goto(`${base}/w/${first.publication.slug}`);
    await publicPage.getByRole("button", { name: "Mở thiệp họp lớp", exact: true }).click();
    for (const text of ["12A Reunion E2E", "Trường kiểm thử", "2004–2007", "Gặp lại thầy cô", "Sân trường kỷ niệm", "Ban liên lạc 12A"]) await expect(publicPage.getByText(text, { exact: false }).first()).toBeVisible();
    assert.equal(await publicPage.locator(".wedding-rsvp,.guestbook-form,.invitation-language-switcher").count(), 0);
    assert.match(await publicPage.getByRole("link", { name: /Chỉ đường/ }).first().getAttribute("href"), /google\.com\/maps/);
    await expect(publicPage.getByText("Nhà hàng họp lớp", { exact: true })).toBeVisible();
    await expect(publicPage.locator(".reunion-cover img")).toHaveAttribute("src", /\/api\/public-invitation-asset/);
    await page.goto(`${base}/editor/cloud/${id}`);
    await page.getByLabel("Tên lớp", { exact: true }).fill("12A REPUBLISHED");
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.getByText("Đã lưu vào tài khoản.", { exact: true })).toBeVisible();
    const updatedPublication = page.waitForResponse((response) => response.url().includes("/publication/") && response.request().method() === "PATCH");
    await page.getByRole("button", { name: "Cập nhật bản công khai", exact: true }).click();
    const updateResponse = await updatedPublication;
    assert.ok(updateResponse.ok(), `Republication: ${await updateResponse.text()}`);
    await expect(page.getByText("Đã cập nhật bản công khai.", { exact: true })).toBeVisible();
    await publicPage.reload(); await publicPage.getByRole("button", { name: "Mở thiệp họp lớp", exact: true }).click();
    await expect(publicPage.getByText("12A REPUBLISHED", { exact: true }).first()).toBeVisible();
    const second = await pay(await saved(id), `reunion-second-${randomUUID()}`);
    assert.notEqual(second.publication.id, first.publication.id);
    await page.setViewportSize({ width: 1440, height: 900 });
    const denied = await outsider.client.from("invitations").select("id").eq("id", id);
    assert.ifError(denied.error); assert.deepEqual(denied.data, []);
    assert.ifError((await admin.from("cardora_admins").insert({ user_id: reviewer.id })).error);
    const registered = await owner.client.rpc("register_partner", { p_studio_name: "Local Reunion Studio", p_contact_name: "Local Organizer",
      p_contact_email: "reunion@example.test", p_contact_phone: "0900123456", p_website_url: null, p_accept_terms: true });
    assert.ifError(registered.error);
    assert.ifError((await reviewer.client.rpc("review_partner", { p_partner_id: registered.data.id, p_action: "approve", p_reason: "Isolated Reunion lifecycle" })).error);
    await page.goto(`${base}/partner/customers`);
    await page.getByRole("button", { name: "Thêm khách hàng", exact: true }).click();
    await page.getByLabel("Loại khách hàng").selectOption("reunion");
    await page.getByLabel("Người tổ chức hoặc tổ chức", { exact: true }).fill("Ban tổ chức Reunion E2E");
    await page.getByRole("button", { name: "Lưu khách hàng", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Ban tổ chức Reunion E2E", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Tạo thiệp cho khách hàng", exact: true }).click();
    await expect(page.getByRole("radio", { name: /The Reunion/ })).toBeChecked();
    await page.getByRole("button", { name: "Tạo thiệp", exact: true }).click();
    await expect(page.getByLabel("Tên lớp", { exact: true })).toBeVisible();
    const partnerId = page.url().split("/").pop();
    await expect(page.getByLabel("Người tổ chức", { exact: true })).toHaveValue("Ban tổ chức Reunion E2E");
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect(page.getByText("Đã lưu vào tài khoản.", { exact: true })).toBeVisible();
    const partnerPublication = await pay(await saved(partnerId), `partner-reunion-${randomUUID()}`);
    const attribution = await admin.from("partner_payment_attributions").select("*").eq("payment_order_id", partnerPublication.order.id).single();
    assert.ifError(attribution.error); assert.equal(attribution.data.partner_id, registered.data.id); assert.equal(attribution.data.source, "direct_sale");
    const commissions = await admin.from("partner_commission_ledger").select("amount").eq("payment_order_id", partnerPublication.order.id);
    assert.ifError(commissions.error); assert.deepEqual(commissions.data.map((entry) => entry.amount), [38700]);
    await publicPage.goto(`${base}/w/${partnerPublication.publication.slug}`);
    await publicPage.getByRole("button", { name: "Mở thiệp họp lớp", exact: true }).click();
    await expect(publicPage.getByText("Ban tổ chức Reunion E2E", { exact: true })).toBeVisible();
    assert.deepEqual(errors, []);
    console.log("Verified real local application: gallery, editor/live preview, explicit save/reopen, Basic pricing/90-day entitlements, signed payment, protected public content, republication, independent publications, organizer partner UI and exactly-once commission.");
  } catch (error) {
    throw new Error(`${error.message}\nNavigation: ${JSON.stringify(navigations)}\nCurrent page: ${page?.url()}\n${await page?.locator("body").innerText().catch(() => "")}\nLocal application log:\n${logs}`, { cause: error });
  } finally {
    await browser?.close();
    if (app && app.exitCode === null) { app.kill("SIGTERM"); await once(app, "exit"); }
    await new Promise((resolveClose) => mock.close(resolveClose));
    rmSync(directory, { recursive: true, force: true });
  }
});
