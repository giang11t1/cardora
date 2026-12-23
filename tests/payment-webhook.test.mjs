import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createHash } from "node:crypto";
import { PayOS } from "@payos/node";
import { z } from "zod";

const orderId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const data = { orderCode: 90001, amount: 99000, description: "Cardora", accountNumber: "123", reference: "ref-1",
  transactionDateTime: "2026-12-11 12:00:00", currency: "VND", paymentLinkId: "payos-link", code: "00", desc: "OK" };
const sample = { orderCode: 123, amount: 3000, description: "VQRIO123", accountNumber: "12345678",
  reference: "TF230204212323", transactionDateTime: "2023-02-04 18:25:00", currency: "VND",
  paymentLinkId: "124c33293c43417ab7879e14c8d9eb18", code: "00", desc: "Thành công",
  counterAccountBankId: "", counterAccountBankName: "", counterAccountName: "", counterAccountNumber: "",
  virtualAccountName: "", virtualAccountNumber: "" };
const baseOrder = { id: orderId, user_id: userId, plan_key: "basic", amount: 99000, provider_order_code: 90001,
  provider_payment_link_id: "payos-link", status: "pending", fulfillment_status: "pending", fulfilled_at: null,
  wedding_slug: "our-wedding", expires_at: "2099-01-01T00:00:00Z" };
const paid = { id: "payos-link", orderCode: 90001, amount: 99000, amountPaid: 99000, amountRemaining: 0,
  status: "PAID", transactions: [{ reference: "ref-1", amount: 99000 }] };
const sdk = new PayOS({ clientId: "test-client", apiKey: "test-api", checksumKey: "test-checksum", logLevel: "off" });

function load(path, imports, logger = console) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const loadedModule = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports,console){${code}\n})`)((name) => {
    if (Object.hasOwn(imports, name)) return imports[name];
    throw new Error(`Unexpected dependency ${name}`);
  }, loadedModule, loadedModule.exports, logger);
  return loadedModule.exports;
}

function harness(options = {}) {
  let order = { ...baseOrder, ...options.order }, gets = 0, verifies = 0, lookups = 0, verifiedWebhook;
  const events = new Map(), writes = [], fulfillments = [];
  let running = false, publications = 0;
  const provider = {
    webhooks: { verify: async (webhook) => { verifies++; verifiedWebhook = webhook; return sdk.webhooks.verify(webhook); } },
    paymentRequests: { get: async () => { gets++; if (options.providerError) throw new Error("private provider details"); return options.provider ?? paid; } },
  };
  const repo = {
    findPaymentOrderByProviderCode: async (code) => {
      lookups++;
      if (options.dbError) throw new Error("private database details");
      return code === order.provider_order_code && !options.notFound ? { ...order } : null;
    },
    findPaymentOrder: async (id, user) => id === order.id && user === order.user_id ? { ...order } : null,
    recordVerifiedPayment: async (evidence) => {
      writes.push(evidence);
      if (options.raceCancelled) order.status = "cancelled";
      if (options.writeError || order.status === "cancelled" || order.status === "expired") throw new Error("db error");
      events.set(evidence.eventKey, "payment.verified");
      order.status = "paid";
      return { ...order };
    },
    recordPaymentEvent: async (_id, key, type) => {
      if (options.eventError) throw new Error("db error");
      const existing = events.get(key);
      if (existing && existing !== type) throw new Error("event collision");
      events.set(key, type);
    },
    hasUnresolvedPaymentEvents: async () => [...events.values()].some((type) => ["payment.reconciliation", "payment.late"].includes(type)),
  };
  const status = load("../src/lib/payment-status.ts", {
    "server-only": {}, zod: { z }, "@/lib/payos": { payosClient: () => provider },
    "@/lib/partner-financial-cache": { invalidatePartnerFinances: () => {} },
    "@/lib/payment-repository": repo, "@/lib/payment-cancellation": { recordVerifiedCancellation: async () => { throw new Error("unexpected cancellation"); } },
    "@/lib/payment-fulfillment": { fulfillPayment: async (id) => {
      fulfillments.push(id);
      if (running) return { status: "processing" };
      running = true;
      if (options.fulfillmentFailure) { order.fulfillment_status = "failed"; running = false; throw new Error("publishing failed"); }
      if (options.fulfillmentDelay) await new Promise((resolve) => setTimeout(resolve, options.fulfillmentDelay));
      else await Promise.resolve();
      order.fulfillment_status = "completed";
      order.fulfilled_at = "2026-12-11T00:00:00Z";
      publications++;
      running = false;
      return { status: "completed", slug: "our-wedding" };
    } },
  });
  const route = load("../src/app/api/payments/webhook/route.ts", {
    "node:crypto": { createHash }, zod: { z },
    "@/lib/payos": { payosClient: () => { if (options.configError) throw new Error("credentials"); return provider; } },
    "@/lib/payment-repository": repo, "@/lib/payment-status": status,
  }, options.logger);
  return { post: route.POST, status, events, writes, fulfillments, get publications() { return publications; }, get gets() { return gets; }, get verifies() { return verifies; }, get lookups() { return lookups; }, get verifiedWebhook() { return verifiedWebhook; } };
}
async function signed(payload = data) {
  return { code: "00", desc: "success", success: true, data: payload,
    signature: await sdk.crypto.createSignatureFromObj(payload, "test-checksum") };
}
function request(payload, contentType = "application/json") {
  return new Request("http://localhost:3000/api/payments/webhook", { method: "POST", headers: { "content-type": contentType },
    body: typeof payload === "string" ? payload : JSON.stringify(payload) });
}
const oldEnv = process.env.NODE_ENV;
process.env.NODE_ENV = "development";
test.after(() => { if (oldEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = oldEnv; });

test("valid signed payment verifies provider status and acknowledges durable processing idempotently", async () => {
  const h = harness();
  const payload = await signed();
  for (let i = 0; i < 2; i++) {
    const result = await h.post(request(payload));
    assert.equal(result.status, 200);
    assert.equal(result.headers.get("cache-control"), "no-store");
    assert.deepEqual(await result.json(), { received: true });
  }
  assert.equal(h.gets, 2);
  assert.equal(h.writes.length, 2);
  assert.equal(h.writes[0].eventKey, h.writes[1].eventKey);
  assert.equal(h.fulfillments.length, 1);
  assert.equal(h.publications, 1);
  assert.deepEqual([...h.events.values()].sort(), ["payment.verified", "payment.webhook"]);
});

test("concurrent duplicate success webhooks fulfill only one publication", async () => {
  const h = harness({ fulfillmentDelay: 20 });
  const payload = await signed();
  const results = await Promise.all([h.post(request(payload)), h.post(request(payload))]);
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 503]);
  assert.match(JSON.stringify(await Promise.all(results.map((result) => result.clone().json()))), /Fulfillment is pending/);
  assert.equal(h.publications, 1);
  assert.equal(h.fulfillments.length, 2);
  assert.equal(h.writes.every((write) => write.eventKey === h.writes[0].eventKey), true);
});

test("invalid signatures and malformed payloads never query or write orders", async () => {
  const h = harness();
  const payload = await signed();
  for (const body of [{ ...payload, signature: "0".repeat(64) }, { ...payload, data: { ...data, amount: 1 } }, { ...payload, data: {} }, "{"]) {
    assert.equal((await h.post(request(body))).status, 400);
  }
  assert.equal((await h.post(request(payload, "text/plain"))).status, 415);
  assert.equal((await h.post(request("x".repeat(32769)))).status, 413);
  assert.equal(h.lookups, 0);
  assert.equal(h.writes.length, 0);
  assert.equal(h.fulfillments.length, 0);
});

test("publishing failure retains verified payment and asks payOS to retry", async () => {
  const h = harness({ fulfillmentFailure: true });
  const result = await h.post(request(await signed()));
  assert.equal(result.status, 503);
  assert.ok([...h.events.values()].includes("payment.verified"));
  assert.ok([...h.events.values()].includes("payment.webhook"));
  assert.equal(h.fulfillments.length, 1);
  assert.doesNotMatch(JSON.stringify(await result.json()), /publishing failed/);
});

test("signed registration sample acknowledges without looking up or modifying an order", async () => {
  const h = harness();
  assert.equal((await h.post(request(await signed(sample)))).status, 200);
  assert.equal(h.verifies, 1);
  assert.equal(h.lookups + h.gets + h.writes.length + h.events.size, 0);
  assert.equal((await h.post(request({ ...(await signed(sample)), signature: "0".repeat(64) }))).status, 400);
});

test("production confirmation without success verifies the original signed payload and has no side effects", async () => {
  const logs = [];
  const h = harness({ logger: { warn: (entry) => logs.push(entry), info: (entry) => logs.push(entry) } });
  const payload = await signed({ ...sample, extraSignedField: "preserved" });
  delete payload.success;
  payload.extraWrapperField = "preserved";
  process.env.NODE_ENV = "production";
  try {
    assert.equal((await h.post(request(payload))).status, 200);
    assert.deepEqual(h.verifiedWebhook, payload);
    assert.equal(h.verifies, 1);
    assert.equal(h.lookups + h.gets + h.writes.length + h.events.size + h.fulfillments.length + h.publications, 0);
    assert.deepEqual(logs[0], { stage: "confirmation_sample", code: "SIGNED_SAMPLE_RECOGNIZED",
      success: { present: false, type: "missing" } });
    assert.equal((await h.post(request({ ...payload, signature: "0".repeat(64) }))).status, 400);
    assert.equal((await h.post(request({ ...payload, data: { ...payload.data, amount: 3001 } }))).status, 400);
    assert.equal(h.lookups + h.gets + h.writes.length + h.events.size + h.fulfillments.length + h.publications, 0);
  } finally { process.env.NODE_ENV = "development"; }
});

test("success is optional but rejects non-boolean types with safe diagnostics", async () => {
  const logs = [];
  const h = harness({ logger: { warn: (entry) => logs.push(entry), info: (entry) => logs.push(entry) } });
  const payload = await signed(sample);
  for (const [value, type] of [[null, "null"], ["private-success-value", "string"], [0, "number"], [{}, "object"], [[], "array"]]) {
    assert.equal((await h.post(request({ ...payload, success: value }))).status, 400);
    const log = logs.at(-1);
    assert.equal(log.stage, "schema_validation");
    assert.deepEqual(log.success, { present: true, type });
    assert.deepEqual(log.issues, [{ path: "success", code: "invalid_type" }]);
  }
  assert.equal(h.verifies + h.lookups + h.gets + h.writes.length + h.events.size + h.fulfillments.length, 0);
  assert.doesNotMatch(JSON.stringify(logs), /private-success-value/);
  assert.equal((await h.post(request({ ...payload, success: false }))).status, 200);
  assert.deepEqual(logs.at(-1).success, { present: true, type: "boolean" });
});

test("signed real payment without success retains reconciliation and idempotency", async () => {
  const h = harness();
  const payload = await signed();
  delete payload.success;
  for (let i = 0; i < 2; i++) assert.equal((await h.post(request(payload))).status, 200);
  assert.deepEqual(h.verifiedWebhook, payload);
  assert.equal(h.gets, 2);
  assert.equal(h.writes.length, 2);
  assert.equal(h.writes[0].eventKey, h.writes[1].eventKey);
  assert.equal(h.publications, 1);
  assert.deepEqual([...h.events.values()].sort(), ["payment.verified", "payment.webhook"]);
});

test("confirmation accepts optional fields omitted, null or empty and verifies all original signed fields", async () => {
  const optional = ["counterAccountBankId", "counterAccountBankName", "counterAccountName",
    "counterAccountNumber", "virtualAccountName", "virtualAccountNumber"];
  const omitted = { ...sample };
  for (const field of optional) delete omitted[field];
  for (const value of [sample, omitted, { ...sample, ...Object.fromEntries(optional.map((field) => [field, null])) }]) {
    const h = harness();
    const payload = { ...(await signed({ ...value, extraSignedField: "preserved" })), extraWrapperField: "preserved" };
    assert.equal((await h.post(request(payload))).status, 200);
    assert.deepEqual(h.verifiedWebhook, payload);
    assert.equal(h.lookups + h.gets + h.writes.length + h.events.size + h.fulfillments.length, 0);
    const tampered = { ...payload, data: { ...payload.data, extraSignedField: "changed" } };
    assert.equal((await h.post(request(tampered))).status, 400);
  }
});

test("webhook diagnostics report safe bounded stages without sensitive payload or error data", async () => {
  const logs = [];
  const h = harness({ logger: { warn: (entry) => logs.push(entry), info: (entry) => logs.push(entry) } });
  const secret = "sensitive-account-signature-payload";
  assert.equal((await h.post(request(`{"${secret}":`))).status, 400);
  assert.equal((await h.post(request({ ...await signed(), data: { ...data, accountNumber: null, [secret]: secret } }))).status, 400);
  const invalid = { ...await signed({ ...sample, accountNumber: secret }), signature: "0".repeat(64) };
  assert.equal((await h.post(request(invalid))).status, 400);
  assert.equal((await h.post(request(await signed(sample)))).status, 200);
  assert.deepEqual(logs.map(({ stage, code }) => [stage, code]), [
    ["json_parsing", "INVALID_JSON"],
    ["schema_validation", "INVALID_WEBHOOK_SCHEMA"],
    ["signature_verification", "WEBHOOK_VERIFICATION_FAILED"],
    ["confirmation_sample", "SIGNED_SAMPLE_RECOGNIZED"],
  ]);
  assert.deepEqual(logs[1].issues, [{ path: "data.accountNumber", code: "invalid_type" }]);
  assert.doesNotMatch(JSON.stringify(logs), new RegExp(`${secret}|${invalid.signature}|${sample.accountNumber}`));
  assert.equal(h.lookups + h.gets + h.writes.length + h.events.size + h.fulfillments.length, 0);
});

test("unknown orders and transient provider or database failures are never acknowledged", async () => {
  for (const options of [{ notFound: true }, { providerError: true }, { dbError: true }, { writeError: true }, { eventError: true }, { configError: true }]) {
    const h = harness(options);
    const result = await h.post(request(await signed()));
    assert.equal(result.status, options.notFound ? 404 : 503);
    assert.doesNotMatch(JSON.stringify(await result.json()), /private|credentials/);
  }
});

test("signed transaction mismatches are durably flagged without marking paid", async () => {
  for (const options of [
    { payload: { ...data, paymentLinkId: "wrong" } },
    { payload: { ...data, currency: "USD" } },
    { provider: { ...paid, amount: 100000 } },
    { payload: { ...data, amount: 98000 } },
  ]) {
    const h = harness(options);
    const result = await h.post(request(await signed(options.payload)));
    assert.equal(result.status, 200);
    assert.equal(h.writes.length, 0);
    assert.deepEqual([...h.events.values()], ["payment.reconciliation"]);
  }
});

test("partial payments are durably recorded without fulfillment; missing provider transaction is retried", async () => {
  const partialData = { ...data, amount: 1000 };
  const partial = { ...paid, status: "UNDERPAID", amountPaid: 1000, amountRemaining: 98000, transactions: [{ reference: "ref-1", amount: 1000 }] };
  const h = harness({ provider: partial });
  assert.equal((await h.post(request(await signed(partialData)))).status, 200);
  assert.equal(h.writes.length, 0);
  assert.deepEqual([...h.events.values()], ["payment.webhook"]);
  const lag = harness({ provider: { ...partial, transactions: [], amountPaid: 0, amountRemaining: 99000, status: "PENDING" } });
  assert.equal((await lag.post(request(await signed(partialData)))).status, 503);
  assert.equal(lag.events.size, 0);
});

test("late payments and cancellation races are recorded for reconciliation", async () => {
  for (const options of [{ order: { status: "cancelled" } }, { order: { status: "expired" } }, { raceCancelled: true }]) {
    const h = harness(options);
    assert.equal((await h.post(request(await signed()))).status, 200);
    assert.ok([...h.events.values()].includes("payment.late"));
    assert.ok([...h.events.values()].includes("payment.reconciliation"));
    assert.ok(![...h.events.values()].includes("payment.verified"));
  }
});

test("archived terminal orders still process signed late payment notifications", async () => {
  const h = harness({ order: { status: "cancelled", deleted_at: "2026-12-11T00:00:00Z" } });
  assert.equal((await h.post(request(await signed()))).status, 200);
  assert.ok([...h.events.values()].includes("payment.late"));
  assert.ok([...h.events.values()].includes("payment.reconciliation"));
  assert.equal(h.writes.length, 0);
});

test("webhook and polling share the atomic verified payment event", async () => {
  const h = harness();
  const payload = await signed();
  const [webhook, polling] = await Promise.all([h.post(request(payload)), h.status.reconcilePaymentStatus(orderId, userId)]);
  assert.equal(webhook.status, 200);
  assert.equal(polling.status, "paid");
  assert.equal(h.writes.length, 2);
  assert.equal(h.writes[0].eventKey, h.writes[1].eventKey);
  assert.equal(h.publications, 1);
  assert.equal(polling.fulfillmentStatus, "completed");
  assert.equal(polling.publicPath, "/w/our-wedding");
});

test("production verifies signed webhooks and rejects unsigned confirmation samples", async () => {
  const h = harness();
  const payload = await signed();
  process.env.NODE_ENV = "production";
  try {
    assert.equal((await h.post(request({ ...payload, signature: "0".repeat(64) }))).status, 400);
    assert.equal(h.lookups, 0);
    assert.equal((await h.post(request(payload))).status, 200);
    assert.equal(h.publications, 1);
    const signedSample = await signed(sample);
    assert.equal((await h.post(request({ ...signedSample, signature: "0".repeat(64) }))).status, 400);
    assert.equal((await h.post(request(signedSample))).status, 200);
    assert.equal(h.lookups, 1);
  }
  finally { process.env.NODE_ENV = "development"; }
});
