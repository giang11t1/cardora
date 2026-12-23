import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { createHash } from "node:crypto";

const orderId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
class PaymentStatusError extends Error { constructor(code) { super(code); this.code = code; } }
function route({ authorization = { user: { id: "owner" } }, limit = true, limitError = null,
  access = async () => null,
  reconcile = async () => ({ orderId, status: "pending" }) } = {}) {
  const code = ts.transpileModule(readFileSync(new URL("../src/app/api/payments/status/route.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (name === "zod") return { z };
    if (name === "node:crypto") return { createHash };
    if (name === "@/lib/payment-authorization") return { authorizePayment: async () => authorization, authorizePaymentOrderAccess: access };
    if (name === "@/lib/supabase/admin") return { adminSupabase: () => ({ rpc: async (method, args) => {
      assert.equal(method, "consume_invitation_rsvp_rate_limit");
      assert.equal(args.p_client_key, createHash("sha256").update("payment-status:owner").digest("hex"));
      return { data: limit, error: limitError };
    } }) };
    if (name === "@/lib/payment-status") return { PaymentStatusError, reconcilePaymentStatus: reconcile };
    throw new Error(`Unexpected dependency ${name}`);
  }, module, module.exports);
  return module.exports.POST;
}
function request(body, type = "application/json") {
  return new Request("http://localhost:3000/api/payments/status", { method: "POST",
    headers: { origin: "http://localhost:3000", "content-type": type },
    body: typeof body === "string" ? body : JSON.stringify(body) });
}
test("validates request and passes authenticated identity to status service", async () => {
  let calls = 0;
  const post = route({ reconcile: async (id, user) => { calls++; assert.equal(id, orderId); assert.equal(user, "owner"); return { orderId, status: "pending" }; } });
  const result = await post(request({ orderId }));
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.deepEqual(await result.json(), { orderId, status: "pending" });
  assert.equal((await post(request({ orderId, status: "paid" }))).status, 400);
  assert.equal((await post(request("{"))).status, 400);
  assert.equal((await post(request("x".repeat(1025)))).status, 413);
  assert.equal((await post(request({}, "text/plain"))).status, 415);
  assert.equal(calls, 1);
});
test("authorization, durable throttling and failures are no-store and sanitized", async () => {
  for (const status of [401, 403, 404]) {
    const result = await route({ authorization: { error: Response.json({}, { status }) } })(request({ orderId }));
    assert.equal(result.status, status);
    assert.equal(result.headers.get("cache-control"), "no-store");
  }
  const throttled = await route({ limit: false, reconcile: async () => { throw new Error("should not run"); } })(request({ orderId }));
  assert.equal(throttled.status, 429);
  assert.equal(throttled.headers.get("retry-after"), "60");
  assert.equal(throttled.headers.get("cache-control"), "no-store");
  assert.equal((await route({ limitError: {} })(request({ orderId }))).status, 503);
  for (const [code, status] of Object.entries({ not_found: 404, reconciliation: 409, unavailable: 503 })) {
    const result = await route({ reconcile: async () => { throw new PaymentStatusError(code); } })(request({ orderId }));
    assert.equal(result.status, status);
    assert.equal(result.headers.get("cache-control"), "no-store");
  }
  const unexpected = await route({ reconcile: async () => { throw new Error("secret internal details"); } })(request({ orderId }));
  assert.equal(unexpected.status, 503);
  assert.doesNotMatch(JSON.stringify(await unexpected.json()), /secret internal details/);
});

test("the API returns the confirmed publication path without altering the fulfillment result", async () => {
  const post = route({ reconcile: async () => ({ orderId, status: "paid", fulfillmentStatus: "completed",
    weddingSlug: "our-wedding", publicPath: "/w/our-wedding" }) });
  const response = await post(request({ orderId }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { orderId, status: "paid", fulfillmentStatus: "completed",
    weddingSlug: "our-wedding", publicPath: "/w/our-wedding" });
});
test("suspended business access is checked before provider reconciliation", async () => {
  const post = route({ access: async () => Response.json({ error: "Restricted" }, { status: 404 }),
    reconcile: async () => { throw new Error("Provider must not be called"); } });
  const response = await post(request({ orderId }));
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("cache-control"), "no-store");
});
