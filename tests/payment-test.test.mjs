import test from "node:test";
import assert from "node:assert/strict";
import { createTestOrderCode, TEST_PAYMENT_AMOUNT, testPaymentToken, verifyTestPaymentToken } from "../src/lib/payment-test-token.ts";
import { configuredSiteOrigin } from "../src/lib/site-metadata.ts";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";

function load(path, imports, env) {
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loadedModule = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports,process){${code}\n})`)((name) => {
    if (name === "@/lib/site-metadata") return { configuredSiteOrigin };
    if (Object.hasOwn(imports, name)) return imports[name];
    throw new Error(`Unexpected dependency ${name}`);
  }, loadedModule, loadedModule.exports, { env });
  return loadedModule.exports;
}

test("test orders use a safe positive integer and the fixed 2,000 VND amount", () => {
  const codes = new Set(Array.from({ length: 1000 }, createTestOrderCode));
  assert.equal(codes.size, 1000);
  for (const code of codes) assert.ok(Number.isSafeInteger(code) && code >= 10_000_000_000_000 && code <= 99_999_999_999_999);
  assert.equal(TEST_PAYMENT_AMOUNT, 2000);
});

test("status proof binds a test order to its owner and secret", () => {
  const token = testPaymentToken("owner", 12345678901234, "test-key");
  assert.equal(verifyTestPaymentToken("owner", 12345678901234, token, "test-key"), true);
  assert.equal(verifyTestPaymentToken("other", 12345678901234, token, "test-key"), false);
  assert.equal(verifyTestPaymentToken("owner", 12345678901235, token, "test-key"), false);
  assert.equal(verifyTestPaymentToken("owner", 12345678901234, token, "other-key"), false);
  assert.equal(verifyTestPaymentToken("owner", 12345678901234, "bad", "test-key"), false);
});

test("production test routes reject before authentication or any payOS operation", async () => {
  let authCalls = 0, providerCalls = 0;
  const testAuth = load("../src/lib/payment-test-server.ts", {
    "server-only": {},
    "@/lib/payment-authorization": { authorizePayment: async () => { authCalls++; return { user: { id: "owner" } }; } },
  }, { NODE_ENV: "production" });
  const imports = {
    zod: { z },
    "@/lib/payment-test-server": testAuth,
    "@/lib/payos": { payosClient: () => { providerCalls++; throw new Error("Unexpected payOS call"); } },
    "@/lib/payment-test-token": { createTestOrderCode, TEST_PAYMENT_AMOUNT, testPaymentToken, verifyTestPaymentToken },
  };
  for (const path of ["../src/app/api/payments/test/route.ts", "../src/app/api/payments/test/status/route.ts"]) {
    const api = load(path, imports, { NODE_ENV: "production" });
    const response = await api.POST(new Request("https://cardora.test/api/payments/test", { method: "POST" }));
    assert.equal(response.status, 404);
  }
  assert.equal(authCalls, 0);
  assert.equal(providerCalls, 0);
  const page = readFileSync(new URL("../src/app/payment-test/page.tsx", import.meta.url), "utf8");
  assert.match(page, /process\.env\.NODE_ENV !== "development"\) notFound\(\)/);
});

test("payOS client refuses missing or blank credentials", () => {
  let created = 0;
  class PayOS { constructor() { created++; } }
  const valid = { PAYOS_CLIENT_ID: "client", PAYOS_API_KEY: "api", PAYOS_CHECKSUM_KEY: "checksum" };
  for (const key of Object.keys(valid)) {
    for (const value of ["", "   "]) {
      const { payosClient } = load("../src/lib/payos.ts", { "server-only": {}, "@payos/node": { PayOS } }, { ...valid, [key]: value });
      assert.throws(() => payosClient(), /not configured/);
    }
  }
  assert.equal(created, 0);
  const { payosClient } = load("../src/lib/payos.ts", { "server-only": {}, "@payos/node": { PayOS } }, valid);
  payosClient();
  assert.equal(created, 1);
});
