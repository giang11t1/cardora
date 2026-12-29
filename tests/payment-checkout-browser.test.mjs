import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import * as checkoutPerformance from "../src/lib/checkout-performance.ts";

const prep = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
function harness({ records = [], responses = [], user = { id: "owner" }, queryError = null,
  orderRecords = [], activeRecords = records, completedRecords = [],
  refreshedOrder = { id, status: "cancelled" }, refreshedPreparation = { id: prep, status: "released" }, refreshError = null } = {}) {
  const stages = [], calls = [];
  let uploaded = 0;
  const client = {
    auth: { getUser: async () => ({ data: { user }, error: null }) },
    from: (table) => ({ select: (columns) => columns === "payment_order_id, plan_key" ? ({ eq: () => ({ eq: () => ({ eq: async () => ({ data: activeRecords, error: queryError }) }) }) })
      : columns === "id, plan_key" ? ({ eq: () => ({ eq: () => ({ eq: () => ({ eq: () => ({ order: () => ({
        limit: async () => ({ data: completedRecords, error: queryError }),
      }) }) }) }) }) }) : ({ eq: () => ({
      in: async () => ({ data: orderRecords, error: queryError }),
      eq: () => ({
        order: async () => ({ data: records, error: queryError }),
        maybeSingle: async () => ({ data: table === "payment_orders" ? refreshedOrder : refreshedPreparation, error: refreshError }),
      }),
    }) }) }),
  };
  const source = readFileSync(new URL("../src/lib/payment-checkout-browser.ts", import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  const context = vm.createContext({ Response, Date, URL, fetch: async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    const result = responses.shift();
    if (result instanceof Error) throw result;
    return Response.json(result.body, { status: result.status ?? 200 });
  } });
  vm.runInContext(`(function(require,module,exports){${code}\n})`, context)((name) => {
    if (name === "zod") return { z };
    if (name === "@/lib/checkout-performance") return checkoutPerformance;
    if (name === "@/lib/supabase/browser") return { browserSupabase: () => client };
    throw new Error(name);
  }, module, module.exports);
  return { find: () => module.exports.findActiveCheckout(id), run: (extra = {}) => module.exports.beginCheckout({
    invitationId: id, plan: "basic", slug: "our-wedding", expectedUpdatedAt: "2026-01-01T00:00:00Z",
    onStage: (stage) => stages.push(stage),
    uploadAssets: async () => { uploaded++; return { image: "owner/invitation/file.jpg" }; }, ...extra,
  }), cancel: () => module.exports.cancelCheckout(id), calls, stages, get uploaded() { return uploaded; } };
}
const checkout = { orderId: id, orderCode: 12345678901234, amount: 99000, currency: "VND", checkoutUrl: "https://pay.payos.vn/a",
  qrCode: "actual-payos-code", expiresAt: "2099-01-01T00:00:00Z", status: "pending" };

test("reopening restores active or released completed paid orders before creating checkout", async () => {
  const active = harness({ activeRecords: [{ payment_order_id: id, plan_key: "premium" }] });
  assert.equal((await active.find()).orderId, id);
  assert.equal((await active.find()).plan, "premium");
  const completed = harness({ completedRecords: [{ id, plan_key: "luxury" }] });
  assert.equal((await completed.find()).orderId, id);
  assert.equal((await completed.find()).plan, "luxury");
  assert.equal(await harness().find(), null);
  await assert.rejects(harness({ queryError: {} }).find());
});

test("uploads, prepares, then creates the payOS order", async () => {
  const h = harness({ responses: [{ body: { preparationId: prep } }, { body: checkout }] });
  const result = await h.run();
  assert.equal(result.qrCode, checkout.qrCode);
  assert.equal(result.plan, "basic");
  assert.deepEqual(h.stages, ["checking", "uploading", "preparing", "creating"]);
  assert.equal(h.calls[0].url, "/api/payments/prepare");
  assert.equal(h.calls[0].body.expectedUpdatedAt, "2026-01-01T00:00:00Z");
  assert.equal(h.calls[1].body.preparationId, prep);
  assert.equal(h.uploaded, 1);
});

test("preserves numeric and virtual account strings for new and resumed checkouts", async () => {
  for (const accountNumber of ["001234567890", "00CARD1234567890"]) {
    const fresh = harness({ responses: [{ body: { preparationId: prep } }, { body: { ...checkout, accountNumber } }] });
    assert.equal((await fresh.run()).accountNumber, accountNumber);
    const resumed = harness({
      records: [{ id: prep, plan_key: "premium", payment_order_id: id, status: "active" }],
      responses: [{ body: { ...checkout, accountNumber } }],
    });

    assert.equal((await resumed.run({ resumeOnly: true })).accountNumber, accountNumber);
    assert.equal(resumed.calls.length, 1);
    assert.equal(resumed.uploaded, 0);
  }
});

test("preserves receiving bank, holder and exact description in new and restored checkout state", async () => {
  const details = { accountNumber: "00CARD123", bin: "970422", bankName: "Provider bank",
    accountName: "Provider holder", description: "Exact provider description" };
  for (const resume of [false, true]) {
    const h = harness({
      records: resume ? [{ id: prep, plan_key: "premium", payment_order_id: id, status: "active" }] : [],
      responses: [...(resume ? [] : [{ body: { preparationId: prep } }]), { body: { ...checkout, ...details } }],
    });
    const result = await h.run({ resumeOnly: resume });
    for (const [key, value] of Object.entries(details)) assert.equal(result[key], value);
  }
});

test("surfaces the required plan from structured entitlement rejection", async () => {
  const h = harness({ responses: [{
    status: 422,
    body: { code: "PLAN_UPGRADE_REQUIRED", minimumPlan: "premium" },
  }] });
  await assert.rejects(h.run(), /PREMIUM/);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].url, "/api/payments/prepare");
});

test("only terminal verified cancellations with refreshed released reservations succeed", async () => {
  for (const status of ["cancelled", "expired"]) {
    const h = harness({ responses: [{ body: { orderId: id, status } }], refreshedOrder: { id, status } });
    await h.cancel();
    assert.deepEqual(h.calls[0], { url: "/api/payments/cancel", body: { orderId: id } });
  }
  for (const options of [
    { responses: [{ body: {}, status: 409 }] },
    { responses: [{ body: {}, status: 503 }] },
    { responses: [new Error("timeout")] },
    { responses: [{ body: { orderId: id, status: "pending" } }] },
    { responses: [{ body: { orderId: id, status: "cancelled" } }], refreshedPreparation: { id: prep, status: "active" } },
    { responses: [{ body: { orderId: id, status: "cancelled" } }], refreshError: { message: "unavailable" } },
    { responses: [{ body: { orderId: id, status: "cancelled" } }], user: null },
  ]) await assert.rejects(harness(options).cancel());
});

test("historical released preparations only permit a new checkout after terminal order verification", async () => {
  const records = [{ id: prep, plan_key: "basic", payment_order_id: id, status: "released" }];
  for (const status of ["pending", "paid"]) {
    const h = harness({ records, orderRecords: [{ id, status }] });
    await assert.rejects(h.run(), (error) => error.orderId === id);
    assert.equal(h.uploaded, 0);
    assert.equal(h.calls.length, 0);
  }
  const missing = harness({ records });
  await assert.rejects(missing.run(), /Không thể kiểm tra/);
  const terminal = harness({ records, orderRecords: [{ id, status: "cancelled" }], responses: [{ body: { preparationId: prep } }, { body: checkout }] });
  await terminal.run({ plan: "premium" });
  assert.equal(terminal.calls[0].body.plan, "premium");
});
test("linked preparations are shown explicitly rather than silently reused for another plan", async () => {
  const h = harness({ records: [{ id: prep, plan_key: "premium", payment_order_id: id, status: "active", expires_at: "2020-01-01" }],
    responses: [{ body: { ...checkout, amount: 199000 } }] });
  await assert.rejects(h.run(), (error) => error.name === "Error" && error.orderId === id && error.plan === "premium");
  assert.equal(h.calls.length, 0);
  const result = await h.run({ resumeOnly: true });
  assert.equal(result.plan, "premium");
  assert.equal(h.uploaded, 0);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].url, "/api/payments/create");
});
test("uncertain, conflicting, stale and unauthenticated requests do not create new payments", async () => {
  for (const options of [
    { records: [{ id: prep, plan_key: "basic", payment_order_id: null, status: "active", expires_at: "2099-01-01" }] },
    { records: [], user: null }, { queryError: { message: "unavailable" } },
  ]) {
    const h = harness(options);
    await assert.rejects(h.run());
    assert.equal(h.calls.length, 0);
    assert.equal(h.uploaded, 0);
  }
  const ambiguous = harness({ records: [{ id: prep, plan_key: "basic", payment_order_id: id, status: "active" }], responses: [new Error("timeout")] });
  await assert.rejects(ambiguous.run({ resumeOnly: true }), /đối soát/);
  assert.equal(ambiguous.calls.length, 1);
  assert.equal(ambiguous.uploaded, 0);
  const conflict = harness({ responses: [{ body: {}, status: 409 }] });
  await assert.rejects(conflict.run(), /đường dẫn/i);
  assert.equal(conflict.calls.length, 1);
  const expired = harness({ records: [{ id: prep, plan_key: "basic", payment_order_id: id, status: "active" }], responses: [{ body: {}, status: 409 }] });
  await assert.rejects(expired.run({ resumeOnly: true }), /đối soát/);
  assert.equal(expired.uploaded, 0);
  const uploadFailure = harness();
  await assert.rejects(uploadFailure.run({ uploadAssets: async () => { throw new Error("upload failed"); } }), /upload failed/);
  assert.equal(uploadFailure.calls.length, 0);
});
