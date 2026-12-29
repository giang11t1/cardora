import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { getPaymentPlan } from "../src/lib/payment-plans.ts";

process.env.NODE_ENV = "development";
const require = createRequire(import.meta.url);
const owner = "11111111-1111-4111-8111-111111111111";
const invitation = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const orderId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const prepId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const token = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const assetKey = "local-image:eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const source = `${prepId}/${owner}/${invitation}/ffffffff-ffff-4fff-8fff-ffffffffffff.jpg`;
const destination = `${owner}/${invitation}/11111111-2222-4333-8444-555555555555.jpg`;

function harness(options = {}) {
  const calls = [];
  const objects = new Map(options.existing ? [[destination, new Blob([options.existing], { type: "image/jpeg" })]] : []);
  const isValidatedBasic = options.entitlementVersion === 1 && (options.plan ?? "basic") === "basic";
  const row = { id: invitation, owner_id: owner, title: "Wedding", content: { draft: { visibleSections: isValidatedBasic ? [] : ["rsvp", "gift"] },
    wedding: { gallery: [], rsvp: { enabled: !isValidatedBasic }, sections: { rsvp: !isValidatedBasic, gift: !isValidatedBasic }, gift: { enabled: !isValidatedBasic } } },
    theme_configuration: { giftSettings: { enabled: !isValidatedBasic } } };
  if (options.brandingVersion) row.branding_entitlement_version = 1;
  if (options.removeBranding) row.theme_configuration.removeBranding = true;
  const editableInvitation = structuredClone(row);
  const order = { id: orderId, user_id: owner, invitation_id: invitation, plan_key: options.plan ?? "basic",
    wedding_slug: "our-wedding", amount: getPaymentPlan(options.plan ?? "basic").amount, currency: "VND",
    status: "paid", fulfillment_status: "processing", fulfilled_at: null };
  const persistedOrder = options.persistedOrder ?? { ...order, publication_id: null, upgrade_from_plan: null };
  const pendingOperation = options.pendingOperation ?? null;
  const publicationDispatches = [];
  const preparation = { id: prepId, payment_order_id: orderId, user_id: owner, invitation_id: invitation,
    plan_key: order.plan_key, wedding_slug: order.wedding_slug, status: "active", content_snapshot: row,
    entitlement_version: options.entitlementVersion ?? null,
    asset_map: options.noAssets ? {} : { [assetKey]: source } };
  const assetMap = options.noAssets ? {} : { [assetKey]: destination };
  let state = options.completed ? "completed" : "pending";
  let claimNumber = 0;
  const admin = {
    from: (table) => {
      calls.push(["read", table]);
      return { select: () => {
        const query = {
          eq: () => query,
          maybeSingle: async () => ({
            data: table === "payment_orders" ? persistedOrder
              : table === "pending_publication_operations" ? pendingOperation : null,
            error: null,
          }),
        };
        return query;
      } };
    },
    storage: { from: (bucket) => ({
      download: async (path) => {
        calls.push(["download", bucket, path]);
        const data = bucket === "payment-preparation-assets" ? (options.missing ? null : new Blob(["protected"], { type: "image/jpeg" })) : objects.get(path);
        return { data, error: data ? null : { status: 404 } };
      },
      upload: async (path, data, config) => {
        calls.push(["upload", path, config]);
        if (objects.has(path)) return { error: { statusCode: "409" } };
        objects.set(path, data);
        return { error: null };
      },
    }) },
    rpc: async (name, args) => {
      calls.push([name, args]);
      if (name === "fulfill_publication_upgrade") {
        return { data: options.upgradeOutcome ?? {
          status: "fulfilled", publication_id: persistedOrder.publication_id, payment_order_id: orderId,
        }, error: null };
      }
      if (name === "claim_payment_fulfillment") {
        if (options.unpaid) return { error: { code: "23514" } };
        if (state === "failed" && options.permanentFailure) return { data: { status: "blocked" }, error: null };
        if (state === "completed") return { data: { status: "completed" }, error: null };
        if (state === "processing") return { data: { status: "processing" }, error: null };
        state = "processing";
        claimNumber++;
        return { data: { status: "claimed", token, preparation_id: prepId, lease_expires_at: "2099-01-01T00:00:00Z" }, error: null };
      }
      if (name === "prepare_payment_fulfillment") {
        if (options.expired) return { error: { code: "23514" } };
        return { data: { order, preparation, asset_map: assetMap }, error: null };
      }
      if (name === "fail_payment_fulfillment") {
        if (options.expired) return { error: { code: "23514" } };
        if (args.p_failure_code === "entitlement_invalid") options.permanentFailure = true;
        state = "failed";
        return { error: null };
      }
      if (name === "complete_payment_fulfillment") {
        if (options.publicationFailure && claimNumber === 1) return { error: { code: "23514" } };
        state = "completed";
        return { error: null };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
  };
  const sourceCode = readFileSync(new URL("../src/lib/payment-fulfillment.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(sourceCode, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const testModule = { exports: {} };
  const deps = {
    "server-only": {}, zod: { z },
    "@/lib/supabase/admin": { adminSupabase: () => admin },
    "@/lib/payment-repository": { findPaymentOrder: async () => ({ ...order, status: "paid",
      fulfillment_status: state === "completed" ? "completed" : state === "processing" ? "processing" : "failed",
      fulfilled_at: state === "completed" ? "2026-01-01T00:00:00Z" : null }) },
    "@/lib/cloud-invitation": { categoryAwareCloudRowSchema: z.any() },
    "@/lib/payment-plans": { getPaymentPlan },
    "@/lib/invitation-requirements": {
      countInvitationImages: () => options.imageCount ?? 0,
      validateInvitationPlan: (saved) => options.entitlement ?? (saved.theme_configuration.removeBranding && order.plan_key === "basic"
        ? { status: "upgrade_required" } : { status: "valid", minimumPlan: order.plan_key, imageCount: options.imageCount ?? 0 }),
    },
    "@/lib/publishing-validation": { categoryPublishingError: () => "" },
    "@/lib/publication-snapshot": { createPublicInvitationSnapshot: (saved, mapping, config) => {
      assert.equal(saved.id, row.id);
      assert.equal(config.legacyBranding, !options.brandingVersion);
      return { snapshot: structuredClone({ content: saved.content, theme_configuration: saved.theme_configuration }), assetPaths: Object.values(mapping) };
    } },
    "@/lib/pending-publication-fulfillment": {
      fulfillPendingPaidPublication: async (...args) => {
        publicationDispatches.push(args);
        return { slug: pendingOperation?.slug ?? order.wedding_slug, publication_id: pendingOperation?.publication_id };
      },
    },
  };
  vm.runInThisContext(`(function(require,module,exports){${compiled}\n})`)(
    (name) => Object.hasOwn(deps, name) ? deps[name] : require(name), testModule, testModule.exports,
  );
  return { ...testModule.exports, calls, objects, editableInvitation, publicationDispatches,
    get state() { return state; }, set state(value) { state = value; } };
}

test("protected branding rules reject Basic, preserve Premium, and leave old orders compatible", async () => {
  const basic = harness({ entitlementVersion: 1, brandingVersion: true, removeBranding: true });
  await assert.rejects(basic.fulfillPayment(orderId), { code: "unavailable" });
  assert.equal(basic.calls.find(([name]) => name === "fail_payment_fulfillment")[1].p_failure_code, "entitlement_invalid");
  assert.ok(!basic.calls.some(([name]) => name === "complete_payment_fulfillment"));
  const premium = harness({ plan: "premium", entitlementVersion: 1, brandingVersion: true, removeBranding: true });
  await premium.fulfillPayment(orderId);
  assert.equal(premium.calls.find(([name]) => name === "complete_payment_fulfillment")[1].p_snapshot.theme_configuration.removeBranding, true);
  const legacy = harness({ entitlementVersion: 1, removeBranding: true });
  await legacy.fulfillPayment(orderId);
  assert.equal(legacy.calls.find(([name]) => name === "complete_payment_fulfillment")[1].p_snapshot.theme_configuration.removeBranding, false);
});

test("legacy Basic fulfillment preserves its established compatibility behavior", async () => {
  const h = harness();
  assert.deepEqual(await h.fulfillPayment(orderId), { orderId, status: "completed", slug: "our-wedding" });
  const completion = h.calls.find(([name]) => name === "complete_payment_fulfillment")[1];
  assert.deepEqual(completion.p_asset_paths, [destination]);
  assert.equal(completion.p_snapshot.content.wedding.rsvp.enabled, false);
  assert.equal(completion.p_snapshot.content.wedding.gift.enabled, false);
  assert.equal(await h.objects.get(destination).text(), "protected");
  assert.deepEqual(await h.fulfillPayment(orderId), { orderId, status: "completed", slug: "our-wedding" });
  assert.equal(h.calls.filter(([name]) => name === "complete_payment_fulfillment").length, 1);
});

test("persisted pending-publication associations dispatch to atomic publication fulfillment", async () => {
  const operation = {
    id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", owner_id: owner, invitation_id: invitation,
    slug: "second-wedding", plan_key: "premium", publication_id: null, status: "reserved",
  };
  const persistedOrder = {
    id: orderId, user_id: owner, invitation_id: invitation, publication_id: null,
    plan_key: "premium", wedding_slug: operation.slug, upgrade_from_plan: null,
  };
  const h = harness({ pendingOperation: operation, persistedOrder, plan: "premium" });
  assert.deepEqual(await h.fulfillPayment(orderId), { orderId, status: "completed", slug: operation.slug });
  assert.deepEqual(h.publicationDispatches, [[operation.id, orderId]]);
  assert.ok(!h.calls.some(([name]) => name === "claim_payment_fulfillment"));
});

test("replayed independent fulfillment requires the exact consumed publication", async () => {
  const publicationId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const operation = { id: prepId, owner_id: owner, invitation_id: invitation, slug: "second-wedding",
    plan_key: "premium", publication_id: publicationId, status: "consumed" };
  const persistedOrder = { id: orderId, user_id: owner, invitation_id: invitation, publication_id: publicationId,
    plan_key: "premium", wedding_slug: operation.slug, upgrade_from_plan: null };
  const replay = harness({ pendingOperation: operation, persistedOrder });
  assert.equal((await replay.fulfillPayment(orderId)).status, "completed");
  assert.deepEqual(replay.publicationDispatches, [[operation.id, orderId]]);
  const mismatch = harness({ pendingOperation: { ...operation, publication_id: token }, persistedOrder });
  await assert.rejects(mismatch.fulfillPayment(orderId), { code: "ineligible" });
  assert.equal(mismatch.publicationDispatches.length, 0);
});

test("persisted publication upgrades dispatch to the atomic upgrade RPC", async () => {
  const publicationId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const persistedOrder = {
    id: orderId, user_id: owner, invitation_id: invitation, publication_id: publicationId,
    plan_key: "premium", wedding_slug: "our-wedding", upgrade_from_plan: "basic",
  };
  const h = harness({ persistedOrder });
  assert.deepEqual(await h.fulfillPayment(orderId), { orderId, status: "completed", slug: persistedOrder.wedding_slug });
  const call = h.calls.find(([name]) => name === "fulfill_publication_upgrade");
  assert.deepEqual(call[1], { p_publication_id: publicationId, p_owner_id: owner, p_order_id: orderId });
  assert.ok(!h.calls.some(([name]) => name === "claim_payment_fulfillment"));
});

test("newly validated Basic, Premium, and Luxury orders publish exact protected features", async () => {
  for (const plan of ["basic", "premium", "luxury"]) {
    const h = harness({ plan, entitlementVersion: 1 });
    await h.fulfillPayment(orderId);
    const published = h.calls.find(([name]) => name === "complete_payment_fulfillment")[1].p_snapshot;
    const active = plan !== "basic";
    assert.equal(published.content.wedding.rsvp.enabled, active, `${plan} RSVP`);
    assert.equal(published.content.wedding.gift.enabled, active, `${plan} gifts`);
    assert.equal(published.theme_configuration.giftSettings.enabled, active, `${plan} QR gifts`);
  }
});

test("unpaid orders and duplicate in-flight requests do not start fulfillment", async () => {
  const unpaid = harness({ unpaid: true });
  await assert.rejects(unpaid.fulfillPayment(orderId), { code: "ineligible" });
  const busy = harness();
  busy.state = "processing";
  assert.deepEqual(await busy.fulfillPayment(orderId), { orderId, status: "processing" });
  assert.equal(busy.calls.filter(([name]) => name === "claim_payment_fulfillment").length, 1);
  assert.ok(!busy.calls.some(([name]) => name === "prepare_payment_fulfillment"));
});

test("missing and mismatched protected copies fail without completion", async () => {
  for (const options of [{ missing: true }, { existing: "different" }]) {
    const h = harness(options);
    await assert.rejects(h.fulfillPayment(orderId), { code: "unavailable" });
    assert.equal(h.state, "failed");
    assert.equal(h.calls.find(([name]) => name === "fail_payment_fulfillment")[1].p_failure_code, "asset_copy_failed");
    assert.ok(!h.calls.some(([name]) => name === "complete_payment_fulfillment"));
  }
});

test("retry-safe existing identical copy is reused and premium features are preserved", async () => {
  const h = harness({ existing: "protected", plan: "premium", entitlementVersion: 1 });
  await h.fulfillPayment(orderId);
  const snapshot = h.calls.find(([name]) => name === "complete_payment_fulfillment")[1].p_snapshot;
  assert.equal(snapshot.content.wedding.rsvp.enabled, true);
  assert.equal(snapshot.content.wedding.gift.enabled, true);
});

test("entitlement failures preserve paid orders and never copy or publish assets", async () => {
  const cases = [
    { entitlement: { status: "upgrade_required" } },
    { entitlement: { status: "invalid", issues: [{ code: "unknown_metadata" }] } },
    { entitlement: { status: "invalid", issues: [{ code: "image_limit_exceeded" }] } },
  ];
  for (const options of cases) {
    const h = harness({ ...options, entitlementVersion: 1 });
    await assert.rejects(h.fulfillPayment(orderId), { code: "unavailable" });
    assert.equal(h.state, "failed");
    assert.equal(h.calls.find(([name]) => name === "fail_payment_fulfillment")[1].p_failure_code, "entitlement_invalid");
    assert.ok(!h.calls.some(([name]) => name === "download" || name === "upload" || name === "complete_payment_fulfillment"));
    await assert.rejects(h.fulfillPayment(orderId), { code: "ineligible" });
    assert.equal(h.calls.filter(([name]) => name === "claim_payment_fulfillment").length, 2);
    assert.ok(!h.calls.some(([name]) => name === "download" || name === "upload"));
  }
});

test("newly validated orders enforce actual shared image counts without duplicate counting code", async () => {
  const h = harness({
    entitlementVersion: 1,
    imageCount: 101,
    entitlement: { status: "invalid", issues: [{ code: "image_limit_exceeded", imageCount: 101 }] },
  });
  await assert.rejects(h.fulfillPayment(orderId), { code: "unavailable" });
  assert.ok(!h.calls.some(([name]) => name === "download" || name === "upload"));
});

test("fulfillment uses the protected snapshot even when the editable invitation later changes", async () => {
  const h = harness({ entitlementVersion: 1, plan: "premium" });
  h.editableInvitation.content.wedding.rsvp.enabled = false;
  h.editableInvitation.theme_configuration.giftSettings.enabled = false;
  await h.fulfillPayment(orderId);
  const published = h.calls.find(([name]) => name === "complete_payment_fulfillment")[1].p_snapshot;
  assert.equal(published.content.wedding.rsvp.enabled, true);
  assert.equal(published.theme_configuration.giftSettings.enabled, true);
  assert.ok(!h.calls.some(([, table]) => table === "invitations"));
});

test("expired claims cannot complete and failures can be retried", async () => {
  const expired = harness({ expired: true });
  await assert.rejects(expired.fulfillPayment(orderId), { code: "unavailable" });
  assert.ok(!expired.calls.some(([name]) => name === "complete_payment_fulfillment"));
  const retry = harness({ publicationFailure: true });
  await assert.rejects(retry.fulfillPayment(orderId), { code: "unavailable" });
  assert.equal(retry.state, "failed");
  assert.deepEqual(await retry.fulfillPayment(orderId), { orderId, status: "completed", slug: "our-wedding" });
  assert.equal(retry.calls.filter(([name]) => name === "complete_payment_fulfillment").length, 2);
});

test("production fulfills each paid plan and remains idempotent", async () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    for (const plan of ["basic", "premium", "luxury"]) {
      const h = harness({ plan, entitlementVersion: 1 });
      assert.equal((await h.fulfillPayment(orderId)).status, "completed");
      assert.equal((await h.fulfillPayment(orderId)).status, "completed");
      assert.equal(h.calls.filter(([name]) => name === "complete_payment_fulfillment").length, 1);
    }
    await assert.rejects(harness({ unpaid: true }).fulfillPayment(orderId), { code: "ineligible" });
  }
  finally { if (previous === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous; }
});
