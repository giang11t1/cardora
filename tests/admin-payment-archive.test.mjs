import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";

const row = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", provider: "payos", provider_order_code: 123,
  provider_payment_link_id: "link", amount: 99000, status: "cancelled", fulfillment_status: "pending",
  paid_at: null, fulfilled_at: null, deleted_at: null };
const safe = { id: "link", orderCode: 123, amount: 99000, amountPaid: 0, amountRemaining: 99000, status: "CANCELLED", transactions: [] };
function harness(overrides = {}) {
  const writes = [], reads = [];
  const admin = {
    from: () => ({ select: () => ({ in: () => ({ eq: async () => ({ data: overrides.rows ?? [row], error: null }) }) }) }),
    rpc: async (name, args) => { writes.push({ name, args }); return overrides.rpc ?? { data: 1, error: null }; },
  };
  const imports = { "server-only": {}, zod: { z }, "@/lib/supabase/admin": { adminSupabase: () => admin },
    "@/lib/payos": { payosClient: () => ({ paymentRequests: { get: async (code) => { reads.push(code); if (overrides.fail) throw new Error("provider secret"); return overrides.provider ?? safe; } } }) } };
  const code = ts.transpileModule(readFileSync(new URL("../src/lib/admin-payment-archive.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (Object.hasOwn(imports, name)) return imports[name];
    throw new Error(`Unexpected dependency ${name}`);
  }, module, module.exports);
  return { ...module.exports, writes, reads };
}
test("archive verifies provider evidence before invoking atomic RPC", async () => {
  const h = harness();
  await h.archivePayments([123], "11111111-1111-4111-8111-111111111111");
  assert.deepEqual(h.reads, [123]);
  assert.equal(h.writes[0].name, "archive_verified_payment_orders");
  assert.deepEqual(h.writes[0].args.p_evidence[0], { id: row.id, code: 123, link_id: "link", amount: 99000, local_status: "cancelled", provider_status: "CANCELLED", amount_paid: 0, transaction_count: 0 });
});
test("unsafe provider states, partial settlement and invalid local states are rejected", async () => {
  for (const options of [
    { provider: { ...safe, status: "PENDING" } }, { provider: { ...safe, status: "PAID" } },
    { provider: { ...safe, amountPaid: 1 } }, { provider: { ...safe, transactions: [{ reference: "ref" }] } },
    { provider: { ...safe, id: "wrong" } }, { provider: { ...safe, amountRemaining: 0 } },
    { rows: [{ ...row, status: "paid" }] }, { rows: [{ ...row, fulfillment_status: "processing" }] },
    { rows: [{ ...row, provider_payment_link_id: null }] }, { rows: [{ ...row, deleted_at: "2026-01-01" }] },
  ]) {
    const h = harness(options);
    await assert.rejects(h.archivePayments([123], "11111111-1111-4111-8111-111111111111"), (error) => error.code === "conflict");
    assert.equal(h.writes.length, 0);
  }
});
test("provider failures and database races are surfaced", async () => {
  const unavailable = harness({ fail: true });
  await assert.rejects(unavailable.archivePayments([123], "11111111-1111-4111-8111-111111111111"), (error) => error.code === "unavailable");
  const raced = harness({ rpc: { data: null, error: { code: "23514" } } });
  await assert.rejects(raced.archivePayments([123], "11111111-1111-4111-8111-111111111111"), (error) => error.code === "conflict");
});
