import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { PayOS } from "@payos/node";

test("local referral registration, login, checkout and private customer projection", {
  timeout: 300000, skip: !process.env.CARDORA_REFERRAL_LOCAL_CONFIG,
}, async () => {
  const configPath = process.env.CARDORA_REFERRAL_LOCAL_CONFIG;
  const workdir = process.env.CARDORA_REFERRAL_LOCAL_WORKDIR;
  assert.ok(configPath && workdir, "Explicit task-owned local configuration and checkout required.");
  const { readFileSync } = await import("node:fs");
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  const { readdirSync } = await import("node:fs");
  assert.ok(!readdirSync(workdir).some((name)=>name.startsWith(".env")),"The fixture checkout must not contain hosted environment files.");
  for (const value of [config.API_URL, config.DB_URL]) {
    assert.equal(new URL(value).hostname, "127.0.0.1", "Never run against hosted Supabase.");
  }
  assert.equal(new URL(config.DB_URL).port, "55322");
  const sql = (query) => execFileSync("psql", ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", config.DB_URL, "-f", "-"],
    { input: query, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
  const service = createClient(config.API_URL, config.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  async function account(prefix) {
    const email = `${prefix}-${randomUUID()}@example.test`, password = randomUUID();
    const result = await service.auth.admin.createUser({ email, password, email_confirm: true });
    assert.ifError(result.error);
    return { id: result.data.user.id, email, password };
  }
  const owner = await account("referral-studio"), administrator = await account("referral-admin");
  sql(`insert into public.cardora_admins(user_id) values('${administrator.id}')`);
  const partner = JSON.parse(sql(`set role authenticated; set request.jwt.claim.sub='${owner.id}';
    select to_jsonb(public.register_partner('Referral Fixture Studio','Fixture Owner','fixture@example.test','0900123456',null,true))`));
  sql(`set role authenticated; set request.jwt.claim.sub='${administrator.id}';
    select public.review_partner('${partner.id}','approve','Local referral fixture')`);

  const checksum = "isolated-referral-checksum";
  const sdk = new PayOS({ clientId: "fixture", apiKey: "fixture", checksumKey: checksum, logLevel: "off" });
  const links = new Map();
  let paid = false;
  const provider = createServer(async (req, res) => {
    try {
      let data;
      if (req.method === "POST" && req.url === "/v2/payment-requests") {
        let text = ""; for await (const chunk of req) text += chunk;
        const input = JSON.parse(text);
        data = { orderCode: input.orderCode, amount: input.amount, currency: "VND", status: "PENDING",
          paymentLinkId: `fixture-${randomUUID()}`, checkoutUrl: "https://example.test/checkout", qrCode: "fixture-qr",
          expiredAt: input.expiredAt };
        links.set(input.orderCode, data);
      } else if (req.method === "GET") {
        const link = links.get(Number(req.url.split("/").at(-1)));
        assert.ok(link);
        data = { id: link.paymentLinkId, orderCode: link.orderCode, amount: link.amount,
          amountPaid: paid ? link.amount : 0, amountRemaining: paid ? 0 : link.amount,
          status: paid ? "PAID" : "PENDING",
          transactions: paid ? [{ reference: `fixture-${link.orderCode}`, amount: link.amount }] : [] };
      } else { res.writeHead(404).end(); return; }
      const signature = await sdk.crypto.createSignatureFromObj(data, checksum);
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ code: "00", desc: "OK", data, signature }));
    } catch (error) { res.writeHead(500).end(String(error)); }
  });
  provider.listen(0, "127.0.0.1"); await once(provider, "listening");
  const base = "http://localhost:3208";
  const production = process.env.CARDORA_REFERRAL_LOCAL_PRODUCTION === "true";
  const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", ...(production ? ["start"] : ["dev", "--webpack"]), "--hostname", "localhost", "--port", "3208"], {
    cwd: workdir, env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: production ? "production" : "development",
      NEXT_PUBLIC_SUPABASE_URL: config.API_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: config.ANON_KEY,
      SUPABASE_SERVICE_ROLE_KEY: config.SERVICE_ROLE_KEY, APP_BASE_URL: production ? base.replace("http:","https:") : base,
      PAYOS_BASE_URL: `http://127.0.0.1:${provider.address().port}`,
      PAYOS_CLIENT_ID: "fixture", PAYOS_API_KEY: "fixture", PAYOS_CHECKSUM_KEY: checksum,
      ENABLE_LIVE_PARTNER_COMMISSIONS: "true", NEXT_PUBLIC_CARDORA_DEV_PAYMENTS: "true" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = ""; app.stdout.on("data", (chunk) => { logs += chunk; }); app.stderr.on("data", (chunk) => { logs += chunk; });
  let browser;
  try {
    let ready = false;
    for (let i = 0; i < 100; i++) {
      assert.equal(app.exitCode, null, logs);
      try { if ((await fetch(base)).ok) { ready = true; break; } } catch {}
      await sleep(1000);
    }
    assert.ok(ready, logs);
    for (const path of ["/api/music-library", "/api/invitations/00000000-0000-4000-8000-000000000000/publication",
      "/editor/hy-su", "/demo/hy-su?editorPreview=true&continuousEditor=true&freshEditor=true"]) {
      await fetch(`${base}${path}`);
    }
    browser = await chromium.launch();
    const authenticatedBuyer=await account("referral-authenticated");
    const authenticatedClient=createClient(config.API_URL,config.ANON_KEY,{auth:{persistSession:false}});
    const authenticatedLogin=await authenticatedClient.auth.signInWithPassword({
      email:authenticatedBuyer.email,password:authenticatedBuyer.password,
    });
    assert.ifError(authenticatedLogin.error);
    const alreadySignedIn=await browser.newContext();
    await alreadySignedIn.addCookies([{name:"sb-127-auth-token",
      value:`base64-${Buffer.from(JSON.stringify(authenticatedLogin.data.session)).toString("base64url")}`,url:base}]);
    const signedInPage=await alreadySignedIn.newPage();
    await signedInPage.goto(`${base}/?ref=${partner.referral_code}`);
    assert.equal(sql(`select partner_id from public.partner_referral_attributions where user_id='${authenticatedBuyer.id}'`),partner.id);
    await signedInPage.goto(`${base}/templates`);
    await signedInPage.reload();
    assert.ok((await alreadySignedIn.cookies()).some((cookie)=>cookie.name==="cardora_referral"));
    await alreadySignedIn.close();
    for (const [width, newlyRegistered] of [[1440, true], [390, false]]) {
      paid = false;
      const buyer = newlyRegistered ? { email: `referral-new-${randomUUID()}@example.test`, password: randomUUID() } : await account("referral-existing");
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      const page = await context.newPage();
      await page.goto(`${base}/?ref=${partner.referral_code}`, { waitUntil: "domcontentloaded" });
      const first = (await context.cookies()).find((cookie) => cookie.name === "cardora_referral");
      assert.ok(first?.httpOnly);
      assert.equal(first.sameSite, "Lax");
      assert.ok(first.expires - Date.now() / 1000 > 29 * 86400);
      await page.goto(`${base}/templates`);
      await page.reload();
      await page.goto(`${base}/${newlyRegistered ? "dang-ky" : "dang-nhap"}?next=%2Ftemplates`);
      await page.getByLabel("Email", { exact: true }).fill(buyer.email);
      await page.getByLabel("Mật khẩu", { exact: true }).fill(buyer.password);
      if (newlyRegistered) await page.getByLabel("Xác nhận mật khẩu", { exact: true }).fill(buyer.password);
      await page.locator(".account-form button[type=submit]").click();
      await page.waitForURL(`${base}/templates`, { timeout: 30000 });
      await sleep(1000);
      await page.reload({ waitUntil: "domcontentloaded" });
      const signedIn = createClient(config.API_URL, config.ANON_KEY, { auth: { persistSession: false } });
      const login = await signedIn.auth.signInWithPassword({ email: buyer.email, password: buyer.password });
      assert.ifError(login.error);
      const userId = login.data.user.id;
      const binding = sql(`begin read only; select partner_id from public.partner_referral_attributions where user_id='${userId}'; rollback;`);
      assert.equal(binding, partner.id, `Referral binding failed after ${newlyRegistered ? "registration" : "login"}.\n${logs}`);
      assert.equal((await context.cookies()).find((cookie) => cookie.name === "cardora_referral")?.value, first.value);
      await page.goto(`${base}/editor/hy-su`, { waitUntil: "domcontentloaded" });
      if (width < 768) await page.locator(".editor-mobile-more summary").click();
      await page.locator(".editor-account-trigger:visible").waitFor({ timeout: 30000 });
      await sleep(1000);
      await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
      try { await page.getByText("Đã lưu vào tài khoản.", { exact: false }).waitFor({ timeout: 30000 }); }
      catch (error) { throw new Error(`${error.message}\n${await page.locator(".editor-save-hint,.editor-notice").allTextContents()}\n${logs}`); }
      const draft = await signedIn.from("invitations").select("*").eq("owner_id", userId).single();
      assert.ifError(draft.error);
      const invitation = draft.data;
      const post = async (path, body) => {
        const response = await context.request.post(`${base}${path}`, { headers: { origin: base }, data: body });
        assert.ok(response.ok(), `${path}: ${response.status()} ${await response.text()}\n${logs}`);
        return response.json();
      };
      const slug = `referral-${randomUUID()}`;
      await page.getByRole("button",{name:"Đóng thông báo",exact:true}).click();
      await page.getByRole("button",{name:"Xuất bản",exact:true}).click();
      const dialog=page.locator(".publishing-dialog");
      await dialog.waitFor();
      const publishNew=dialog.getByRole("button",{name:"Xuất bản thiệp mới",exact:true});
      if(await publishNew.isVisible()) await publishNew.click();
      await dialog.getByLabel("Đường dẫn thiệp cưới").fill(slug);
      await dialog.locator(".publishing-plan").filter({has:page.locator("strong",{hasText:"Premium"})}).click();
      await dialog.getByRole("button",{name:"Xác nhận chọn gói",exact:true}).click();
      const checkoutResponse=page.waitForResponse((response)=>new URL(response.url()).pathname==="/api/payments/create"
        && response.request().method()==="POST");
      await dialog.getByRole("button",{name:"Thanh toán & Xuất bản",exact:true}).click();
      const createdCheckout=await checkoutResponse;
      assert.ok(createdCheckout.ok(),await createdCheckout.text());
      const checkout=await createdCheckout.json();
      await dialog.getByRole("heading",{name:"Thanh toán thiệp cưới",exact:true}).waitFor();
      assert.equal(checkout.amount, 249000);
      assert.equal(sql(`begin read only; select partner_id||'|'||source||'|'||rate_bps||'|'||eligible_amount
        from public.partner_payment_attributions where payment_order_id='${checkout.orderId}'; rollback;`),
      `${partner.id}|referral|3000|249000`);
      assert.equal(sql(`select count(*) from public.partner_live_checkouts where payment_order_id='${checkout.orderId}'`), "1");
      paid = true;
      const link = links.get(checkout.orderCode);
      const data = { orderCode: checkout.orderCode, amount: checkout.amount, description: "Cardora", accountNumber: "123",
        reference: `fixture-${checkout.orderCode}`, transactionDateTime: "2026-12-23 12:00:00", currency: "VND",
        paymentLinkId: link.paymentLinkId, code: "00", desc: "OK" };
      const webhook = { code: "00", desc: "success", success: true, data,
        signature: await sdk.crypto.createSignatureFromObj(data, checksum) };
      await post("/api/payments/webhook", webhook);
      await post("/api/payments/webhook", webhook);
      const status = await post("/api/payments/status", { orderId: checkout.orderId });
      assert.equal(status.fulfillmentStatus, "completed");
      await dialog.getByRole("heading",{name:"Thiệp cưới đã sẵn sàng!",exact:true}).waitFor({timeout:30000});
      assert.equal(sql(`select amount from public.partner_commission_ledger where payment_order_id='${checkout.orderId}'`), "74700");
      assert.equal(sql(`select count(*) from public.partner_commission_ledger where payment_order_id='${checkout.orderId}'`), "1");
      assert.equal(sql(`select count(*) from public.partner_invitations where invitation_id='${invitation.id}'`), "0");
      assert.equal(sql(`set role authenticated; set request.jwt.claim.sub='${owner.id}';
        select count(*) from public.invitations where id='${invitation.id}'`), "0");
      assert.equal(sql(`select count(*) from public.partner_members where user_id='${userId}'`), "0");
      const ownerAuth=createClient(config.API_URL,config.ANON_KEY,{auth:{persistSession:false}});
      const ownerLogin=await ownerAuth.auth.signInWithPassword({email:owner.email,password:owner.password});
      assert.ifError(ownerLogin.error);
      const studio=await browser.newContext({viewport:{width,height:900}});
      await studio.addCookies([{name:"sb-127-auth-token",
        value:`base64-${Buffer.from(JSON.stringify(ownerLogin.data.session)).toString("base64url")}`,url:base}]);
      const studioPage=await studio.newPage();
      await studioPage.goto(`${base}/partner/customers`);
      await studioPage.getByRole("button",{name:/Khách hàng giới thiệu/}).click();
      const customerData=await studio.request.get(`${base}/api/partner/customers`);
      assert.equal(customerData.status(),200);
      const inventory=await customerData.json();
      const referred=inventory.referrals;
      assert.equal(inventory.counts.customers,referred.length);
      assert.equal(inventory.counts.directCustomers,0);
      assert.equal(inventory.counts.directInvitations,0);
      assert.equal(inventory.counts.invitations,newlyRegistered?1:2);
      assert.equal(inventory.referredInvitations.length,inventory.counts.invitations);
      assert.equal(inventory.referredInvitations.reduce((sum,row)=>sum+row.earnedCommissions,0),
        newlyRegistered?74700:149400);
      for(const privateValue of [userId,invitation.id,buyer.email,first.value])
        assert.ok(!JSON.stringify(inventory.referredInvitations).includes(privateValue));
      const referralId=sql(`select md5('${partner.id}'||':'||'${userId}')`);
      const referredCustomer=referred.find((row)=>row.id===referralId);
      assert.equal(referredCustomer.earnedCommissions,74700);
      assert.equal(referredCustomer.eligibleSales,249000);
      const ownerTotals=JSON.parse(sql(`set role authenticated; set request.jwt.claim.sub='${owner.id}';
        select public.read_partner_commissions('${partner.id}')`));
      const adminTotals=JSON.parse(sql(`set role authenticated; set request.jwt.claim.sub='${administrator.id}';
        select public.read_partner_commissions('${partner.id}')`));
      assert.deepEqual(ownerTotals,adminTotals);
      assert.equal(referred.reduce((sum,row)=>sum+row.earnedCommissions,0),ownerTotals.earnedCommissions);
      assert.equal(referred.reduce((sum,row)=>sum+row.eligibleSales,0),ownerTotals.eligibleSales);
      const card=studioPage.locator("article").filter({hasText:referralId.slice(0,8)});
      await card.waitFor();
      assert.equal(await card.locator("a,button").count(),0,"referrals have no invitation-management actions");
      assert.ok(!(await studioPage.locator("body").innerText()).includes(buyer.email));
      assert.ok(await studioPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.equal((await studio.request.get(`${base}/api/invitations/${invitation.id}/publication`)).status(),404);
      await studioPage.goto(`${base}/partner/invitations`);
      await studioPage.getByRole("button",{name:/Thiệp giới thiệu/}).click();
      await studioPage.locator(".partner-customer-list article").first().waitFor();
      assert.equal(await studioPage.locator(".partner-customer-list article").count(),inventory.counts.invitations);
      assert.equal(await studioPage.locator(".partner-customer-list article a,.partner-customer-list article button").count(),0);
      await studioPage.goto(`${base}/partner`);
      assert.equal(await studioPage.locator(".partner-metrics > div").nth(0).locator("p").innerText(),String(inventory.counts.invitations));
      assert.equal(await studioPage.locator(".partner-metrics > div").nth(1).locator("p").innerText(),String(inventory.counts.customers));
      await studio.close();
      await page.goto(`${base}/w/${slug}`);
      await page.getByRole("button", { name: "Mở thiệp cưới" }).waitFor({ timeout: 30000 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await context.close();
    }
  } finally {
    await browser?.close();
    app.kill("SIGTERM");
    if (app.exitCode === null) await once(app, "exit");
    await new Promise((resolve, reject) => provider.close((error) => error ? reject(error) : resolve()));
  }
});
