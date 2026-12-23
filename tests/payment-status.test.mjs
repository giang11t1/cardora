import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";

const orderId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const baseOrder = { id: orderId, user_id: userId, plan_key: "basic", amount: 99000, provider_order_code: 90001,
  provider_payment_link_id: "payos-link", status: "pending", fulfillment_status: "pending", fulfilled_at: null,
  wedding_slug: "our-wedding", expires_at: "2099-01-01T00:00:00Z" };
const pending = { id: "payos-link", orderCode: 90001, amount: 99000, amountPaid: 0, amountRemaining: 99000, status: "PENDING", transactions: [] };
const paid = { ...pending, status: "PAID", amountPaid: 99000, amountRemaining: 0, transactions: [{ reference: "bank-ref", amount: 99000 }] };
const partial = { ...pending, status: "UNDERPAID", amountPaid: 1000, amountRemaining: 98000, transactions: [{ reference: "partial-ref", amount: 1000 }] };

function harness(options = {}) {
  let order = { ...baseOrder, ...options.order };
  const writes = [], events = [], cancellations = [], fulfillments = [];
  let gets = 0;
  let financialRefreshes = 0;
  const imports = {
    "server-only": {}, zod: { z },
    "@/lib/partner-financial-cache": { invalidatePartnerFinances: () => { financialRefreshes++; } },
    "@/lib/payos": { payosClient: () => ({ paymentRequests: { get: async () => { gets++; if (options.providerError) throw new Error("sensitive provider error"); return options.provider ?? pending; } } }) },
    "@/lib/payment-repository": {
      findPaymentOrder: async (id, owner) => id === orderId && owner === userId && !options.notFound ? { ...order } : null,
      recordVerifiedPayment: async (input) => {
        writes.push(input);
        if (options.raceCancelled) { order.status = "cancelled"; throw new Error("terminal"); }
        if (options.writeError) throw new Error("db failure");
        order.status = "paid";
        return { ...order };
      },
      recordPaymentEvent: async (...args) => { if (options.eventError) throw new Error("db failure"); events.push(args); },
      hasUnresolvedPaymentEvents: async () => { if (options.reconciliationReadError) throw new Error("db failure"); return !!options.reconciliation; },
    },
    "@/lib/payment-fulfillment": { fulfillPayment: async (id) => {
      fulfillments.push(id);
      if (options.fulfillmentFailure) { order.fulfillment_status = "failed"; throw new Error("publication failure"); }
      if (options.fulfillmentCompleted) { order.fulfillment_status = "completed"; order.fulfilled_at = "2026-12-11T00:00:00Z"; }
      return { status: order.fulfillment_status === "completed" ? "completed" : "processing" };
    } },
    "@/lib/payment-cancellation": { recordVerifiedCancellation: async (_order, _user, evidence) => {
      cancellations.push(evidence);
      if (options.cancellationError) throw new Error("conflict");
      order.status = evidence.status === "CANCELLED" ? "cancelled" : "expired";
    } },
  };
  const source = readFileSync(new URL("../src/lib/payment-status.ts", import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const loadedModule = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (Object.hasOwn(imports, name)) return imports[name];
    throw new Error(`Unexpected dependency ${name}`);
  }, loadedModule, loadedModule.exports);
  return { run: (id = orderId, user = userId) => loadedModule.exports.reconcilePaymentStatus(id, user), writes, events, cancellations, fulfillments,
    get gets() { return gets; }, get financialRefreshes() { return financialRefreshes; } };
}

test("verified completed fulfillment refreshes financial views, but pending payment does not", async () => {
  const completed = harness({ provider: paid, fulfillmentCompleted: true });
  assert.equal((await completed.run()).fulfillmentStatus, "completed");
  assert.equal(completed.financialRefreshes, 1);
  const unfulfilled = harness({ provider: paid });
  await unfulfilled.run();
  assert.equal(unfulfilled.financialRefreshes, 0);
  const incomplete = harness();
  await incomplete.run();
  assert.equal(incomplete.financialRefreshes, 0);
});
const oldEnv = process.env.NODE_ENV;
process.env.NODE_ENV = "development";
test.after(() => { if (oldEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = oldEnv; });

test("production reconciles only the owner's orders", async () => {
  const h = harness();
  await assert.rejects(h.run(orderId, "another-user"), { code: "not_found" });
  process.env.NODE_ENV = "production";
  try {
    await assert.rejects(h.run(orderId, "another-user"), { code: "not_found" });
    assert.equal(h.gets, 0);
    assert.equal((await h.run()).status, "pending");
  } finally { process.env.NODE_ENV = "development"; }
  assert.equal(h.gets, 1);
});

test("full payment records stable verified evidence idempotently", async () => {
  const h = harness({ provider: paid });
  assert.deepEqual(await h.run(), { orderId, orderCode: 90001, plan: "basic", amount: 99000, status: "paid",
    fulfillmentStatus: "pending", expiresAt: baseOrder.expires_at });
  assert.equal((await h.run()).status, "paid");
  assert.equal(h.writes.length, 2);
  assert.equal(h.writes[0].eventKey, h.writes[1].eventKey);
  assert.equal(h.writes[0].amount, 99000);
  assert.equal(h.writes[0].paymentLinkId, "payos-link");
  assert.equal(h.cancellations.length, 0);
  assert.deepEqual(h.fulfillments, [orderId, orderId]);
});

test("pending and partial payments remain unresolved without database mutation", async () => {
  for (const [provider, status] of [[pending, "pending"], [partial, "partially_paid"], [{ ...partial, status: "PENDING" }, "partially_paid"]]) {
    const h = harness({ provider });
    assert.equal((await h.run()).status, status);
    assert.equal(h.writes.length, 0);
    assert.equal(h.cancellations.length, 0);
    assert.equal(h.fulfillments.length, 0);
  }
});

test("paid fulfillment succeeds, retries, or fails without losing the payment", async () => {
  const complete = harness({ provider: paid, fulfillmentCompleted: true });
  assert.deepEqual(await complete.run(), { orderId, orderCode: 90001, plan: "basic", amount: 99000,
    status: "paid", fulfillmentStatus: "completed", expiresAt: baseOrder.expires_at,
    weddingSlug: "our-wedding", publicPath: "/w/our-wedding" });
  await complete.run();
  assert.equal(complete.fulfillments.length, 1);
  const failed = harness({ provider: paid, fulfillmentFailure: true, order: { status: "paid", fulfillment_status: "failed" } });
  const result = await failed.run();
  assert.equal(result.status, "paid");
  assert.equal(result.fulfillmentStatus, "failed");
  assert.equal(Object.hasOwn(result, "publicPath"), false);
  assert.deepEqual(failed.fulfillments, [orderId]);
});

test("unresolved reconciliation prevents fulfillment even after verified payment", async () => {
  const h = harness({ provider: paid, reconciliation: true });
  await assert.rejects(h.run(), { code: "reconciliation" });
  assert.equal(h.fulfillments.length, 0);
  assert.equal(h.writes.length, 1);
  const unavailable = harness({ provider: paid, reconciliationReadError: true });
  await assert.rejects(unavailable.run(), { code: "unavailable" });
  assert.equal(unavailable.fulfillments.length, 0);
});

test("confirmed zero-payment cancellation or expiration uses existing verified operation", async () => {
  for (const status of ["CANCELLED", "EXPIRED"]) {
    const h = harness({ provider: { ...pending, status } });
    assert.equal((await h.run()).status, status.toLowerCase());
    assert.equal(h.cancellations.length, 1);
    assert.equal(h.writes.length, 0);
  }
});

test("mismatches and contradictory provider data never mutate payment or reservation", async () => {
  for (const provider of [
    { ...paid, id: "wrong" }, { ...paid, orderCode: 123 }, { ...paid, amount: 1 },
    { ...paid, amountPaid: 100 }, { ...paid, amountRemaining: 1 },
    { ...paid, transactions: [] },
    { ...paid, transactions: [{ reference: "same", amount: 1000 }, { reference: "same", amount: 98000 }] },
    { ...partial, status: "CANCELLED" }, { ...pending, status: "UNDERPAID" },
    { ...paid, status: "PENDING" },
  ]) {
    const h = harness({ provider });
    await assert.rejects(h.run(), { code: "reconciliation" });
    assert.equal(h.writes.length + h.cancellations.length, 0);
  }
});

test("late payments and cancellation races are flagged, never revived", async () => {
  for (const options of [{ order: { status: "cancelled" } }, { order: { status: "expired" } }, { raceCancelled: true }]) {
    const h = harness({ ...options, provider: paid });
    await assert.rejects(h.run(), { code: "reconciliation" });
    assert.deepEqual(h.events, [[orderId, "payos:order:90001:late-payment", "payment.late"]]);
    assert.equal(h.cancellations.length, 0);
    if (!options.raceCancelled) assert.equal(h.writes.length, 0);
  }
  const latePartial = harness({ order: { status: "cancelled" }, provider: partial });
  await assert.rejects(latePartial.run(), { code: "reconciliation" });
  assert.equal(latePartial.events.length, 1);
  const lateOverpayment = harness({ order: { status: "expired" }, provider: { ...paid, amountPaid: 100000, transactions: [{ reference: "ref", amount: 100000 }] } });
  await assert.rejects(lateOverpayment.run(), { code: "reconciliation" });
  assert.equal(lateOverpayment.events.length, 1);
});

test("provider, database and ambiguous states fail safely", async () => {
  for (const options of [
    { providerError: true }, { provider: { ...pending, status: "PROCESSING" } }, { provider: { ...pending, status: "FAILED" } },
    { provider: { ...pending, status: "UNKNOWN" } }, { provider: { ...paid, transactions: [{ reference: "", amount: 99000 }] } },
    { provider: paid, writeError: true },
    { provider: { ...pending, status: "CANCELLED" }, cancellationError: true }, { order: { provider_payment_link_id: null } },
  ]) {
    const h = harness(options);
    await assert.rejects(h.run(), { code: "unavailable" });
  }
});

test("concurrent status checks reuse the same verified event identity", async () => {
  const h = harness({ provider: paid });
  const results = await Promise.all([h.run(), h.run()]);
  assert.deepEqual(results.map((result) => result.status), ["paid", "paid"]);
  assert.equal(h.writes.length, 2);
  assert.equal(h.writes[0].eventKey, h.writes[1].eventKey);
});
