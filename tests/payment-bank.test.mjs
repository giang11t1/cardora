import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";

function harness(response) {
  const calls = [], warnings = [];
  const code = ts.transpileModule(readFileSync(new URL("../src/lib/payment-bank.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const testModule = { exports: {} };
  const context = vm.createContext({ AbortSignal, console: { warn: (message) => warnings.push(message) },
    fetch: async (url, options) => {
      calls.push({ url, options });
      if (response instanceof Error) throw response;
      return Response.json(response.body, { status: response.status ?? 200 });
    } });
  vm.runInContext(`(function(require,module,exports){${code}\n})`, context)((name) => {
    if (name === "server-only") return {};
    if (name === "zod") return { z };
    throw new Error(name);
  }, testModule, testModule.exports);
  return { ...testModule.exports, calls, warnings };
}

test("resolves bank names by exact BIN using a cached public directory without sending payment data", async () => {
  const h = harness({ body: { code: "00", data: [{ bin: "970422", name: "Directory bank name" }] } });
  assert.equal(await h.paymentBankName("970422"), "Directory bank name");
  assert.equal(h.calls[0].url, "https://api.vietqr.io/v2/banks");
  assert.equal(h.calls[0].options.next.revalidate, 86400);
  assert.equal(h.warnings.length, 0);
});

test("checkout bank lookup uses the short caller budget and aborts a slow directory", async () => {
  const code = ts.transpileModule(readFileSync(new URL("../src/lib/payment-bank.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const testModule = { exports: {} };
  const warnings = [];
  const context = vm.createContext({ AbortSignal, console: { warn: message => warnings.push(message) },
    fetch: async (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }) });
  vm.runInContext(`(function(require,module,exports){${code}\n})`, context)(name => {
    if (name === "server-only") return {};
    if (name === "zod") return { z };
    throw new Error(name);
  }, testModule, testModule.exports);
  const keepAlive = setTimeout(() => {}, 2000);
  try {
    const started = performance.now();
    assert.equal(await testModule.exports.paymentBankName("970422", 250), null);
    assert.ok(performance.now() - started < 1500);
    assert.equal(warnings.length, 1);
  } finally { clearTimeout(keepAlive); }
});

test("missing banks and malformed or unavailable directories report failure without guessing", async () => {
  for (const response of [
    { body: { code: "00", data: [] } }, { body: {} }, { status: 503, body: {} }, new Error("offline"),
  ]) {
    const h = harness(response);
    assert.equal(await h.paymentBankName("970422"), null);
    assert.equal(h.warnings.length, 1);
  }
});
