import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";

class PaymentPreparationError extends Error {
  constructor(code, message, options, details) { super(message); this.code = code; this.details = details; }
}

function route(preparePayment) {
  const source = readFileSync(new URL("../src/app/api/payments/prepare/route.ts", import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(
    (name) => {
      if (name === "zod") return { z };
      if (name === "@/lib/payment-preparation") return { preparePayment, PaymentPreparationError };
      throw new Error(`Unexpected dependency ${name}`);
    }, module, module.exports,
  );
  return module.exports.POST;
}

const input = { invitationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", plan: "basic", slug: "our-wedding", assetMap: { "local-image:test": "private-path" }, expectedUpdatedAt: "2026-01-01T00:00:00Z" };
function request(body, options = {}) {
  return new Request("https://cardora.test/api/payments/prepare", {
    method: "POST",
    headers: options.headers ?? { origin: "https://cardora.test", "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

test("returns only public preparation fields from the authenticated service", async () => {
  let received;
  const post = route(async (value) => {
    received = value;
    return { id: "prep-id", plan: "basic", amount: 99000, currency: "VND", slug: "our-wedding", expiresAt: "tomorrow", snapshot: "private", assetMap: "private" };
  });
  const result = await post(request(input));
  assert.equal(result.status, 201);
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.deepEqual(received, input);
  assert.deepEqual(await result.json(), { preparationId: "prep-id", planKey: "basic", amount: 99000, currency: "VND", weddingSlug: "our-wedding", expiresAt: "tomorrow" });
});

test("rejects cross-origin, missing origin, invalid content and malformed input", async () => {
  let calls = 0;
  const post = route(async () => { calls++; });
  assert.equal((await post(request(input, { headers: { origin: "https://evil.test", "content-type": "application/json" } }))).status, 403);
  assert.equal((await post(request(input, { headers: { "content-type": "application/json" } }))).status, 403);
  assert.equal((await post(request(input, { headers: { origin: "https://cardora.test", "content-type": "text/plain" } }))).status, 415);
  assert.equal((await post(request("{"))).status, 400);
  assert.equal((await post(request({ ...input, plan: "free" }))).status, 400);
  assert.equal((await post(request({ ...input, amount: 1 }))).status, 400);
  assert.equal((await post(request({ ...input, bilingual: "true" }))).status, 400);
  assert.equal((await post(request("x".repeat(131073)))).status, 413);
  assert.equal(calls, 0);
});

test("passes explicit bilingual requests to the authenticated preparation service", async () => {
  let received;
  const post = route(async (value) => {
    received = value;
    return { id: "prep-id", plan: value.plan, amount: 349000, currency: "VND", slug: value.slug, expiresAt: "tomorrow" };
  });
  assert.equal((await post(request({ ...input, plan: "luxury", bilingual: true }))).status, 201);
  assert.equal(received.bilingual, true);
});

test("maps service errors without exposing private error details", async () => {
  for (const [code, status] of Object.entries({ unauthorized: 401, not_found: 404, invalid: 400, conflict: 409, stale: 409, unavailable: 503 })) {
    const post = route(async () => { throw new PaymentPreparationError(code, "secret snapshot and asset details"); });
    const result = await post(request(input));
    assert.equal(result.status, status);
    assert.equal(JSON.stringify(await result.json()).includes("secret"), false);
    assert.equal(result.headers.get("cache-control"), "no-store");
  }
});

test("returns structured plan-upgrade details without exposing invitation data", async () => {
  const details = {
    selectedPlan: "basic",
    minimumPlan: "premium",
    requiredAmount: 199000,
    imageCount: 0,
    upgradeReasons: [{ kind: "module", id: "rsvp", minimumPlan: "premium" }],
  };
  const post = route(async () => { throw new PaymentPreparationError("plan_upgrade_required", "message", undefined, details); });
  const result = await post(request(input));
  assert.equal(result.status, 422);
  assert.deepEqual(await result.json(), {
    code: "PLAN_UPGRADE_REQUIRED",
    error: "The selected plan does not include all active invitation requirements.",
    ...details,
  });
});

test("unexpected errors return generic responses", async () => {
  const post = route(async () => { throw new Error("private diagnostic"); });
  const result = await post(request(input));
  assert.equal(result.status, 500);
  assert.equal(JSON.stringify(await result.json()).includes("private diagnostic"), false);
});
