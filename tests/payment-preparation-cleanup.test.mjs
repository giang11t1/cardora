import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";

const id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
function harness({ claim = { a: `${id}/owner/invitation/image.jpg` }, removeError = null } = {}) {
  const removed = [];
  const admin = {
    rpc: async (name) => name === "list_preparation_assets_for_cleanup"
      ? { data: [id], error: null } : { data: claim, error: null },
    storage: { from: (bucket) => ({
      remove: async (paths) => { removed.push({ bucket, paths }); return { error: removeError }; },
    }) },
  };
  const source = readFileSync(new URL("../src/lib/payment-preparation-cleanup.ts", import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(
    (name) => {
      if (name === "server-only") return {};
      if (name === "zod") return { z };
      if (name === "@/lib/supabase/admin") return { adminSupabase: () => admin };
      throw new Error(`Unexpected dependency ${name}`);
    }, module, module.exports,
  );
  return { cleanup: module.exports.cleanupExpiredPreparationAssets, removed };
}

test("cleanup deletes only claimed protected paths", async () => {
  const h = harness();
  assert.equal(await h.cleanup(), 1);
  assert.deepEqual(h.removed, [{ bucket: "payment-preparation-assets", paths: [`${id}/owner/invitation/image.jpg`] }]);
});

test("cleanup skips protected orders and rejects invalid paths or storage failures", async () => {
  const held = harness({ claim: null });
  assert.equal(await held.cleanup(), 0);
  assert.deepEqual(held.removed, []);
  await assert.rejects(harness({ claim: { a: "different/path" } }).cleanup(), /Invalid cleanup asset path/);
  await assert.rejects(harness({ removeError: { message: "storage failed" } }).cleanup(), /Could not remove/);
});
