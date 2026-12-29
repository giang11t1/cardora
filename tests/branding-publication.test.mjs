import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { planSupportsFeature } from "../src/lib/payment-plans.ts";

const owner = "11111111-1111-4111-8111-111111111111";
const invitation = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function harness(plan, removeBranding) {
  const row = { id: invitation, owner_id: owner, theme_configuration: { removeBranding } };
  let published = false;
  const chain = (result) => {
    const query = { select: () => query, eq: () => query, is: () => query, gt: () => query, limit: async () => result, maybeSingle: async () => result };
    return query;
  };
  const session = {
    auth: { getUser: async () => ({ data: { user: { id: owner } }, error: null }) },
    from: () => chain({ data: row, error: null }),
  };
  const admin = {
    from: () => chain({ data: [{ package_id: plan }], error: null }),
    storage: { from: () => ({ list: async () => ({ data: [], error: null }) }) },
    rpc: async () => { published = true; return { error: null }; },
  };
  const source = readFileSync(new URL("../src/app/api/invitations/[invitationId]/publish/route.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const testModule = { exports: {} };
  const dependencies = {
    "next/server": { NextResponse: { json: (body, options) => ({ body, status: options?.status ?? 200 }) } },
    "next/cache": { revalidatePath: () => {} },
    zod: { z },
    "@/lib/supabase/server": { serverSupabase: async () => session },
    "@/lib/supabase/admin": { adminSupabase: () => admin },
    "@/lib/cloud-invitation": { categoryAwareCloudRowSchema: { safeParse: (data) => ({ success: true, data }) } },
    "@/lib/publication-snapshot": { createPublicInvitationSnapshot: () => ({ snapshot: {}, assetPaths: [] }), publishRequestSchema: z.object({ slug: z.string(), assetMap: z.record(z.string(), z.string()) }) },
    "@/lib/publication-assets": { validateAssetMap: () => [] },
    "@/lib/effective-invitation": { resolveEffectiveInvitation: (data) => data },
    "@/lib/invitation-requirements": { giftPublicationError: () => "", validateInvitationPlan: () => ({ status: "valid" }) },
    "@/lib/payment-plans": { planSupportsFeature },
  };
  vm.runInThisContext(`(function(require,module,exports){${compiled}\n})`)((name) => {
    if (Object.hasOwn(dependencies, name)) return dependencies[name];
    throw new Error(`Unknown import ${name}`);
  }, testModule, testModule.exports);
  return { post: testModule.exports.POST, get published() { return published; } };
}

test("paid invitations cannot bypass fulfillment and republication using the development publisher", async () => {
  const oldMode = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    for (const [plan, hidden, expected] of [["basic", true, 409], ["basic", false, 409], ["premium", true, 409], ["unknown", true, 409]]) {
      const h = harness(plan, hidden);
      const request = new Request(`https://cardora.test/api/invitations/${invitation}/publish`, {
        method: "POST", headers: { origin: "https://cardora.test", "content-type": "application/json" },
        body: JSON.stringify({ slug: "our-wedding", assetMap: {} }),
      });
      const result = await h.post(request, { params: Promise.resolve({ invitationId: invitation }) });
      assert.equal(result.status, expected, `${plan} ${hidden}`);
      assert.equal(h.published, expected === 200);
    }
  } finally {
    if (oldMode === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = oldMode;
  }
});
