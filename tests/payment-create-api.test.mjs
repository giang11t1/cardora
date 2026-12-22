import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";

class PaymentCheckoutError extends Error {
  constructor(code, details) { super(code); this.code = code; this.details = details; }
}
const preparationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
function route({ authorization = { user: { id: "owner" } }, checkout = async () => ({ orderId: "order", qrCode: "qr" }) } = {}) {
  const code = ts.transpileModule(readFileSync(new URL("../src/app/api/payments/create/route.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const testModule = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (name === "zod") return { z };
    if (name === "@/lib/payment-authorization") return { authorizePayment: async () => authorization };
    if (name === "@/lib/payment-checkout") return { createPreparedCheckout: checkout, PaymentCheckoutError };
    throw new Error(`Unknown import ${name}`);
  }, testModule, testModule.exports);
  return testModule.exports.POST;
}
function request(body, contentType = "application/json") {
  return new Request("http://localhost:3000/api/payments/create", {
    method: "POST", headers: { origin: "http://localhost:3000", "content-type": contentType },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
test("production and development payment authorization enforce origin and session; test authorization remains development-only", async () => {
  const code = ts.transpileModule(readFileSync(new URL("../src/lib/payment-authorization.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const authorizationModule = { exports: {} };
  let user = { id: "owner" };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (name === "server-only") return {};
    if (name === "@/lib/supabase/server") return { serverSupabase: async () => ({ auth: { getUser: async () => ({ data: { user }, error: null }) } }) };
    throw new Error(`Unknown import ${name}`);
  }, authorizationModule, authorizationModule.exports);
  const previous = process.env.NODE_ENV;
  try {
    for (const environment of ["production", "development"]) {
      process.env.NODE_ENV = environment;
      user = { id: "owner" };
      assert.equal((await authorizationModule.exports.authorizePayment(request({}))).user.id, "owner");
      const cross = new Request("http://localhost:3000/api/payments/create", { method: "POST", headers: { origin: "https://evil.test" } });
      assert.equal((await authorizationModule.exports.authorizePayment(cross)).error.status, 403);
      user = null;
      assert.equal((await authorizationModule.exports.authorizePayment(request({}))).error.status, 401);
    }
    const testCode = ts.transpileModule(readFileSync(new URL("../src/lib/payment-test-server.ts", import.meta.url), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const testServerModule = { exports: {} };
    let calls = 0;
    vm.runInThisContext(`(function(require,module,exports){${testCode}\n})`)((name) => {
      if (name === "server-only") return {};
      if (name === "@/lib/payment-authorization") return { authorizePayment: async () => { calls++; return { user: { id: "owner" } }; } };
      throw new Error(`Unknown import ${name}`);
    }, testServerModule, testServerModule.exports);
    process.env.NODE_ENV = "production";
    assert.equal((await testServerModule.exports.authorizePaymentTest(request({}))).error.status, 404);
    assert.equal(calls, 0);
    process.env.NODE_ENV = "development";
    assert.equal((await testServerModule.exports.authorizePaymentTest(request({}))).user.id, "owner");
    assert.equal(calls, 1);
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous;
  }
});
test("accepts only a preparation ID and delegates using authenticated identity", async () => {
  let calls = 0;
  const post = route({ checkout: async (id, user) => { calls++; assert.equal(id, preparationId); assert.equal(user, "owner"); return { orderId: "order", qrCode: "qr" }; } });
  const result = await post(request({ preparationId }));
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.deepEqual(await result.json(), { orderId: "order", qrCode: "qr" });
  assert.equal((await post(request({ preparationId, amount: 1 }))).status, 400);
  assert.equal((await post(request("{"))).status, 400);
  assert.equal((await post(request("x".repeat(1025)))).status, 413);
  assert.equal((await post(request({}, "text/plain"))).status, 415);
  assert.equal(calls, 1);
});
test("accepts pending-publication operation IDs and publication-upgrade order IDs", async () => {
  const received = [];
  const post = route({ checkout: async (id, user) => {
    received.push([id, user]);
    return { orderId: id, qrCode: "qr" };
  } });
  const operationId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const upgradeOrderId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  assert.equal((await post(request({ operationId }))).status, 200);
  assert.equal((await post(request({ orderId: upgradeOrderId }))).status, 200);
  assert.deepEqual(received, [[operationId, "owner"], [upgradeOrderId, "owner"]]);
});

test("returns the PayOS account string unchanged for each checkout entry point", async () => {
  for (const key of ["preparationId", "operationId", "orderId"]) {
    const details = { accountNumber: "00CARD1234567890", bin: "970422", bankName: "Provider bank", accountName: "Provider holder", description: "Exact provider description", amount: 129000 };
    const post = route({ checkout: async () => ({ orderId: "order", qrCode: "qr", ...details }) });
    const response = await post(request({ [key]: preparationId }));
    assert.deepEqual(await response.json(), { orderId: "order", qrCode: "qr", ...details });
  }
});
test("rejects unauthorized requests and sanitizes service failures", async () => {
  assert.equal((await route({ authorization: { error: Response.json({}, { status: 401 }) } })(request({ preparationId }))).status, 401);
  for (const [code, status] of Object.entries({ not_found: 404, conflict: 409, unavailable: 503 })) {
    const result = await route({ checkout: async () => { throw new PaymentCheckoutError(code); } })(request({ preparationId }));
    assert.equal(result.status, status);
    assert.equal(result.headers.get("cache-control"), "no-store");
  }
});

test("returns structured plan-upgrade details before checkout", async () => {
  const details = {
    selectedPlan: "basic",
    minimumPlan: "premium",
    requiredAmount: 199000,
    imageCount: 0,
    upgradeReasons: [{ kind: "module", id: "rsvp", minimumPlan: "premium" }],
  };
  const result = await route({ checkout: async () => { throw new PaymentCheckoutError("plan_upgrade_required", details); } })(request({ preparationId }));
  assert.equal(result.status, 422);
  assert.deepEqual(await result.json(), {
    code: "PLAN_UPGRADE_REQUIRED",
    error: "The selected plan does not include all active invitation requirements.",
    ...details,
  });
});
