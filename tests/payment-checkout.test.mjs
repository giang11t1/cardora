import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { randomInt } from "node:crypto";
import { getPaymentPlan } from "../src/lib/payment-plans.ts";

const user = "11111111-1111-4111-8111-111111111111";
const prep = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const orderId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const operationId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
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
  let created = options.existingLink ?? false, qr = options.existingLink ? "legacy-qr" : null, creates = 0, gets = 0, rpcCalls = 0;
  if (options.existingLink) {
    order.provider_payment_link_id = "legacy-link";
    order.checkout_url = "https://pay.payos.vn/legacy-link";
  }
  const provider = { paymentRequests: {
    create: async (request) => {
      creates++;
      assert.equal(request.amount, expectedAmount);
      assert.equal(request.orderCode, order.provider_order_code);
      assert.equal(request.returnUrl, new URL("/", process.env.APP_BASE_URL).toString());
      assert.equal(request.cancelUrl, request.returnUrl);
      if (options.timeout) throw new Error("timeout");
      return { paymentLinkId: "link", checkoutUrl: "https://pay.payos.vn/link", qrCode: "qr", amount: expectedAmount,
        orderCode: order.provider_order_code, currency: "VND", status: "PENDING", expiredAt: request.expiredAt };
    },
    get: async () => {
      gets++;
      if (options.lookupError) throw new Error("lookup failed");
      return { id: options.existingLink ? "legacy-link" : "link", orderCode: order.provider_order_code, amount: options.providerAmount ?? order.amount, status: options.providerStatus ?? "PENDING" };
    },
  } };
  const admin = { rpc: async (name, args) => {
    rpcCalls++;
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
    return { error: null };
  } };
  const session = {
    auth: { getUser: async () => ({ data: { user: { id: user } }, error: null }) },
    from: (table) => ({ select: () => {
      const query = {
        eq: () => query,
        maybeSingle: async () => ({ data: table === "payment_preparations" ? rawPreparation : rawOperation, error: null }),
      };
      return query;
    } }),
  };
  admin.from = () => ({ select: () => {
    const query = { eq: () => query, maybeSingle: async () => ({ data: { provider_qr_code: qr }, error: null }) };
    return query;
  } });
  const service = load("../src/lib/payment-checkout.ts", {
    "server-only": {}, "node:crypto": { randomInt }, zod: { z },
    "@/lib/payos": { payosClient: () => { if (options.configError) throw new Error("Missing credentials"); return provider; } },
    "@/lib/supabase/admin": { adminSupabase: () => admin },
    "@/lib/payment-repository": { findPaymentOrder: async () => order },
    "@/lib/payment-plans": { getPaymentPlan },
    "@/lib/supabase/server": { serverSupabase: async () => session },
    "@/lib/cloud-invitation": { cloudRowSchema: { safeParse: (value) => ({ success: true, data: value }) } },
    "@/lib/publishing-validation": { publishingValidationError: () => "" },
    "@/lib/invitation-requirements": {
      validateInvitationPlan: (saved) => options.entitlement ?? (saved.theme_configuration.removeBranding
        ? { status: "upgrade_required", details: { selectedPlan: "basic", minimumPlan: "premium" } }
        : { status: "valid", minimumPlan: "basic", imageCount: 0 }),
    },
  });
  return { ...service, get creates() { return creates; }, get gets() { return gets; }, get rpcCalls() { return rpcCalls; } };
}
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
  process.env.APP_BASE_URL = "https://cardora-brown.vercel.app";
  try {
    for (const [plan, amount] of [["basic", 129000], ["premium", 249000], ["luxury", 349000]]) {
      const h = harness({ plan });
      assert.equal((await h.createPreparedCheckout(prep, user)).amount, amount);
      assert.equal(h.creates, 1);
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
