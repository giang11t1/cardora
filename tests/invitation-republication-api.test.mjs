import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { publicationStateSchema, republicationRequestSchema, republicationResultSchema } from "../src/lib/invitation-publication.ts";

const owner = "11111111-1111-4111-8111-111111111111";
const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const updatedAt = "2026-12-17T00:00:00Z";
function harness(options = {}) {
  const calls = [];
  const row = { id, owner_id: owner, status: "published", wedding_slug: "old-wedding", updated_at: updatedAt, draft_revision: updatedAt,
    content: { wedding: { couple: { bride: { name: "Old" } } }, draft: { brideName: "New" } }, theme_configuration: {} };
  const entitlement = { package_id: "premium", status: options.revoked ? "revoked" : "active",
    expires_at: options.expired ? "2000-01-01" : "2099-01-01" };
  const query = (table, isAdmin) => {
    const chain = {
      select: () => chain, eq: (column, value) => { calls.push(["filter", table, column, value]); return chain; },
      is: (column, value) => { calls.push(["filter", table, column, value]); return chain; },
      maybeSingle: async () => ({ data: table === "invitations" ? (options.missing ? null : row) : entitlement, error: null }),
      insert: async (value) => { calls.push(["reserve", value]); return { error: null }; },
    };
    if (!isAdmin) assert.equal(table, "invitations");
    return chain;
  };
  const client = { auth: { getUser: async () => ({ data: { user: options.unauthorized ? null : { id: owner } }, error: null }) },
    from: (table) => query(table, false) };
  const admin = {
    from: (table) => query(table, true),
    storage: { from: () => ({ copy: async (...args) => { calls.push(["copy", ...args]); return { error: options.copyError ? { status: 503 } : null }; } }) },
    rpc: async (name, args) => {
      calls.push([name, args]);
      return { data: { slug: args.candidate, previousSlug: "old-wedding", updatedAt, draftRevision: updatedAt, publishedRevision: updatedAt },
        error: options.rpcError ? { code: options.rpcError } : null };
    },
  };
  const imports = {
    "next/cache": { revalidatePath: (path) => calls.push(["invalidate", path]) }, zod: { z },
    "@/lib/supabase/server": { serverSupabase: async () => client },
    "@/lib/supabase/admin": { adminSupabase: () => admin },
    "@/lib/cloud-invitation": { categoryAwareCloudRowSchema: z.object({ id: z.string(), owner_id: z.string(), updated_at: z.string(), content: z.any(), theme_configuration: z.any() }) },
    "@/lib/invitation-publication": { republicationRequestSchema, republicationResultSchema },
    "@/lib/effective-invitation": { resolveEffectiveInvitation: (value) => ({ ...value,
      content: { ...value.content, wedding: { couple: { bride: { name: value.content.draft.brideName } } } } }) },
    "@/lib/invitation-requirements": {
      validateInvitationPlan: (value, plan) => { calls.push(["validate", value.content.wedding.couple.bride.name, plan]); return { status: options.planError ?? "valid" }; },
      giftPublicationError: () => options.giftError ? "Gift is incomplete" : "",
    },
    "@/lib/publication-snapshot": { createPublicInvitationSnapshot: (value, map) => {
      if (options.assetError) throw new Error("Invalid assets");
      return { snapshot: value.content, assetPaths: Object.values(map) };
    } },
  };
  const code = ts.transpileModule(readFileSync(new URL("../src/app/api/invitations/[invitationId]/republish/route.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loadedModule = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (!(name in imports)) throw new Error(`Unexpected dependency ${name}`);
    return imports[name];
  }, loadedModule, loadedModule.exports);
  return { post: loadedModule.exports.POST, calls };
}
const request = (body = { slug: "old-wedding", expectedUpdatedAt: updatedAt, assetMap: {} }, origin = "http://localhost") =>
  new Request(`http://localhost/api/invitations/${id}/republish`, { method: "POST",
    headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) });
const params = { params: Promise.resolve({ invitationId: id }) };

test("production and development republish the effective saved draft without any payment service", async () => {
  const previous = process.env.NODE_ENV;
  try {
    for (const environment of ["production", "development"]) {
      process.env.NODE_ENV = environment;
      const h = harness();
      const response = await h.post(request(), params);
      assert.equal(response.status, 200);
      assert.match(response.headers.get("cache-control"), /no-store/);
      assert.deepEqual(h.calls.filter((call) => call[0] === "invalidate"), [["invalidate", "/w/old-wedding"]]);
      assert.deepEqual(h.calls.find((call) => call[0] === "validate"), ["validate", "New", "premium"]);
      const publication = h.calls.find((call) => call[0] === "republish_wedding_invitation")[1];
      assert.equal(publication.target_owner, owner);
      assert.equal(publication.target_id, id);
      assert.equal(publication.snapshot.wedding.couple.bride.name, "New");
      assert.equal(publication.expected_updated_at, updatedAt);
      assert.equal(publication.expected_draft_revision, updatedAt);
      assert.ok(h.calls.some((call) => call[0] === "filter" && call[2] === "owner_id" && call[3] === owner));
    }
  } finally { if (previous === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous; }
});
test("ownership, expired entitlement, plan and gift rejection happens before copying or publishing", async () => {
  for (const [options, status] of [
    [{ unauthorized: true }, 401], [{ missing: true }, 404], [{ expired: true }, 403], [{ revoked: true }, 403],
    [{ planError: "upgrade_required" }, 422], [{ planError: "invalid" }, 422], [{ giftError: true }, 422], [{ assetError: true }, 400],
  ]) {
    const h = harness(options);
    assert.equal((await h.post(request(), params)).status, status);
    assert.equal(h.calls.some((call) => ["copy", "reserve", "republish_wedding_invitation", "invalidate"].includes(call[0])), false);
  }
  assert.equal((await harness().post(request(undefined, "https://evil.test"), params)).status, 403);
});
test("revision and slug conflicts never invalidate or report success", async () => {
  for (const [code, status] of [["23505", 409], ["40001", 409], ["42501", 403], ["22023", 400], ["23514", 400], ["XX000", 503]]) {
    const h = harness({ rpcError: code });
    assert.equal((await h.post(request(), params)).status, status);
    assert.equal(h.calls.some((call) => call[0] === "invalidate"), false);
  }
  const stale = harness();
  assert.equal((await stale.post(request({ slug: "old-wedding", expectedUpdatedAt: "2000-01-01T00:00:00Z", assetMap: {} }), params)).status, 409);
  assert.equal(stale.calls.some((call) => call[0] === "republish_wedding_invitation"), false);
});
test("a request to change the published URL is rejected before assets or publication are touched", async () => {
  const h = harness();
  const response = await h.post(request({ slug: "new-wedding", expectedUpdatedAt: updatedAt, assetMap: {} }), params);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "slug_locked");
  assert.equal(h.calls.some((call) => ["copy", "reserve", "republish_wedding_invitation", "invalidate"].includes(call[0])), false);
});
test("assets are reserved before copying and only protected paths reach the publication transaction", async () => {
  const source = `${owner}/${id}/cccccccc-cccc-4ccc-8ccc-cccccccccccc.jpg`;
  const body = { slug: "old-wedding", expectedUpdatedAt: updatedAt, assetMap: { "local-image:dddddddd-dddd-4ddd-8ddd-dddddddddddd": source } };
  const h = harness();
  assert.equal((await h.post(request(body), params)).status, 200);
  const reserve = h.calls.findIndex((call) => call[0] === "reserve");
  const copy = h.calls.findIndex((call) => call[0] === "copy");
  assert.ok(reserve < copy);
  const paths = h.calls.find((call) => call[0] === "republish_wedding_invitation")[1].asset_paths;
  assert.equal(paths.length, 1);
  assert.notEqual(paths[0], source);
  assert.equal(paths[0], h.calls[copy][2]);
  const failed = harness({ copyError: true });
  assert.equal((await failed.post(request(body), params)).status, 503);
  assert.equal(failed.calls.some((call) => call[0] === "republish_wedding_invitation"), false);
});

test("legacy editor refresh recognizes only the exact original protected payment revision", async () => {
  const draftRevision = "2026-12-17T01:00:00Z";
  const current = { id, owner_id: owner, template_id: "hy-su", title: "Wedding", updated_at: draftRevision,
    status: "published", wedding_slug: "old-wedding", draft_revision: draftRevision, published_revision: updatedAt,
    content: { wedding: { bride: "Raw" }, draft: { brideName: "Published bride" } }, theme_configuration: {} };
  const protectedRow = { ...current, updated_at: updatedAt, content: { ...current.content, wedding: { bride: "Published bride" } } };
  let original = protectedRow;
  const chain = (data) => {
    const query = { select: () => query, eq: () => query, is: () => query, maybeSingle: async () => ({ data, error: null }),
      then: (resolve) => Promise.resolve({ data, error: null }).then(resolve) };
    return query;
  };
  const client = { auth: { getUser: async () => ({ data: { user: { id: owner } }, error: null }) },
    from: () => chain(current) };
  const admin = { from: (table) => chain(table === "payment_preparations" ? [{ content_snapshot: original }]
    : { package_id: "premium", status: "active", expires_at: "2099-01-01" }) };
  const dependencies = {
    zod: { z }, "@/lib/supabase/server": { serverSupabase: async () => client }, "@/lib/supabase/admin": { adminSupabase: () => admin },
    "@/lib/invitation-publication": { publicationStateSchema },
    "@/lib/cloud-invitation": { categoryAwareCloudRowSchema: z.object({ template_id: z.string(), title: z.string(), updated_at: z.string(),
      content: z.any(), theme_configuration: z.any() }), canonicalJson: JSON.stringify },
    "@/lib/effective-invitation": { resolveEffectiveInvitation: (row) => ({ ...row, content: { ...row.content,
      wedding: { bride: row.content.draft.brideName } } }) },
  };
  const code = ts.transpileModule(readFileSync(new URL("../src/app/api/invitations/[invitationId]/publication/route.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loadedModule = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (!(name in dependencies)) throw new Error(`Unexpected dependency ${name}`);
    return dependencies[name];
  }, loadedModule, loadedModule.exports);
  const get = async () => {
    const response = await loadedModule.exports.GET(new Request("http://localhost"), params);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /no-store/);
    return response.json();
  };
  assert.equal((await get()).publishedRevision, draftRevision);
  original = { ...protectedRow, content: { ...protectedRow.content, wedding: { bride: "Different" } } };
  assert.equal((await get()).publishedRevision, updatedAt);
  original = { ...protectedRow, updated_at: "2026-12-16T00:00:00Z" };
  assert.equal((await get()).publishedRevision, updatedAt);
});

test("editor bilingual capability is derived from the owned paid Luxury invitation, not request parameters", async () => {
  const filters = [];
  let entitlement = { package_id: "premium", status: "active", expires_at: "2099-01-01" };
  let orders = [{ id: "paid-order" }];
  let authenticated = true;
  const row = { id, status: "draft", wedding_slug: null, updated_at: updatedAt, draft_revision: updatedAt, published_revision: null };
  const chain = (table, data) => {
    const query = {
      select: () => query,
      eq: (column, value) => { filters.push([table, column, value]); return query; },
      is: (column, value) => { filters.push([table, column, value]); return query; },
      not: (column, operator, value) => { filters.push([table, column, operator, value]); return query; },
      limit: async () => ({ data: orders, error: null }),
      maybeSingle: async () => ({ data, error: null }),
    };
    return query;
  };
  const client = {
    auth: { getUser: async () => ({ data: { user: authenticated ? { id: owner } : null }, error: null }) },
    from: (table) => chain(table, row),
  };
  const admin = { from: (table) => chain(table, entitlement) };
  const dependencies = {
    zod: { z }, "@/lib/supabase/server": { serverSupabase: async () => client }, "@/lib/supabase/admin": { adminSupabase: () => admin },
    "@/lib/invitation-publication": { publicationStateSchema },
    "@/lib/cloud-invitation": { categoryAwareCloudRowSchema: z.any(), canonicalJson: JSON.stringify },
    "@/lib/effective-invitation": { resolveEffectiveInvitation: (value) => value },
  };
  const code = ts.transpileModule(readFileSync(new URL("../src/app/api/invitations/[invitationId]/publication/route.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loadedModule = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (!(name in dependencies)) throw new Error(`Unexpected dependency ${name}`);
    return dependencies[name];
  }, loadedModule, loadedModule.exports);
  const get = () => loadedModule.exports.GET(new Request("http://localhost?bilingual=true&locale=en"), params);
  assert.equal((await (await get()).json()).bilingual, false);
  entitlement = { ...entitlement, package_id: "luxury" };
  orders = [];
  assert.equal((await (await get()).json()).bilingual, false);
  orders = [{ id: "paid-order" }];
  assert.equal((await (await get()).json()).bilingual, true);
  assert.ok(filters.some((entry) => entry.join(":") === `invitations:owner_id:${owner}`));
  for (const [column, value] of [["user_id", owner], ["invitation_id", id], ["plan_key", "luxury"], ["status", "paid"], ["fulfillment_status", "completed"]]) {
    assert.ok(filters.some((entry) => entry.join(":") === `payment_orders:${column}:${value}`));
  }
  entitlement = { ...entitlement, status: "revoked" };
  assert.equal((await (await get()).json()).bilingual, false);
  entitlement = { ...entitlement, status: "active", expires_at: "2000-01-01" };
  assert.equal((await (await get()).json()).bilingual, false);
  authenticated = false;
  assert.equal((await get()).status, 401);
});
