import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";

const ids = ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"];
function harness(options = {}) {
  const calls = [];
  const imports = {
    "server-only": {}, zod: { z },
    "@/lib/supabase/admin": { adminSupabase: () => ({ rpc: async (name, args) => {
      calls.push([name, args]);
      return options.listError ? { error: {} } : { data: ids, error: null };
    } }) },
    "@/lib/payment-fulfillment": { fulfillPayment: async (id) => {
      calls.push(["fulfill", id]);
      if (id === ids[0] && options.failed) throw new Error("private error");
      return { status: id === ids[0] ? "processing" : "completed" };
    } },
  };
  const code = ts.transpileModule(readFileSync(new URL("../src/lib/payment-fulfillment-recovery.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (Object.hasOwn(imports, name)) return imports[name];
    throw new Error(`Unexpected dependency ${name}`);
  }, module, module.exports);
  return { recover: module.exports.recoverPaymentFulfillments, calls };
}
const oldEnv = process.env.NODE_ENV;
process.env.NODE_ENV = "development";
test.after(() => { if (oldEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = oldEnv; });

test("recovery awaits every dispatched order and reports failures for later retry", async () => {
  const h = harness({ failed: true });
  assert.deepEqual(await h.recover(2), { dispatched: 2, completed: 1, pending: 1 });
  assert.deepEqual(h.calls, [["dispatch_payment_fulfillment_recovery", { p_limit: 2 }], ["fulfill", ids[0]], ["fulfill", ids[1]]]);
});

test("recovery rejects invalid batches and runs in production", async () => {
  const h = harness();
  for (const limit of [0, 26, 1.5]) await assert.rejects(h.recover(limit));
  process.env.NODE_ENV = "production";
  assert.equal(h.calls.length, 0);
  try { assert.deepEqual(await h.recover(), { dispatched: 2, completed: 1, pending: 1 }); }
  finally { process.env.NODE_ENV = "development"; }
  await assert.rejects(harness({ listError: true }).recover(), /Could not dispatch/);
});
