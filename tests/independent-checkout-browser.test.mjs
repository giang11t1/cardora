import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import * as checkoutPerformance from "../src/lib/checkout-performance.ts";

const userId = "11111111-1111-4111-8111-111111111111";
const invitationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const operationId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const orderId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const expiresAt = "2099-01-01T00:00:00Z";
const checkout = { orderId, orderCode: 12345678901234, amount: 129000, currency: "VND",
  checkoutUrl: "https://example.test/checkout", qrCode: "mock", accountNumber: "00CARD1234567890", expiresAt, status: "pending" };

function harness({ operations = [], prepareStatus = 201, createStatus = 200, released = true } = {}) {
  const calls = [];
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: userId } }, error: null }) },
    from(table) {
      const filters = [];
      const query = {
        select() { return this; },
        eq(column, value) { filters.push([column, value]); return this; },
        maybeSingle: async () => {
          calls.push({ table, filters });
          return { data: table === "payment_orders" ? { id: orderId, status: "cancelled" }
            : { id: operationId, status: released ? "released" : "reserved" }, error: null };
        },
        then(resolve) { calls.push({ table, filters }); resolve({ data: operations, error: null }); },
      };
      return query;
    },
  };
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (url === "/api/payments/prepare") return Response.json(prepareStatus === 201
      ? { operationId, operationType: "publication", planKey: body.plan, weddingSlug: body.slug }
      : { error: "conflict" }, { status: prepareStatus });
    if (url === "/api/payments/create") return Response.json(createStatus === 200 ? checkout : {}, { status: createStatus });
    if (url === "/api/payments/cancel") return Response.json({ orderId, status: "cancelled" });
    throw new Error("Unexpected request");
  };
  const code = ts.transpileModule(readFileSync(new URL("../src/lib/payment-checkout-browser.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const testModule = { exports: {} };
  const context = vm.createContext({ module: testModule, exports: testModule.exports, fetch, Response, URL, Date });
  vm.runInContext(`(function(require,module,exports){${code}\n})`, context)((name) => {
    if (name === "zod") return { z };
    if (name === "@/lib/checkout-performance") return checkoutPerformance;
    if (name === "@/lib/supabase/browser") return { browserSupabase: () => client };
    throw new Error(`Unexpected dependency ${name}`);
  }, testModule, testModule.exports);
  return { ...testModule.exports, calls };
}

function options(overrides = {}) {
  return { invitationId, plan: "basic", slug: "first-wedding", expectedUpdatedAt: "2026-12-20T00:00:00Z",
    bilingual: false, onStage() {}, uploadAssets: async () => ({}), ...overrides };
}

test("independent checkout prepares only after upload and creates by operation ID", async () => {
  const h = harness();
  const stages = [];
  const result = await h.beginPublicationCheckout(options({ onStage: (stage) => stages.push(stage),
    uploadAssets: async () => { stages.push("verified"); return { asset: "path" }; } }));
  assert.equal(result.orderId, orderId);
  assert.equal(result.accountNumber, checkout.accountNumber);
  assert.deepEqual(stages, ["checking", "uploading", "verified", "preparing", "creating"]);
  const prepare = h.calls.find((call) => call.url === "/api/payments/prepare");
  assert.equal(prepare.body.operationType, "publication");
  assert.equal(prepare.body.invitationId, invitationId);
  assert.deepEqual(prepare.body.assetMap, { asset: "path" });
  assert.deepEqual(h.calls.find((call) => call.url === "/api/payments/create").body, { operationId });
});

test("an existing reserved operation resumes without uploading or preparing another", async () => {
  const h = harness({ operations: [{ id: operationId, plan_key: "basic", slug: "first-wedding", payment_order_id: orderId, status: "reserved", expires_at: expiresAt }] });
  await assert.rejects(h.beginPublicationCheckout(options()), (error) => error.orderId === orderId);
  const result = await h.beginPublicationCheckout(options({ resumeOnly: true, uploadAssets: () => { throw new Error("must not upload"); } }));
  assert.equal(result.orderId, orderId);
  assert.equal(result.accountNumber, checkout.accountNumber);
  assert.equal(h.calls.filter((call) => call.url === "/api/payments/prepare").length, 0);
  assert.equal(h.calls.filter((call) => call.url === "/api/payments/create").length, 1);
});

test("conflicting slugs do not create an order and cancellation checks the operation release", async () => {
  const conflict = harness({ prepareStatus: 409 });
  await assert.rejects(conflict.beginPublicationCheckout(options()), (error) => error instanceof conflict.PublicationSlugConflictError);
  assert.equal(conflict.calls.some((call) => call.url === "/api/payments/create"), false);
  const cancelled = harness();
  await cancelled.cancelCheckout(orderId, true);
  assert.ok(cancelled.calls.some((call) => call.table === "pending_publication_operations" && call.filters.some(([name, value]) => name === "owner_id" && value === userId)));
  const unresolved = harness({ released: false });
  await assert.rejects(unresolved.cancelCheckout(orderId, true));
});
