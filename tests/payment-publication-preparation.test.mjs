import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { getPaymentPlan } from "../src/lib/payment-plans.ts";

const require = createRequire(import.meta.url);
const ownerId = "11111111-1111-4111-8111-111111111111";
const invitationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const operationId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const input = { invitationId, plan: "basic", slug: "local-checkout", assetMap: {}, expectedUpdatedAt: "2026-12-29T00:00:00.000Z" };

function harness(overrides = {}) {
  let reservations = 0, reads = 0, sessions = 0;
  const client = { from(table) {
    assert.equal(table, "pending_publication_operations");
    const filters = [];
    const query = {
      select: () => query,
      eq: (column, value) => { filters.push([column, value]); return query; },
      maybeSingle: async () => {
        reads++;
        assert.deepEqual(filters, [["id", operationId], ["owner_id", ownerId]]);
        return { data: { id: operationId, owner_id: ownerId, plan_key: "basic", slug: input.slug,
          expires_at: "2099-01-01T00:00:00.000Z", ...overrides }, error: null };
      },
    };
    return query;
  } };
  const imports = {
    "server-only": {}, zod: { z },
    "@/lib/invitation-publications-repository": { preparePendingPublicationReservation: async value => {
      reservations++;
      assert.deepEqual(value, input);
      return { id: operationId, ownerId, client };
    } },
    "@/lib/payment-plans": { getPaymentPlan },
    "@/lib/payment-repository": {},
    "@/lib/supabase/server": { serverSupabase: async () => { sessions++; throw new Error("Duplicate authentication"); } },
    "@/lib/supabase/admin": {}, "@/lib/payos": {}, "@/lib/partner-invitation-access": {}, "@/lib/site-metadata": {},
  };
  const source = readFileSync(new URL("../src/lib/payment-publication-preparation.ts", import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const testModule = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(name =>
    Object.hasOwn(imports, name) ? imports[name] : require(name), testModule, testModule.exports);
  return { ...testModule.exports, counts: () => ({ reservations, reads, sessions }) };
}

test("publication payment preparation reuses authenticated reservation scope and authoritative pricing", async () => {
  const h = harness();
  const result = await h.preparePublicationPayment(input);
  assert.equal(result.id, operationId);
  assert.equal(result.amount, 129000);
  assert.deepEqual(h.counts(), { reservations: 1, reads: 1, sessions: 0 });
});

test("reused reservation scope still rejects mismatched owner, operation, plan and slug", async () => {
  for (const overrides of [{ owner_id: invitationId }, { id: invitationId }, { plan_key: "premium" }, { slug: "wrong-slug" }]) {
    await assert.rejects(harness(overrides).preparePublicationPayment(input), { code: "unavailable" });
  }
});
