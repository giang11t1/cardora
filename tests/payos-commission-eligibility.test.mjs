import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { PayOS } from "@payos/node";

test("only configured factory-owned PayOS clients qualify; explicit flags cannot authorize mock clients", () => {
  const environment = { NODE_ENV: "development", PAYOS_CLIENT_ID: "fixture", PAYOS_API_KEY: "fixture", PAYOS_CHECKSUM_KEY: "fixture" };
  const code = ts.transpileModule(readFileSync("src/lib/payos.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = { exports: {} };
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`, { process: { env: environment } })(
    (name) => { if (name === "server-only") return {}; if (name === "@payos/node") return { PayOS }; throw new Error(name); },
    loaded, loaded.exports);
  const { payosClient, partnerCommissionCheckoutEnabled: enabled } = loaded.exports;
  const genuine = payosClient();
  const mock = { paymentRequests: { create: async () => ({ status: "PAID" }) } };
  const unmanaged = new PayOS({ clientId: "fixture", apiKey: "fixture", checksumKey: "fixture", logLevel: "off" });
  assert.equal(enabled(genuine), false);
  for (const invalid of ["false", "1", "TRUE", ""]) {
    environment.ENABLE_LIVE_PARTNER_COMMISSIONS = invalid;
    assert.equal(enabled(genuine), false);
  }
  environment.ENABLE_LIVE_PARTNER_COMMISSIONS = "true";
  assert.equal(enabled(genuine), true);
  assert.equal(enabled(mock), false);
  assert.equal(enabled(unmanaged), false);
  environment.NODE_ENV = "production";
  environment.ENABLE_LIVE_PARTNER_COMMISSIONS = "false";
  assert.equal(enabled(genuine), true);
  assert.equal(enabled(mock), false);
  delete environment.PAYOS_API_KEY;
  assert.throws(payosClient, /credentials/);
});
