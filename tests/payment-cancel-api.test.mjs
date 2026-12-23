import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";

class PaymentCancellationError extends Error {
  constructor(code) { super(code); this.code = code; }
}
const orderId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
function route({ authorization = { user: { id: "owner" } }, access = async () => null, cancel = async () => ({ orderId, status: "cancelled" }) } = {}) {
  const code = ts.transpileModule(readFileSync(new URL("../src/app/api/payments/cancel/route.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (name === "zod") return { z };
    if (name === "@/lib/payment-authorization") return { authorizePayment: async () => authorization, authorizePaymentOrderAccess: access };
    if (name === "@/lib/payment-cancellation") return { cancelPreparedPayment: cancel, PaymentCancellationError };
    throw new Error(`Unexpected dependency ${name}`);
  }, module, module.exports);
  return module.exports.POST;
}
function request(body, type = "application/json") {
  return new Request("http://localhost:3000/api/payments/cancel", { method: "POST",
    headers: { origin: "http://localhost:3000", "content-type": type },
    body: typeof body === "string" ? body : JSON.stringify(body) });
}
test("validates request and passes only the authenticated identity to cancellation", async () => {
  let calls = 0;
  const post = route({ cancel: async (id, user) => { calls++; assert.equal(id, orderId); assert.equal(user, "owner"); return { orderId, status: "cancelled" }; } });
  const result = await post(request({ orderId }));
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.deepEqual(await result.json(), { orderId, status: "cancelled" });
  assert.equal((await post(request({ orderId, userId: "other" }))).status, 400);
  assert.equal((await post(request("{"))).status, 400);
  assert.equal((await post(request("x".repeat(1025)))).status, 413);
  assert.equal((await post(request({}, "text/plain"))).status, 415);
  assert.equal(calls, 1);
});
test("returns sanitized errors and preserves authentication failures", async () => {
  for (const status of [401, 403, 404]) {
    const result = await route({ authorization: { error: Response.json({}, { status }) } })(request({ orderId }));
    assert.equal(result.status, status);
    assert.equal(result.headers.get("cache-control"), "no-store");
  }
  for (const [code, status] of Object.entries({ not_found: 404, conflict: 409, unavailable: 503 })) {
    const result = await route({ cancel: async () => { throw new PaymentCancellationError(code); } })(request({ orderId }));
    assert.equal(result.status, status);
    assert.equal(result.headers.get("cache-control"), "no-store");
  }
  const unexpected = await route({ cancel: async () => { throw new Error("secret internal details"); } })(request({ orderId }));
  assert.equal(unexpected.status, 503);
  assert.doesNotMatch(JSON.stringify(await unexpected.json()), /secret internal details/);
});
test("suspended business orders cannot be cancelled through the user endpoint", async () => {
  const post = route({ access: async () => Response.json({ error: "Restricted" }, { status: 404 }),
    cancel: async () => { throw new Error("Cancellation must not run"); } });
  const response = await post(request({ orderId }));
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("cache-control"), "no-store");
});
