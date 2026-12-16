import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";

function load(path, imports) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${compiled}\n})`)((name) => {
    if (Object.hasOwn(imports, name)) return imports[name];
    throw new Error(`Unexpected dependency ${name}`);
  }, module, module.exports);
  return module.exports;
}

function harness(status = "authorized") {
  const calls = [];
  class ArchivePaymentError extends Error { constructor(code) { super(code); this.code = code; } }
  const helper = load("../src/lib/admin-payment-archive-request.ts", {
    "server-only": {}, zod: { z },
    "@/lib/admin-payment-archive": { archivePayments: async (codes, actor) => { calls.push({ codes, actor }); }, ArchivePaymentError },
  });
  const imports = { "@/lib/admin-authorization": { authorizeAdmin: async () => ({ status, user: { id: "admin-id" } }) },
    "@/lib/supabase/server": { serverSupabase: async () => ({}) }, "@/lib/admin-payment-archive-request": helper };
  return { calls, single: load("../src/app/api/admin/payments/[code]/archive/route.ts", imports).POST,
    bulk: load("../src/app/api/admin/payments/archive/route.ts", imports).POST };
}
const request = (body, headers = { "content-type": "application/json" }) => new Request("http://localhost/api/admin/payments/archive", { method: "POST", headers, body });

test("each archive handler independently checks admin authorization", async () => {
  for (const [status, code] of [["unauthenticated", 401], ["forbidden", 403], ["unavailable", 503]]) {
    const h = harness(status);
    assert.equal((await h.bulk(request('{"codes":[123]}'))).status, code);
    assert.equal((await h.single(request("{}"), { params: Promise.resolve({ code: "123" }) })).status, code);
    assert.equal(h.calls.length, 0);
  }
});
test("authorized single and bulk requests validate codes and reject cross-site or oversized input", async () => {
  const h = harness();
  assert.equal((await h.single(request("{}"), { params: Promise.resolve({ code: "123" }) })).status, 200);
  assert.equal((await h.bulk(request('{"codes":[123,124]}'))).status, 200);
  assert.deepEqual(h.calls, [{ codes: [123], actor: "admin-id" }, { codes: [123, 124], actor: "admin-id" }]);
  assert.equal((await h.bulk(request('{"codes":[123,123]}'))).status, 400);
  assert.equal((await h.bulk(request('{"codes":[123]}', { "content-type": "application/json", "sec-fetch-site": "cross-site" }))).status, 400);
  assert.equal((await h.bulk(request(`{"codes":[123],"padding":"${"x".repeat(4096)}"}`))).status, 400);
  assert.equal((await h.single(request("{}"), { params: Promise.resolve({ code: "123abc" }) })).status, 400);
  assert.equal(h.calls.length, 2);
});
