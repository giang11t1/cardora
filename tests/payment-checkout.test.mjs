import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { randomInt } from "node:crypto";
import { getPaymentPlan } from "../src/lib/payment-plans.ts";
import { vietQrAccountNumber } from "../src/lib/payment-vietqr.ts";
import { paymentTransferDetailsSchema } from "../src/lib/payment-transfer-details.ts";
import { configuredSiteOrigin } from "../src/lib/site-metadata.ts";
import * as checkoutPerformance from "../src/lib/checkout-performance.ts";

const user = "11111111-1111-4111-8111-111111111111";
const prep = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const orderId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const operationId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const field = (id, value) => `${id}${String(Buffer.byteLength(value)).padStart(2, "0")}${value}`;
const account = "001234567890";
const vietQr = field("00", "01") + field("38", field("00", "A000000727")
  + field("01", field("00", "970422") + field("01", account)) + field("02", "QRIBFTTA"))
  + field("62", field("08", "Thanh toán"));
function load(path, imports) {
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const testModule = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (Object.hasOwn(imports, name)) return imports[name];
    throw new Error(`Unknown import ${name}`);
  }, testModule, testModule.exports);
  return testModule.exports;
}
function harness(options = {}) {
  const plan = getPaymentPlan(options.plan ?? "basic");
  const expiresAt = new Date((Math.floor(Date.now() / 1000) + 1800) * 1000).toISOString();
  const snapshot = options.snapshot ?? {
    id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    owner_id: user,
    template_id: "example",
    title: "Wedding",
    content: { draft: {} },
    theme_configuration: {},
  };
  const rawPreparation = options.preparation === undefined ? {
    id: prep, user_id: user, invitation_id: snapshot.id, plan_key: plan.key, payment_order_id: null,
    status: "active", content_snapshot: snapshot,
  } : options.preparation;
  const rawOperation = options.operation ?? null;
  const expectedAmount = options.expectedProviderAmount ?? plan.amount;
  const order = { id: options.checkoutOrder?.id ?? orderId, user_id: user,
    invitation_id: snapshot.id, provider_order_code: 12345678901234, plan_key: options.checkoutOrder?.plan_key ?? plan.key,
    amount: options.checkoutOrder?.amount ?? options.orderAmount ?? plan.amount, currency: "VND",
    status: "pending", fulfillment_status: "pending", publication_id: null, upgrade_from_plan: null,
    upgrade_expected_amount: null, wedding_slug: "our-wedding",
    expires_at: expiresAt, provider_payment_link_id: null, checkout_url: null, ...options.checkoutOrder };
  let created = options.existingLink ?? false, qr = options.existingLink ? options.qrCode ?? "legacy-qr" : null, creates = 0, gets = 0, rpcCalls = 0;
  let transferDetails = options.transferDetails ?? null, liveMarkers = 0;
  const bankTimeouts = [];
  const queriedTables = [];
  if (options.existingLink) {
    order.provider_payment_link_id = "legacy-link";
    order.checkout_url = "https://pay.payos.vn/legacy-link";
  }

  const provider = { paymentRequests: {
    create: async (request) => {
      if (options.providerDelay) await new Promise(resolve => setTimeout(resolve, options.providerDelay));
      creates++;
      assert.equal(request.amount, expectedAmount);
      assert.equal(request.orderCode, order.provider_order_code);
      assert.equal(request.returnUrl, new URL("/", configuredSiteOrigin()).toString());
      assert.equal(request.cancelUrl, request.returnUrl);
      if (options.timeout) throw new Error("timeout");
      return { paymentLinkId: "link", checkoutUrl: "https://pay.payos.vn/link", qrCode: options.qrCode ?? "qr", accountNumber: options.accountNumber, amount: expectedAmount,
        orderCode: order.provider_order_code, currency: "VND", status: "PENDING", expiredAt: request.expiredAt,
        bin: options.bin, accountName: options.accountName, description: options.description };
    },
    get: async () => {
      gets++;
      if (options.lookupError) throw new Error("lookup failed");
      return { id: options.existingLink ? "legacy-link" : "link", orderCode: order.provider_order_code, amount: options.providerAmount ?? order.amount, status: options.providerStatus ?? "PENDING" };
    },
  } };
  const admin = { rpc: async (name, args) => {
    rpcCalls++;
    if (name === "mark_partner_live_checkout") {
      liveMarkers++;
      assert.equal(args.p_order, order.id);
      assert.equal(args.p_user, user);
      return { data: null, error: options.liveMarkerError ? { code: "XX000" } : null };
    }
    if (name === "create_prepared_payment_order") {
      if (options.rpcError) return { error: { code: options.rpcError }, data: null };
      assert.equal(args.p_preparation_id, prep);
      assert.equal(args.p_user_id, user);
      assert.equal(args.p_amount, plan.amount);
      const first = !created;
      created = true;
      return { data: { order_id: orderId, created: first, qr_code: qr }, error: null };
    }
    if (name === "create_pending_publication_payment_order") {
      const first = !created;
      created = true;
      return { data: { order_id: orderId, created: first, qr_code: qr }, error: null };
    }
    if (options.storeError) return { error: { message: "failed" } };
    order.provider_payment_link_id = args.p_link_id;
    order.checkout_url = args.p_checkout_url;
    qr = args.p_qr_code;
    transferDetails = args.p_transfer_details;
    return { error: null };
  } };
  const session = {
    auth: { getUser: async () => ({ data: { user: { id: user } }, error: null }) },
    from: (table) => ({ select: () => {
      queriedTables.push(table);
      const query = {
        eq: () => query,
        maybeSingle: async () => ({ data: table === "payment_preparations" ? rawPreparation : rawOperation, error: null }),
      };
      return query;
    } }),
  };
  admin.from = () => ({ select: () => {
    const query = { eq: () => query, maybeSingle: async () => ({ data: { provider_qr_code: qr, provider_transfer_details: transferDetails }, error: null }) };
    return query;
  } });
  const service = load("../src/lib/payment-checkout.ts", {
    "server-only": {}, "node:crypto": { randomInt }, zod: { z },
    "@/lib/checkout-performance": checkoutPerformance,
    "@/lib/payos": {
      payosClient: () => { if (options.configError) throw new Error("Missing credentials"); return provider; },
      partnerCommissionCheckoutEnabled: () => !options.mockProvider
        && (process.env.NODE_ENV === "production" || process.env.ENABLE_LIVE_PARTNER_COMMISSIONS === "true"),
    },
    "@/lib/supabase/admin": { adminSupabase: () => admin },
    "@/lib/payment-repository": { findPaymentOrder: async () => order },
    "@/lib/payment-plans": { getPaymentPlan },
    "@/lib/supabase/server": { serverSupabase: async () => session },
    "@/lib/cloud-invitation": { categoryAwareCloudRowSchema: { safeParse: (value) => ({ success: true, data: value }) } },
    "@/lib/publishing-validation": { categoryPublishingError: () => "" },
    "@/lib/invitation-requirements": {
      validateInvitationPlan: (saved) => options.entitlement ?? (saved.theme_configuration.removeBranding
        ? { status: "upgrade_required", details: { selectedPlan: "basic", minimumPlan: "premium" } }
        : { status: "valid", minimumPlan: "basic", imageCount: 0 }),
    },
    "@/lib/payment-vietqr": { vietQrAccountNumber },
    "@/lib/payment-transfer-details": { paymentTransferDetailsSchema },
    "@/lib/payment-bank": { paymentBankName: async (bin, timeout) => {
      bankTimeouts.push(timeout);
      if (options.bankDelay) await new Promise(resolve => setTimeout(resolve, Math.min(options.bankDelay, timeout ?? options.bankDelay)));
      return options.bankUnavailable || options.bankDelay > timeout ? null : `Bank for ${bin}`;
    } },
    "@/lib/partner-invitation-access": { canAccessInvitation: async () => !options.restricted },
    "@/lib/site-metadata": { configuredSiteOrigin },
  });

  return { ...service, bankTimeouts, queriedTables, get creates() { return creates; }, get gets() { return gets; }, get rpcCalls() { return rpcCalls; }, get liveMarkers() { return liveMarkers; } };
}

test("suspended business invitation checkout never contacts PayOS", async () => {
  const h = harness({ restricted: true });
  await assert.rejects(h.createPreparedCheckout(prep, user), { code: "not_found" });
  assert.equal(h.creates, 0);
  assert.equal(h.gets, 0);
});
test("profiles checkout with a slow optional bank directory", async () => {
  const h = harness({ providerDelay: 100, bankDelay: 600, bin: "970422", accountNumber: account, accountName: "Cardora", description: "Checkout" });
  const started = performance.now();
  const checkout = await h.createPreparedCheckout(prep, user);
  const duration = performance.now() - started;
  console.log(`checkout (100ms PayOS + 600ms bank directory): ${duration.toFixed(1)}ms`);
  assert.equal(checkout.amount, 129000);
  assert.ok(checkout.qrCode);
  assert.equal(h.creates, 1);
  assert.deepEqual(h.bankTimeouts, [250]);
  assert.ok(duration < 2000, `Local checkout should remain under two seconds: ${duration.toFixed(1)}ms`);
});
test("copies the PayOS recipient account on creation and restores it from the saved VietQR", async () => {
  const h = harness({ qrCode: vietQr, accountNumber: account });
  assert.equal((await h.createPreparedCheckout(prep, user)).accountNumber, account);
  assert.equal((await h.createPreparedCheckout(prep, user)).accountNumber, account);
  assert.equal(h.creates, 1);
  const mismatch = harness({ qrCode: vietQr, accountNumber: "998877" });
  assert.equal((await mismatch.createPreparedCheckout(prep, user)).accountNumber, "998877", "structured PayOS response is authoritative");
});

test("production requires durable live checkout marking before PayOS; development never marks commissions eligible", async () => {
  const development = harness();
  await development.createPreparedCheckout(prep, user);
  assert.equal(development.liveMarkers, 0);
  process.env.NODE_ENV = "production"; process.env.APP_BASE_URL = "https://cardora.test";
  try {
    const h = harness({ liveMarkerError: true });
    await assert.rejects(h.createPreparedCheckout(prep, user), { code: "unavailable" });
    assert.equal(h.liveMarkers, 1); assert.equal(h.creates, 0); assert.equal(h.gets, 0);
    const replay = harness({ existingLink: true });
    await replay.createPreparedCheckout(prep, user);
    assert.equal(replay.liveMarkers, 1); assert.equal(replay.creates, 0);
  } finally { process.env.NODE_ENV = "development"; process.env.APP_BASE_URL = "http://localhost:3000"; }
});

test("explicit live development checkout marks eligibility, but a mock provider never does", async () => {
  const original = process.env.ENABLE_LIVE_PARTNER_COMMISSIONS;
  process.env.ENABLE_LIVE_PARTNER_COMMISSIONS = "true";
  try {
    const live = harness();
    await live.createPreparedCheckout(prep, user);
    assert.equal(live.liveMarkers, 1);
    const mock = harness({ mockProvider: true });
    await mock.createPreparedCheckout(prep, user);
    assert.equal(mock.liveMarkers, 0);
    const failed = harness({ liveMarkerError: true });
    await assert.rejects(failed.createPreparedCheckout(prep, user), { code: "unavailable" });
    assert.equal(failed.creates, 0);
  } finally {
    if (original === undefined) delete process.env.ENABLE_LIVE_PARTNER_COMMISSIONS;
    else process.env.ENABLE_LIVE_PARTNER_COMMISSIONS = original;
  }
});
test("PayOS virtual accounts remain strings on creation and restoration for every plan", async () => {
  const virtualAccount = "00CARD1234567890";
  const virtualQr = field("00", "01") + field("38", field("00", "A000000727")
    + field("01", field("00", "970422") + field("01", virtualAccount)) + field("02", "QRIBFTTA"));
  for (const plan of ["basic", "premium", "luxury"]) {
    const created = harness({ plan, qrCode: virtualQr, accountNumber: virtualAccount });
    assert.equal((await created.createPreparedCheckout(prep, user)).accountNumber, virtualAccount);
    assert.equal((await created.createPreparedCheckout(prep, user)).accountNumber, virtualAccount);
    assert.equal(created.creates, 1);
    const restored = harness({ plan, qrCode: virtualQr, existingLink: true });
    assert.equal((await restored.createPreparedCheckout(prep, user)).accountNumber, virtualAccount);
    assert.equal(restored.creates, 0);
  }
});

test("missing structured account uses the original payment payload, never the order code", async () => {
  assert.equal((await harness({ qrCode: vietQr }).createPreparedCheckout(prep, user)).accountNumber, account);
  assert.equal((await harness({ accountNumber: 123456 }).createPreparedCheckout(prep, user)).accountNumber, null);
  assert.equal((await harness({ accountNumber: "invalid account!" }).createPreparedCheckout(prep, user)).accountNumber, null);
});

test("persists exact provider transfer details and restores only those belonging to the current order", async () => {
  for (const plan of ["basic", "premium", "luxury"]) {
    const options = { plan, accountNumber: `00${plan}123`, accountName: `Provider holder ${plan}`,
      bin: "970422", description: `Exact ${plan} transfer description` };
    const h = harness(options);
    const result = await h.createPreparedCheckout(prep, user);
    assert.equal(result.bankName, "Bank for 970422");
    assert.equal(result.bin, options.bin);
    assert.equal(result.accountName, options.accountName);
    assert.equal(result.accountNumber, options.accountNumber);
    assert.equal(result.description, options.description);
    assert.equal(result.amount, getPaymentPlan(plan).amount);
    assert.deepEqual(await h.createPreparedCheckout(prep, user), result);
    assert.equal(h.creates, 1);
    const wrong = harness({ existingLink: true, transferDetails: {
      orderCode: 99, paymentLinkId: "legacy-link", amount: 129000,
      bin: "970422", accountName: "Other holder", accountNumber: "00OTHER", description: "Other order",
    } });
    await assert.rejects(wrong.createPreparedCheckout(prep, user), { code: "conflict" });
  }
});

test("bank directory outages do not invalidate a prepared checkout or its transfer details", async () => {
  const h = harness({ bankUnavailable: true, accountNumber: "00CARD123", accountName: "Provider holder", bin: "970422", description: "Exact description" });
  const result = await h.createPreparedCheckout(prep, user);
  assert.equal(result.bankName, null);
  assert.equal(result.description, "Exact description");
  assert.equal(h.creates, 1);
});

test("only recognizes a valid VietQR recipient account, including leading zeroes", () => {
  assert.equal(vietQrAccountNumber(vietQr), account);
  assert.equal(vietQrAccountNumber(vietQr.replace("QRIBFTTA", "QRIBFTTC")), null);
  assert.equal(vietQrAccountNumber(vietQr.replace("A000000727", "A000000728")), null);
  assert.equal(vietQrAccountNumber(vietQr.slice(0, -1)), null);
  assert.equal(vietQrAccountNumber("12345678901234"), null);
});
test("checkout rejects Basic branding removal but preserves legacy protected preparations", async () => {
  const snapshot = {
    id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", owner_id: user, template_id: "example",
    title: "Wedding", content: { draft: {} }, theme_configuration: { removeBranding: true },
  };
  const current = harness({ snapshot: { ...snapshot, branding_entitlement_version: 1 } });
  await assert.rejects(current.createPreparedCheckout(prep, user), { code: "plan_upgrade_required" });
  assert.equal(current.rpcCalls, 0);
  const legacy = harness({ snapshot });
  await legacy.createPreparedCheckout(prep, user);
  assert.equal(snapshot.theme_configuration.removeBranding, true);
});
const previous = { node: process.env.NODE_ENV, url: process.env.APP_BASE_URL };
process.env.NODE_ENV = "development";
process.env.APP_BASE_URL = "http://localhost:3000";
test.after(() => {
  if (previous.node === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous.node;
  if (previous.url === undefined) delete process.env.APP_BASE_URL; else process.env.APP_BASE_URL = previous.url;
});

test("creates one link and resumes it by verifying provider order", async () => {
  const h = harness();
  const first = await h.createPreparedCheckout(prep, user);
  assert.equal(first.amount, 129000);
  assert.equal(first.currency, "VND");
  assert.equal(first.qrCode, "qr");
  assert.equal(first.checkoutUrl, "https://pay.payos.vn/link");
  assert.deepEqual(await h.createPreparedCheckout(prep, user), first);
  assert.equal(h.creates, 1);
  assert.equal(h.gets, 1);
});

test("creates a checkout for a pending independent publication operation", async () => {
  const h = harness({
    preparation: null,
    operation: { id: operationId, owner_id: user, plan_key: "premium", status: "reserved" },
    plan: "premium",
  });

  const result = await h.createPreparedCheckout(operationId, user);
  assert.equal(result.amount, 249000);
  assert.equal(result.qrCode, "qr");
  assert.equal(h.creates, 1);
  assert.equal(h.rpcCalls, 2, "one order claim and one persisted checkout link");
});

test("typed publication checkout avoids probing the legacy preparation table and keeps idempotency", async () => {
  const h = harness({ preparation: null, operation: { id: operationId, owner_id: user, plan_key: "premium", status: "reserved" }, plan: "premium" });
  const first = await h.createPreparedCheckout(operationId, user, "publication");
  const second = await h.createPreparedCheckout(operationId, user, "publication");
  assert.equal(first.orderId, second.orderId);
  assert.equal(h.creates, 1);
  assert.deepEqual(h.queriedTables, ["pending_publication_operations", "pending_publication_operations"]);
});

test("creates publication-upgrade checkout at the persisted incremental amount", async () => {
  const upgrade = {
    id: orderId, plan_key: "premium", amount: 120000, upgrade_from_plan: "basic",
    upgrade_expected_amount: 120000, publication_id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    wedding_slug: "our-wedding",
  };
  const h = harness({
    preparation: null, operation: null, checkoutOrder: upgrade, plan: "premium",
    expectedProviderAmount: 120000,
  });
  const result = await h.createPreparedCheckout(orderId, user);
  assert.equal(result.amount, 120000);
  assert.equal(h.creates, 1);
  assert.equal(h.rpcCalls, 1, "only the checkout link is persisted; the upgrade order was authorized during prepare");
});

test("legacy pending preparations with existing provider links remain resumable", async () => {
  for (const [plan, amount] of [["basic", 99000], ["premium", 199000]]) {
    const h = harness({ plan, existingLink: true, orderAmount: amount });
    const result = await h.createPreparedCheckout(prep, user);
    assert.equal(result.amount, amount);
    assert.equal(result.qrCode, "legacy-qr");
    assert.equal(result.checkoutUrl, "https://pay.payos.vn/legacy-link");
    assert.equal(h.creates, 0);
    assert.equal(h.gets, 1);
    const mismatch = harness({ plan, existingLink: true, orderAmount: amount, providerAmount: getPaymentPlan(plan).amount });
    await assert.rejects(mismatch.createPreparedCheckout(prep, user), { code: "conflict" });
  }
});

test("a newly created order with an incorrect server price fails before contacting PayOS", async () => {
  const h = harness({ orderAmount: 99000 });
  await assert.rejects(h.createPreparedCheckout(prep, user), { code: "conflict" });
  assert.equal(h.creates, 0);
});

test("concurrent checkout calls make only one provider creation", async () => {
  const h = harness();
  const results = await Promise.allSettled([h.createPreparedCheckout(prep, user), h.createPreparedCheckout(prep, user)]);
  assert.equal(h.creates, 1);
  assert.equal(results.filter((result) => result.status === "fulfilled").length >= 1, true);
});

test("ambiguous create and persistence failures never trigger another create", async () => {
  for (const options of [{ timeout: true }, { storeError: true }]) {
    const h = harness(options);
    await assert.rejects(h.createPreparedCheckout(prep, user), { code: "unavailable" });
    await assert.rejects(h.createPreparedCheckout(prep, user), { code: "unavailable" });
    assert.equal(h.creates, 1);
    assert.equal(h.gets, 2);
  }
  const unavailable = harness({ timeout: true, lookupError: true });
  await assert.rejects(unavailable.createPreparedCheckout(prep, user), { code: "unavailable" });
  await assert.rejects(unavailable.createPreparedCheckout(prep, user), { code: "unavailable" });
  assert.equal(unavailable.creates, 1);
});

test("reconciliation does not present paid or unavailable links", async () => {
  const h = harness({ providerStatus: "PAID" });
  await h.createPreparedCheckout(prep, user);
  await assert.rejects(h.createPreparedCheckout(prep, user), { code: "conflict" });
  assert.equal(h.creates, 1);
  const denied = harness({ rpcError: "P0002" });
  await assert.rejects(denied.createPreparedCheckout(prep, user), { code: "not_found" });
  assert.equal(denied.creates, 0);
});

test("production creates server-priced links for all plans using the configured HTTPS return and cancellation origin", async () => {
  process.env.NODE_ENV = "production";
  process.env.APP_BASE_URL = "https://cardora.vn";
  try {
    for (const [plan, amount] of [["basic", 129000], ["premium", 249000], ["luxury", 349000]]) {
      const h = harness({ plan });
      assert.equal((await h.createPreparedCheckout(prep, user)).amount, amount);
      assert.equal(h.creates, 1);
      assert.equal(h.liveMarkers, 1);
    }
  } finally { process.env.NODE_ENV = "development"; process.env.APP_BASE_URL = "http://localhost:3000"; }
});

test("missing credentials or unsafe production base URLs fail before an order is claimed", async () => {
  process.env.NODE_ENV = "production";
  try {
    for (const base of ["", "http://localhost:3000", "https://user:password@example.com", "not a url"]) {
      process.env.APP_BASE_URL = base;
      const h = harness();
      await assert.rejects(h.createPreparedCheckout(prep, user), { code: "unavailable" });
      assert.equal(h.rpcCalls, 0);
      assert.equal(h.creates, 0);
    }
    process.env.APP_BASE_URL = "https://cardora-brown.vercel.app";
    const h = harness({ configError: true });
    await assert.rejects(h.createPreparedCheckout(prep, user), { code: "unavailable" });
    assert.equal(h.rpcCalls, 0);
    assert.equal(h.creates, 0);
  } finally { process.env.NODE_ENV = "development"; process.env.APP_BASE_URL = "http://localhost:3000"; }
});

test("stale unpaid preparations are revalidated before order creation or payOS", async () => {
  const h = harness({ entitlement: {
    status: "upgrade_required",
    details: { selectedPlan: "basic", minimumPlan: "premium", requiredAmount: 249000, imageCount: 0, upgradeReasons: [{ kind: "module", id: "rsvp", minimumPlan: "premium" }] },
  } });
  await assert.rejects(h.createPreparedCheckout(prep, user), (error) => {
    assert.equal(error.code, "plan_upgrade_required");
    assert.equal(error.details.selectedPlan, "basic");
    assert.equal(error.details.minimumPlan, "premium");
    return true;
  });
  assert.equal(h.rpcCalls, 0);
  assert.equal(h.creates, 0);
  assert.equal(h.gets, 0);
});

test("invalid or unknown protected preparation snapshots are rejected before checkout", async () => {
  const invalid = harness({ entitlement: { status: "invalid", imageCount: 0, issues: [{ code: "unknown_template", templateId: "unknown" }] } });
  await assert.rejects(invalid.createPreparedCheckout(prep, user), { code: "conflict" });
  assert.equal(invalid.rpcCalls, 0);
  assert.equal(invalid.creates, 0);
});
