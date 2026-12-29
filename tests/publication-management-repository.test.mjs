import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import * as checkoutPerformance from "../src/lib/checkout-performance.ts";

const owner = "11111111-1111-4111-8111-111111111111";
const otherOwner = "22222222-2222-4222-8222-222222222222";
const invitationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const publicationA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const publicationB = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const updatedAt = "2026-12-21T00:00:00.000Z";
const expiresAt = "2099-01-01T00:00:00.000Z";

function publication(id, slug, name) {
  return {
    id, invitation_id: invitationId, owner_id: owner, slug, bride_name: name, groom_name: `${name} groom`,
    template_id: "hy-su",
    published_snapshot: {
      version: 1, title: name,
      content: { version: 1, wedding: { couple: { bride: { name }, groom: { name: `${name} groom` } } }, draft: {}, artwork: null, images: {} },
      theme_configuration: {},
    },
    theme_configuration: {}, asset_paths: [], status: "published", legacy: false,
    created_at: updatedAt, published_at: updatedAt, updated_at: updatedAt, expires_at: expiresAt,
  };
}

function harness(options = {}) {
  const calls = [];
  const storageChecks = [];
  let activeStorage = 0, peakStorage = 0, authenticationCalls = 0;
  let rows = [publication(publicationA, "publication-a", "A"), publication(publicationB, "publication-b", "B")];
  if (options.assetPath) {
    rows[0].published_snapshot.content.images.cover = `storage://${options.assetPath}`;
    rows[0].asset_paths = [options.assetPath];
  }
  const entitlementRows = [
    { publication_id: publicationA, package_id: options.plan ?? "premium", status: "active", expires_at: expiresAt },
    { publication_id: publicationB, package_id: "basic", status: "active", expires_at: expiresAt },
  ];
  if (options.bilingual) rows[0].published_snapshot.bilingual = true;
  const query = (table, isAdmin) => {
    const filters = [];
    let columns = [];
    const builder = {
      select: (value) => { columns = value; return builder; },
      eq: (column, value) => { filters.push([column, value]); return builder; },
      in: (column, value) => { filters.push([column, value]); return builder; },
      order: () => builder,
      maybeSingle: async () => ({ data: resolve()[0] ?? null, error: null }),
      then: (resolvePromise, rejectPromise) => Promise.resolve({ data: resolve(), error: null }).then(resolvePromise, rejectPromise),
    };
    function resolve() {
      calls.push(["select", table, isAdmin, columns, ...filters]);
      if (table === "invitations") return filters.some(([key, value]) => key === "owner_id" && value === owner)
        ? [options.draftRow ?? { id: invitationId }] : [];
      if (table === "invitation_publications") return rows.filter((row) =>
        filters.every(([key, value]) => key === "id" ? row.id === value
          : key === "owner_id" ? row.owner_id === value
            : key === "invitation_id" ? row.invitation_id === value
              : key === "publication_id" ? value.includes(row.id) : true),
      );
      if (table === "invitation_publication_entitlements") {
        return entitlementRows.filter((row) => filters.every(([key, value]) => key === "owner_id" ? owner === value
          : key === "invitation_id" ? invitationId === value
            : key === "publication_id" ? (Array.isArray(value) ? value.includes(row.publication_id) : row.publication_id === value)
              : key === "source" ? value === "payment" : true));
      }
      return [];
    }
    return builder;
  };
  const sessionClient = {
    auth: { getUser: async () => {
      authenticationCalls++;
      return { data: { user: options.user === null ? null : { id: options.user ?? owner } }, error: null };
    } },
    from: (table) => query(table, false),
  };
  const admin = {
    from: (table) => query(table, true),
    storage: { from: () => ({ info: async path => {
      storageChecks.push(path);
      activeStorage++;
      peakStorage = Math.max(peakStorage, activeStorage);
      try {
        await new Promise(resolve => setTimeout(resolve, 5));
        return path === options.missingAsset ? { data: null, error: { status: 404 } } : { data: { size: 100 }, error: null };
      } finally { activeStorage--; }
    } }) },
    rpc: async (name, args) => {
      calls.push(["rpc", name, args]);
      if (options.rpcError) return { data: null, error: { code: options.rpcError, message: "injected" } };
      if (name === "prepare_pending_publication") return { data: publicationA, error: null };
      const current = rows.find((row) => row.id === args.p_publication_id);
      if (!current || current.updated_at !== args.p_expected_updated_at) return { data: null, error: { code: "40001" } };
      const next = {
        ...current,
        published_snapshot: args.p_snapshot,
        theme_configuration: args.p_snapshot.theme_configuration,
        asset_paths: [...new Set(Object.values(args.p_snapshot).flatMap((value) => {
          const found = [];
          const visit = (item) => {
            if (typeof item === "string" && item.startsWith("storage://")) found.push(item.slice(10));
            else if (Array.isArray(item)) item.forEach(visit);
            else if (item && typeof item === "object") Object.values(item).forEach(visit);
          };
          visit(value);
          return found;
        }))],
        updated_at: "2026-12-21T00:01:00.000Z",
      };
      rows = rows.map((row) => row.id === current.id ? next : row);
      return { data: {
        publication_id: next.id, invitation_id: next.invitation_id, slug: next.slug,
        updated_at: next.updated_at, published_at: next.published_at, expires_at: next.expires_at, status: next.status,
      }, error: null };
    },
  };
  const dependencies = {
    "server-only": {}, zod: { z },
    "@/lib/supabase/server": { serverSupabase: async () => sessionClient },
    "@/lib/checkout-performance": checkoutPerformance,
    "@/lib/supabase/admin": { adminSupabase: () => admin },
    "@/lib/cloud-invitation": { categoryAwareCloudRowSchema: z.any(), reunionCloudContentSchema: z.object({ version: z.literal(1), reunion: z.object({ className: z.string() }) }).strict() },
    "@/lib/effective-invitation": { resolveEffectiveInvitation: (value) => value },
    "@/lib/invitation-requirements": {
      giftPublicationError: () => "",
      validateInvitationPlan: (_value, plan) => options.planUpgrade
        ? { status: "upgrade_required", details: { minimumPlan: "luxury", imageCount: 0, upgradeReasons: [] } }
        : { status: "valid", minimumPlan: plan, imageCount: 0 },
    },
    "@/lib/publishing-validation": { categoryPublishingError: () => "" },
    "@/lib/publication-snapshot": { createPublicInvitationSnapshot: () => ({ assetPaths: options.assetPaths ?? [] }) },
    "@/lib/wedding-slug": { isValidWeddingSlug: () => true },
    "@/lib/payment-plans": { getPaymentPlan: (key) => ({ key, amount: key === "basic" ? 129000 : key === "premium" ? 249000 : 349000 }) },
    "@/lib/atelier": { savedArtworkSchema: z.any() },
    "@/lib/invitation-images": { invitationImageOverridesSchema: z.record(z.string(), z.string().refine((value) =>
      value.startsWith("/api/public-invitation-asset?path=") || value.startsWith("/images/"))) },
    "@/lib/wedding-draft-schema": { draftSchema: z.any() },
    "@/lib/wedding-drafts": { weddingDataSchema: z.any() },
    "@/lib/wedding-document": { weddingPresentationSchema: z.any() },
  };
  const code = ts.transpileModule(readFileSync(new URL("../src/lib/invitation-publications-repository.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (!(name in dependencies)) throw new Error(`Unexpected dependency ${name}`);
    return dependencies[name];
  }, loaded, loaded.exports);
  return { service: loaded.exports, calls, rows, storageChecks,
    metrics: () => ({ activeStorage, peakStorage, authenticationCalls }) };
}

test("publication reservation validates every asset with bounded concurrency and reuses the authenticated scope", async () => {
  const assetPaths = Array.from({ length: 9 }, (_, index) => `asset-${index}`);
  const h = harness({ assetPaths, draftRow: { id: invitationId, owner_id: owner, updated_at: updatedAt, content: {}, theme_configuration: {} } });
  const reservation = await h.service.preparePendingPublicationReservation({
    invitationId, slug: "local-publication", plan: "basic", assetMap: {}, expectedUpdatedAt: updatedAt,
  });
  assert.equal(reservation.id, publicationA);
  assert.equal(reservation.ownerId, owner);
  assert.deepEqual(h.storageChecks, assetPaths);
  assert.deepEqual(h.metrics(), { activeStorage: 0, peakStorage: 4, authenticationCalls: 1 });
  assert.equal(h.calls.filter(call => call[0] === "rpc").length, 1);
});

test("publication asset failure drains all in-flight checks and never reserves a snapshot", async () => {
  const assetPaths = Array.from({ length: 9 }, (_, index) => `asset-${index}`);
  const h = harness({ assetPaths, missingAsset: assetPaths[0],
    draftRow: { id: invitationId, owner_id: owner, updated_at: updatedAt, content: {}, theme_configuration: {} } });
  await assert.rejects(h.service.preparePendingPublicationReservation({
    invitationId, slug: "local-publication", plan: "basic", assetMap: {}, expectedUpdatedAt: updatedAt,
  }), /Could not verify an invitation asset/);
  assert.deepEqual(h.storageChecks, assetPaths.slice(0, 4));
  assert.equal(h.metrics().activeStorage, 0);
  assert.equal(h.calls.filter(call => call[0] === "rpc").length, 0);
});

test("the owner list includes both publications and each publication's own entitlement metadata", async () => {
  const h = harness();
  const rows = await h.service.listManagedInvitationPublications(invitationId);
  assert.deepEqual(rows.map((item) => item.id), [publicationA, publicationB]);
  assert.deepEqual(rows.map((item) => item.entitlement.plan), ["premium", "basic"]);
  assert.ok(h.calls.some((item) => item[1] === "invitation_publications" && item.at(-1)?.[0] === "invitation_id"));
});

test("a selected publication read requires the exact invitation and owner relationship", async () => {
  const h = harness();
  const selected = await h.service.getManagedInvitationPublication(invitationId, publicationA);
  assert.equal(selected.id, publicationA);
  assert.equal(selected.published_snapshot.title, "A");
  assert.ok(h.calls.some((item) => item[1] === "invitation_publications"
    && item.some((filter) => Array.isArray(filter) && filter[0] === "id" && filter[1] === publicationA)
    && item.some((filter) => Array.isArray(filter) && filter[0] === "invitation_id" && filter[1] === invitationId)
    && item.some((filter) => Array.isArray(filter) && filter[0] === "owner_id" && filter[1] === owner)));
  await assert.rejects(h.service.getManagedInvitationPublication(invitationId, "dddddddd-dddd-4ddd-8ddd-dddddddddddd"),
    { code: "not_found" });
  await assert.rejects(harness({ user: otherOwner }).service.getManagedInvitationPublication(invitationId, publicationA),
    { code: "not_found" });
});

test("same-plan edits use the selected saved snapshot and never initiate another payment", async () => {
  const h = harness();
  const content = { version: 1, wedding: { couple: { bride: { name: "Edited A" }, groom: { name: "Groom A" } } }, draft: {}, artwork: null, images: {} };
  const result = await h.service.updateManagedInvitationPublication(invitationId, publicationA, {
    expectedUpdatedAt: updatedAt, content, themeConfiguration: {},
  });
  assert.equal(result.id, publicationA);
  assert.equal(result.slug, "publication-a");
  assert.equal(result.published_snapshot.content.wedding.couple.bride.name, "Edited A");
  assert.equal(h.rows.find((row) => row.id === publicationB).published_snapshot.title, "B");
  const rpcNames = h.calls.filter((item) => item[0] === "rpc").map((item) => item[1]);
  assert.deepEqual(rpcNames, ["update_invitation_publication_snapshot"]);
  const args = h.calls.find((item) => item[0] === "rpc")[2];
  assert.equal(args.p_publication_id, publicationA);
  assert.equal(args.p_invitation_id, invitationId);
  assert.equal(args.p_owner_id, owner);
  assert.equal(args.p_snapshot.title, "A");
});

test("upgrade-required and unauthorized updates fail before the mutation RPC", async () => {
  const content = { version: 1, wedding: {}, draft: {}, artwork: null, images: {} };
  const input = { expectedUpdatedAt: updatedAt, content, themeConfiguration: {} };
  const upgrade = harness({ planUpgrade: true });
  await assert.rejects(upgrade.service.updateManagedInvitationPublication(invitationId, publicationA, input),
    (error) => error.code === "upgrade_required" && error.details.minimumPlan === "luxury"
      && error.details.requiredAmount === 100000);
  assert.equal(upgrade.calls.some((item) => item[0] === "rpc"), false);
  const anonymous = harness({ user: null });
  await assert.rejects(anonymous.service.updateManagedInvitationPublication(invitationId, publicationA, input),
    { code: "unauthorized" });
  assert.equal(anonymous.calls.some((item) => item[0] === "rpc"), false);
  const otherAccount = harness({ user: otherOwner });
  await assert.rejects(otherAccount.service.updateManagedInvitationPublication(invitationId, publicationA, input),
    { code: "not_found" });
  assert.equal(otherAccount.calls.some((item) => item[0] === "rpc"), false);
});

test("stored publication assets survive update validation and stay attached to the selected snapshot", async () => {
  const assetPath = `${owner}/${invitationId}/dddddddd-dddd-4ddd-8ddd-dddddddddddd.jpg`;
  const h = harness({ assetPath });
  const content = { version: 1, wedding: {}, draft: {}, artwork: null, images: { cover: `storage://${assetPath}` } };
  const result = await h.service.updateManagedInvitationPublication(invitationId, publicationA, {
    expectedUpdatedAt: updatedAt, content, themeConfiguration: {},
  });
  assert.equal(result.published_snapshot.content.images.cover, `storage://${assetPath}`);
  assert.deepEqual(result.asset_paths, [assetPath]);
  assert.deepEqual(h.rows[1].asset_paths, []);
});

test("existing bilingual snapshots retain their language and require Luxury atomically", async () => {
  const h = harness({ bilingual: true, plan: "luxury" });
  const content = { version: 1, wedding: {}, draft: {}, artwork: null, images: {} };
  const result = await h.service.updateManagedInvitationPublication(invitationId, publicationA, {
    expectedUpdatedAt: updatedAt, content, themeConfiguration: {},
  });
  assert.equal(result.published_snapshot.bilingual, true);
  assert.equal(h.calls.find((item) => item[0] === "rpc")[2].p_required_plan, "luxury");
});

test("stale publication edits do not invoke the update", async () => {
  const h = harness();
  await assert.rejects(h.service.updateManagedInvitationPublication(invitationId, publicationA, {
    expectedUpdatedAt: "2026-12-20T00:00:00.000Z",
    content: { version: 1, wedding: {}, draft: {}, artwork: null, images: {} },
    themeConfiguration: {},
  }), { code: "conflict" });
  assert.equal(h.calls.some((item) => item[0] === "rpc"), false);
});
