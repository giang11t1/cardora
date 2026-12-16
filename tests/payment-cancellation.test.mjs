import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";

const orderId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
function load(path, imports) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (Object.hasOwn(imports, name)) return imports[name];
    throw new Error(`Unexpected dependency: ${name}`);
  }, module, module.exports);
  return module.exports;
}

function harness(options = {}) {
  const order = { id: orderId, user_id: userId, provider_order_code: 90001, provider_payment_link_id: "payos-link",
    amount: 99000, status: "pending", paid_at: null, fulfilled_at: null, fulfillment_status: "pending", ...options.order };
  let state = options.initial ?? { id: "payos-link", orderCode: 90001, amount: 99000, amountPaid: 0, status: "PENDING", transactions: [] };
  let gets = 0, cancels = 0, writes = 0;
  const calls = [];
  const client = {
    rpc: (_name, params) => ({ single: async () => {
      writes++;
      calls.push(params);
      if (options.rpcError || options.concurrentPaid) return { error: { code: "23514" }, data: null };
      order.status = params.p_provider_status === "CANCELLED" ? "cancelled" : "expired";
      return { data: { id: orderId, status: order.status }, error: null };
    } }),
  };
  const provider = { paymentRequests: {
    get: async () => {
      gets++;
      if (options.getError === gets) throw new Error("private provider error");
      return { ...state };
    },
    cancel: async () => {
      cancels++;
      state = options.after ?? { ...state, status: "CANCELLED" };
      if (options.cancelError) throw new Error("timeout");
      return state;
    },
  } };
  const service = load("../src/lib/payment-cancellation.ts", {
    "server-only": {}, zod: { z },
    "@/lib/payos": { payosClient: () => provider },
    "@/lib/supabase/admin": { adminSupabase: () => client },
    "@/lib/payment-repository": { findPaymentOrder: async (id, owner) => id === orderId && owner === userId && !options.notFound ? { ...order } : null },
  });
  return { ...service, calls, get gets() { return gets; }, get cancels() { return cancels; }, get writes() { return writes; } };
}
const oldNodeEnv = process.env.NODE_ENV;
process.env.NODE_ENV = "development";
test.after(() => { if (oldNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = oldNodeEnv; });

test("cancels a pending link, rechecks payOS and submits verified evidence", async () => {
  const h = harness();
  assert.deepEqual(await h.cancelPreparedPayment(orderId, userId), { orderId, status: "cancelled" });
  assert.equal(h.gets, 2);
  assert.equal(h.cancels, 1);
  assert.deepEqual(h.calls[0], { p_order_id: orderId, p_user_id: userId, p_order_code: 90001, p_link_id: "payos-link",
    p_amount: 99000, p_provider_status: "CANCELLED", p_amount_paid: 0, p_event_key: "payos:order:90001:cancelled" });
  assert.deepEqual(await h.cancelPreparedPayment(orderId, userId), { orderId, status: "cancelled" });
  assert.equal(h.cancels, 1);
  assert.deepEqual(h.calls[1], h.calls[0]);
});

test("final expiration and already cancelled provider links do not issue cancellation", async () => {
  for (const [status, result] of [["EXPIRED", "expired"], ["CANCELLED", "cancelled"]]) {
    const h = harness({ initial: { id: "payos-link", orderCode: 90001, amount: 99000, amountPaid: 0, status, transactions: [] } });
    assert.deepEqual(await h.cancelPreparedPayment(orderId, userId), { orderId, status: result });
    assert.equal(h.cancels, 0);
    assert.equal(h.writes, 1);
  }
});

test("status reconciliation records only verified terminal evidence without cancelling a link", async () => {
  const h = harness();
  const order = { id: orderId, user_id: userId, provider_order_code: 90001, provider_payment_link_id: "payos-link", amount: 99000 };
  const evidence = { id: "payos-link", orderCode: 90001, amount: 99000, amountPaid: 0, status: "CANCELLED", transactions: [] };
  assert.deepEqual(await h.recordVerifiedCancellation(order, userId, evidence), { orderId, status: "cancelled" });
  assert.equal(h.gets, 0);
  assert.equal(h.cancels, 0);
  await assert.rejects(h.recordVerifiedCancellation(order, userId, { ...evidence, status: "PENDING" }), { code: "unavailable" });
  await assert.rejects(h.recordVerifiedCancellation(order, userId, { ...evidence, amountPaid: 1 }), { code: "conflict" });
  await assert.rejects(h.recordVerifiedCancellation(order, "other-owner", evidence), { code: "unavailable" });
  assert.equal(h.writes, 1);
});

test("paid, partial and transaction-bearing orders are never cancelled", async () => {
  for (const initial of [
    { status: "PAID", amountPaid: 99000, transactions: [] },
    { status: "UNDERPAID", amountPaid: 0, transactions: [] },
    { status: "PENDING", amountPaid: 1, transactions: [] },
    { status: "CANCELLED", amountPaid: 0, transactions: [{ amount: 1 }] },
  ]) {
    const h = harness({ initial: { id: "payos-link", orderCode: 90001, amount: 99000, ...initial } });
    await assert.rejects(h.cancelPreparedPayment(orderId, userId), { code: "conflict" });
    assert.equal(h.cancels, 0);
    assert.equal(h.writes, 0);
  }
  const paid = harness({ order: { status: "paid", paid_at: "2026-01-01" } });
  await assert.rejects(paid.cancelPreparedPayment(orderId, userId), { code: "conflict" });
  assert.equal(paid.gets, 0);
});

test("provider ambiguity, invalid identity and database failures cannot report success", async () => {
  for (const options of [
    { getError: 1 }, { getError: 2 },
    { after: { id: "payos-link", orderCode: 90001, amount: 99000, amountPaid: 0, status: "PENDING", transactions: [] }, cancelError: true },
    { after: { id: "wrong", orderCode: 90001, amount: 99000, amountPaid: 0, status: "CANCELLED", transactions: [] } },
    { after: { id: "payos-link", orderCode: 90002, amount: 99000, amountPaid: 0, status: "CANCELLED", transactions: [] } },
    { after: { id: "payos-link", orderCode: 90001, amount: 1, amountPaid: 0, status: "CANCELLED", transactions: [] } },
    { rpcError: true }, { concurrentPaid: true }, { order: { provider_payment_link_id: null } },
  ]) {
    const h = harness(options);
    await assert.rejects(h.cancelPreparedPayment(orderId, userId), { code: "unavailable" });
    if (!options.rpcError && !options.concurrentPaid) assert.equal(h.writes, 0);
  }
});

test("lost cancel response is accepted only after final provider verification", async () => {
  const h = harness({ cancelError: true });
  assert.deepEqual(await h.cancelPreparedPayment(orderId, userId), { orderId, status: "cancelled" });
  assert.equal(h.gets, 2);
});

test("concurrent duplicate requests use the same event identity", async () => {
  const h = harness();
  const results = await Promise.all([h.cancelPreparedPayment(orderId, userId), h.cancelPreparedPayment(orderId, userId)]);
  assert.deepEqual(results, [{ orderId, status: "cancelled" }, { orderId, status: "cancelled" }]);
  assert.equal(h.writes, 2);
  assert.equal(h.calls[0].p_event_key, h.calls[1].p_event_key);
});

test("payment racing cancellation is rejected before recording cancellation", async () => {
  const h = harness({ after: { id: "payos-link", orderCode: 90001, amount: 99000, amountPaid: 99000, status: "PAID", transactions: [] } });
  await assert.rejects(h.cancelPreparedPayment(orderId, userId), { code: "conflict" });
  assert.equal(h.writes, 0);
});

test("production still validates ownership before provider calls", async () => {
  const h = harness();
  await assert.rejects(h.cancelPreparedPayment(orderId, "different-owner"), { code: "not_found" });
  process.env.NODE_ENV = "production";
  try {
    await assert.rejects(h.cancelPreparedPayment(orderId, "different-owner"), { code: "not_found" });
    assert.equal(h.gets, 0);
    assert.equal((await h.cancelPreparedPayment(orderId, userId)).status, "cancelled");
  }
  finally { process.env.NODE_ENV = "development"; }
  assert.equal(h.cancels, 1);
});
