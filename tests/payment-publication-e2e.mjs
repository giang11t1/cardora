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
import { chromium } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { PayOS } from "@payos/node";

// Requires a disposable local Supabase stack with this project's migrations; test payment records are retained.
test("fresh Basic checkout publishes the protected snapshot exactly once", { timeout: 240_000 }, async () => {
  const url = process.env.CARDORA_E2E_SUPABASE_URL;
  const anonKey = process.env.CARDORA_E2E_SUPABASE_ANON_KEY;
  const serviceKey = process.env.CARDORA_E2E_SUPABASE_SERVICE_KEY;
  assert.equal(process.env.CARDORA_E2E_ISOLATED, "yes", "Explicit isolated-stack opt-in is required");
  assert.equal(url, "http://127.0.0.1:54321", "Only the isolated local Supabase endpoint is allowed");
  assert.ok(anonKey && serviceKey, "Local Supabase credentials are required");

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const auth = createClient(url, anonKey, { auth: { persistSession: false } });
  const email = `payment-e2e-${randomUUID()}@example.test`;
  const password = randomUUID();
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(created.error);
  const userId = created.data.user.id;
  const login = await auth.auth.signInWithPassword({ email, password });
  assert.ifError(login.error);
  assert.ok(login.data.session);

  const checksum = "isolated-payment-e2e-checksum";
  const sdk = new PayOS({ clientId: "test-client", apiKey: "test-api", checksumKey: checksum, logLevel: "off" });
  let link;
  let createCount = 0;
  let paid = false;
  const providerCalls = [];
  const mock = createServer(async (req, res) => {
    try {
      providerCalls.push(`${req.method} ${req.url}`);
      let data;
      if (req.method === "POST" && req.url === "/v2/payment-requests") {
        let body = "";
        for await (const chunk of req) body += chunk;
        const request = JSON.parse(body);
        assert.equal(request.amount, 129000);
        createCount++;
        link = { orderCode: request.orderCode, amount: request.amount, currency: "VND", status: "PENDING",
          paymentLinkId: `isolated-${randomUUID()}`, checkoutUrl: "https://example.test/checkout", qrCode: "mock-qr",
          expiredAt: request.expiredAt };
        data = link;
      } else if (req.method === "GET" && link && req.url === `/v2/payment-requests/${link.orderCode}`) {
        data = { id: link.paymentLinkId, orderCode: link.orderCode, amount: link.amount,
          amountPaid: paid ? 129000 : 0, amountRemaining: paid ? 0 : 129000,
          status: paid ? "PAID" : "PENDING", transactions: paid ? [{ reference: "isolated-reference", amount: 129000 }] : [] };
      } else {
        res.writeHead(404).end();
        return;
      }
      const signature = await sdk.crypto.createSignatureFromObj(data, checksum);
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ code: "00", desc: "OK", data, signature }));
    } catch (error) {
      providerCalls.push(String(error));
      res.writeHead(500).end(String(error));
    }
  });
  mock.listen(0, "127.0.0.1");
  await once(mock, "listening");
  const providerPort = mock.address().port;
  const dir = mkdtempSync(join(tmpdir(), "cardora-payment-e2e-"));
  let app;
  let browser;
  let logs = "";
  try {
    execFileSync("rsync", ["-a", "--exclude=.next", "--exclude=node_modules", "--exclude=.env*",
      "--exclude=test-results", "--exclude=playwright-report", `${process.cwd()}/`, `${dir}/`]);
    symlinkSync(resolve("node_modules"), join(dir, "node_modules"));
    const portServer = createServer();
    portServer.listen(0, "127.0.0.1");
    await once(portServer, "listening");
    const appPort = portServer.address().port;
    await new Promise((resolveClose, reject) => portServer.close((error) => error ? reject(error) : resolveClose()));
    const base = `http://localhost:${appPort}`;
    app = spawn(process.execPath, [join(dir, "node_modules/next/dist/bin/next"), "dev", "--webpack", "--hostname", "localhost", "--port", String(appPort)], {
      cwd: dir,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "development",
        NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: anonKey,
        SUPABASE_SERVICE_ROLE_KEY: serviceKey, NEXT_PUBLIC_CARDORA_DEV_PAYMENTS: "true",
        APP_BASE_URL: base, PAYOS_BASE_URL: `http://127.0.0.1:${providerPort}`,
        PAYOS_CLIENT_ID: "test-client", PAYOS_API_KEY: "test-api", PAYOS_CHECKSUM_KEY: checksum },
      stdio: ["ignore", "pipe", "pipe"],
    });
    app.stdout.on("data", (chunk) => { logs += chunk; });
    app.stderr.on("data", (chunk) => { logs += chunk; });
    let ready = false;
    for (let attempt = 0; attempt < 120; attempt++) {
      if (app.exitCode !== null) throw new Error(`Test application exited: ${logs}`);
      try { if ((await fetch(base)).ok) { ready = true; break; } } catch {}
      await sleep(1000);
    }
    assert.ok(ready, `Test application did not start: ${logs}`);

    browser = await chromium.launch();
    const context = await browser.newContext();
    const cookie = `base64-${Buffer.from(JSON.stringify(login.data.session)).toString("base64url")}`;
    await context.addCookies([{ name: "sb-127-auth-token", value: cookie, url: base }]);
    const page = await context.newPage();
    await page.goto(`${base}/editor/hy-su`);
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await page.getByText("Đã lưu vào tài khoản.", { exact: false }).waitFor({ timeout: 30000 });
    const savedResult = await admin.from("invitations").select("*").eq("owner_id", userId).single();
    assert.ifError(savedResult.error);
    const saved = savedResult.data;
    assert.equal(saved.template_id, "hy-su");
    assert.equal(saved.content.draft.rsvpEnabled, false);
    const slug = `payment-e2e-${randomUUID()}`;
    const api = async (path, body) => {
      const response = await context.request.post(`${base}${path}`, {
        headers: { origin: base, "content-type": "application/json" }, data: body,
      });
      const responseBody = await response.text();
      assert.ok(response.ok(), `${path}: ${response.status()} ${responseBody}\nProvider: ${providerCalls.join(", ")}\n${logs}`);
      return JSON.parse(responseBody);
    };
    const preparation = await api("/api/payments/prepare", {
      invitationId: saved.id, plan: "basic", slug, assetMap: {}, expectedUpdatedAt: saved.updated_at,
    });
    assert.equal(preparation.amount, 129000);
    const checkout = await api("/api/payments/create", { preparationId: preparation.preparationId });
    assert.equal(checkout.amount, 129000);
    assert.equal(createCount, 1);
    const protectedRow = await admin.from("payment_preparations").select("content_snapshot").eq("id", preparation.preparationId).single();
    assert.ifError(protectedRow.error);
    const protectedName = protectedRow.data.content_snapshot.content.wedding.couple.bride.name;
    assert.equal(protectedName, saved.content.draft.brideName);
    const modifiedContent = structuredClone(saved.content);
    modifiedContent.draft.brideName = "Changed After Checkout";
    const modified = await admin.from("invitations").update({
      title: "CHANGED AFTER PAYMENT PREPARATION", content: modifiedContent,
    }).eq("id", saved.id);
    assert.ifError(modified.error);

    paid = true;
    const data = { orderCode: checkout.orderCode, amount: 129000, description: "Cardora", accountNumber: "123",
      reference: "isolated-reference", transactionDateTime: "2026-12-14 12:00:00", currency: "VND",
      paymentLinkId: link.paymentLinkId, code: "00", desc: "OK" };
    const confirmation = { code: "00", desc: "success", success: true, data,
      signature: await sdk.crypto.createSignatureFromObj(data, checksum) };
    await api("/api/payments/webhook", confirmation);
    const status = await api("/api/payments/status", { orderId: checkout.orderId });
    assert.equal(status.status, "paid");
    assert.equal(status.fulfillmentStatus, "completed");
    assert.equal(status.publicPath, `/w/${slug}`);
    const order = await admin.from("payment_orders").select("*").eq("id", checkout.orderId).single();
    assert.ifError(order.error);
    const invitation = await admin.from("invitations").select("*").eq("id", saved.id).single();
    assert.ifError(invitation.error);
    assert.equal(invitation.data.status, "published");
    assert.equal(invitation.data.published_snapshot.title, saved.title);
    assert.equal(invitation.data.published_snapshot.content.wedding.couple.bride.name, protectedName);
    assert.equal(invitation.data.published_snapshot.content.draft.brideName, protectedName);
    assert.equal(invitation.data.title, "CHANGED AFTER PAYMENT PREPARATION");
    assert.equal(invitation.data.content.draft.brideName, "Changed After Checkout");
    const entitlement = await admin.from("invitation_publication_entitlements").select("*").eq("invitation_id", saved.id).single();
    assert.ifError(entitlement.error);
    assert.equal(entitlement.data.package_id, "basic");
    assert.equal(entitlement.data.status, "active");
    const days = (Date.parse(entitlement.data.expires_at) - Date.parse(order.data.fulfilled_at)) / 86400000;
    assert.ok(Math.abs(days - 90) < 0.001, `Expected 90-day expiry, got ${days}`);

    const anonymous = await browser.newContext();
    const publicPage = await anonymous.newPage();
    const activeResponse = await publicPage.goto(`${base}${status.publicPath}`);
    assert.equal(activeResponse.status(), 200);
    assert.match(activeResponse.headers()["cache-control"], /no-store/);
    await publicPage.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await publicPage.locator(".invitation-theme").waitFor({ state: "visible", timeout: 30000 });
    const rendered = await publicPage.locator("body").innerText();
    assert.ok(rendered.includes(protectedName));
    assert.ok(!rendered.includes("Changed After Checkout"));
    await anonymous.close();
    await api("/api/payments/webhook", confirmation);
    const repeated = await admin.from("invitations").select("published_at,published_snapshot").eq("id", saved.id).single();
    assert.ifError(repeated.error);
    assert.equal(repeated.data.published_at, invitation.data.published_at);
    assert.deepEqual(repeated.data.published_snapshot, invitation.data.published_snapshot);
    const repeatedEntitlement = await admin.from("invitation_publication_entitlements").select("*").eq("invitation_id", saved.id);
    assert.ifError(repeatedEntitlement.error);
    assert.equal(repeatedEntitlement.data.length, 1);
    assert.equal(repeatedEntitlement.data[0].expires_at, entitlement.data.expires_at);
    assert.equal(createCount, 1);
    const assetPath = `${userId}/${saved.id}/${randomUUID()}.jpg`;
    const uploaded = await admin.storage.from("invitation-assets").upload(assetPath, new Blob(["test-image"], { type: "image/jpeg" }));
    assert.ifError(uploaded.error);
    const assetRow = await admin.from("invitation_published_assets").insert({
      owner_id: userId, invitation_id: saved.id, object_name: assetPath,
    });
    assert.ifError(assetRow.error);
    const assetUrl = `${base}/api/public-invitation-asset?path=${encodeURIComponent(assetPath)}`;
    const activeAsset = await fetch(assetUrl);
    assert.equal(activeAsset.status, 200);
    assert.match(activeAsset.headers.get("cache-control"), /no-store/);
    assert.equal(await activeAsset.text(), "test-image");
    const rangedAsset = await fetch(assetUrl, { headers: { range: "bytes=0-3" } });
    assert.equal(rangedAsset.status, 206);
    assert.equal(rangedAsset.headers.get("content-range"), "bytes 0-3/10");
    assert.equal(await rangedAsset.text(), "test");
    const anonClient = createClient(url, anonKey, { auth: { persistSession: false } });
    assert.ok((await anonClient.storage.from("invitation-assets").createSignedUrl(assetPath, 3600)).error);
    const rawLookup = await fetch(`${url}/rest/v1/rpc/get_published_invitation`, {
      method: "POST", headers: { apikey: anonKey, "content-type": "application/json" }, body: JSON.stringify({ candidate: slug }),
    });
    assert.equal(rawLookup.status, 200);
    assert.match(rawLookup.headers.get("cache-control"), /no-store/);

    const expired = await admin.from("invitation_publication_entitlements").update({ expires_at: "2020-01-01T00:00:00Z" }).eq("id", entitlement.data.id);
    assert.ifError(expired.error);
    const guest = await browser.newContext();
    const expiredPage = await guest.newPage();
    const expiredResponse = await expiredPage.goto(`${base}${status.publicPath}`);
    assert.match(expiredResponse.headers()["cache-control"], /no-store/);
    await expiredPage.getByRole("heading", { name: "Thiệp mời đã hết thời hạn hiển thị" }).waitFor();
    assert.equal(await expiredPage.locator(".invitation-theme").count(), 0);
    assert.ok(!(await expiredPage.locator("body").innerText()).includes(protectedName));
    const publicLookup = await anonClient.rpc("get_published_invitation", { candidate: slug });
    assert.ifError(publicLookup.error);
    assert.deepEqual(publicLookup.data, { status: "expired" });
    assert.equal((await fetch(assetUrl)).status, 404);
    await guest.close();

    await page.goto(`${base}/editor/cloud/${saved.id}`);
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
    await page.getByRole("button", { name: "Chọn mẫu & cá nhân hóa" }).click();
    await page.getByLabel("Tên cô dâu").fill("Owner Edited Expired Draft");
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await page.getByText("Đã lưu vào tài khoản.", { exact: false }).waitFor({ timeout: 30000 });
    const ownerSaved = await admin.from("invitations").select("content,published_snapshot,wedding_slug").eq("id", saved.id).single();
    assert.ifError(ownerSaved.error);
    assert.equal(ownerSaved.data.content.draft.brideName, "Owner Edited Expired Draft");
    assert.equal(ownerSaved.data.wedding_slug, slug);
    assert.deepEqual(ownerSaved.data.published_snapshot, invitation.data.published_snapshot);
    const preservedOrder = await admin.from("payment_orders").select("*").eq("id", checkout.orderId).single();
    assert.ifError(preservedOrder.error);
    assert.deepEqual(preservedOrder.data, order.data);
    assert.equal((await admin.storage.from("invitation-assets").download(assetPath)).error, null);
    console.log(`Published ${status.publicPath}; Basic 129000 VND; 90 days; duplicate confirmation was idempotent.`);
  } finally {
    await browser?.close();
    if (app && app.exitCode === null) {
      app.kill("SIGTERM");
      await once(app, "exit");
    }
    await new Promise((resolveClose) => mock.close(resolveClose));
    rmSync(dir, { recursive: true, force: true });
  }
});
