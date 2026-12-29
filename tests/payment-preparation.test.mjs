import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { validateAssetMap, rewriteAssetReferences, assertAssetPathsMatch } from "../src/lib/publication-assets.ts";
import { getPaymentPlan } from "../src/lib/payment-plans.ts";
import { isValidWeddingSlug } from "../src/lib/wedding-slug.ts";
import { reunionContentSchema } from "../src/lib/reunion-content.ts";
import * as checkoutPerformance from "../src/lib/checkout-performance.ts";

const require = createRequire(import.meta.url);
const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const invitation = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const preparation = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const imageId = "local-image:cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const imagePath = `${owner}/${invitation}/dddddddd-dddd-4ddd-8ddd-dddddddddddd.jpg`;
const passSchema = { parse: (value) => value };
const cloudSchema = { parse: (value) => value, safeParse: (value) => ({ success: true, data: value }) };

function load(file, dependencies) {
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const testModule = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${compiled}\n})`, { filename: file })(
    (name) => Object.hasOwn(dependencies, name) ? dependencies[name] : require(name), testModule, testModule.exports,
  );
  return testModule.exports;
}

const snapshot = load("../src/lib/publication-snapshot.ts", {
  zod: { z },
  "./cloud-invitation": { categoryAwareCloudRowSchema: cloudSchema },
  "./reunion-content": { reunionContentSchema },
  "./atelier": { savedArtworkSchema: passSchema },
  "./invitation-images": { invitationImageOverridesSchema: passSchema },
  "./wedding-document": { weddingPresentationSchema: passSchema },
  "./wedding-draft-schema": { draftSchema: passSchema },
  "./wedding-drafts": { weddingDataSchema: passSchema },
  "./publication-allowlist": Object.fromEntries([
    "projectPublicArtwork", "projectPublicDraft", "projectPublicImages", "projectPublicPresentation", "projectPublicWedding",
  ].map((name) => [name, (value) => value])),
  "./publication-assets": { validateAssetMap, rewriteAssetReferences, assertAssetPathsMatch },
});

function harness(overrides = {}) {
  const row = {
    id: invitation, owner_id: owner, template_id: "example", title: "Wedding", updated_at: "2026-01-01T00:00:00Z",
    content: { version: 1, wedding: { gallery: [], heroImage: imageId, music: { enabled: false }, guestbook: { enabled: false, entries: [] }, sections: { guestbook: false } }, draft: {}, artwork: null, images: {} },
    theme_configuration: { music: { enabled: false } },
  };
  let captured, batch, copies = [];
  const client = {
    auth: { getUser: async () => ({ data: { user: overrides.user === null ? null : { id: overrides.user ?? owner } }, error: null }) },
    from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: overrides.row === null ? null : (overrides.row ?? row), error: null }) }) }) }) }),
  };
  const admin = {
    storage: { from: (bucket) => ({
      info: async (path) => {
        if (overrides.storageDelay) await new Promise(resolve => setTimeout(resolve, overrides.storageDelay));
        return { data: overrides.missing || (bucket === "payment-preparation-assets" && overrides.protectedMissing) ? null : { name: path },
          error: overrides.missing ? { status: 404 } : null };
      },
      copy: async (from, to, options) => {
        if (overrides.storageDelay) await new Promise(resolve => setTimeout(resolve, overrides.storageDelay));
        copies.push({ from, to, options });
        return { error: overrides.copyError ? { message: "copy failed" } : null };
      },
    }) },
    rpc: (name, args) => {
      if (name === "begin_preparation_assets") {
        batch = args;
        return Promise.resolve({ error: null });
      }
      captured = args;
      return { single: async () => overrides.conflict || overrides.finalizeError ? { data: null, error: { code: overrides.finalizeError ?? "23505" } } : {
        error: null, data: { id: preparation, user_id: owner, invitation_id: invitation, plan_key: args.p_plan_key, wedding_slug: "our-wedding",
          expires_at: "2026-12-11T04:30:00+00:00", status: "active" },
      } };
    },
  };
  let entitlementCalls = 0;
  const service = load("../src/lib/payment-preparation.ts", {
    "server-only": {}, zod: { z },
    "@/lib/supabase/server": { serverSupabase: async () => client },
    "@/lib/supabase/admin": { adminSupabase: () => admin },
    "@/lib/checkout-performance": checkoutPerformance,
    "@/lib/cloud-invitation": { categoryAwareCloudRowSchema: cloudSchema },
    "@/lib/effective-invitation": { resolveEffectiveInvitation: overrides.resolve ?? ((value) => value) },
    "@/lib/publishing-validation": { categoryPublishingError: () => "" },
    "@/lib/publication-snapshot": snapshot,
    "@/lib/payment-plans": { getPaymentPlan },
    "@/lib/wedding-slug": { isValidWeddingSlug },
    "@/lib/invitation-requirements": {
      giftPublicationError: overrides.giftError ?? (() => ""),
      validateInvitationPlan: (invitation, selectedPlan) => {
        entitlementCalls++;
        if (overrides.validate) return overrides.validate(invitation, selectedPlan);
        if (overrides.entitlement) return overrides.entitlement;
        const imageCount = (invitation.theme_configuration.galleryImages ?? invitation.content.wedding.gallery).length;
        return { status: "valid", minimumPlan: selectedPlan, imageCount };
      },
    },
  });

  return { ...service, row, get captured() { return captured; }, get batch() { return batch; }, get entitlementCalls() { return entitlementCalls; }, copies };
}

const input = { invitationId: invitation, plan: "basic", slug: "our-wedding", assetMap: { [imageId]: imagePath }, expectedUpdatedAt: "2026-01-01T00:00:00Z" };

test("profiles six-asset preparation with controlled storage latency", async () => {
  const h = harness({ storageDelay: 30 });
  const images = Array.from({ length: 6 }, (_, index) => ({
    id: `local-image:cccccccc-cccc-4ccc-8ccc-${String(index).padStart(12, "0")}`,
    path: `${owner}/${invitation}/dddddddd-dddd-4ddd-8ddd-${String(index).padStart(12, "0")}.jpg`,
  }));
  h.row.content.wedding.heroImage = images[0].id;
  h.row.content.wedding.gallery = images.map(({ id }) => ({ src: id }));
  const started = performance.now();
  const result = await h.preparePayment({ ...input, assetMap: Object.fromEntries(images.map(({ id, path }) => [id, path])) });
  const duration = performance.now() - started;
  console.log(`six-asset preparation (30ms/storage request): ${duration.toFixed(1)}ms`);
  assert.equal(result.amount, 129000);
  assert.equal(h.copies.length, 6);
  assert.ok(duration < 2000, `Local preparation should remain under two seconds: ${duration.toFixed(1)}ms`);
});

test("valid preparation saves the exact snapshot and protected asset mapping with server price", async () => {
  const h = harness();
  const result = await h.preparePayment(input);
  assert.deepEqual(result, { id: preparation, plan: "basic", amount: 129000, currency: "VND", slug: "our-wedding", expiresAt: "2026-12-11T04:30:00+00:00" });
  assert.deepEqual(h.captured.p_snapshot, { ...h.row, effective_snapshot_version: 1, gift_entitlement_version: 1, branding_entitlement_version: 1 });
  assert.equal(h.captured.p_entitlement_version, 1);
  assert.equal(h.batch.p_asset_map[imageId], `${h.batch.p_id}/${imagePath}`);
  assert.deepEqual(h.copies, [{ from: imagePath, to: `${h.batch.p_id}/${imagePath}`, options: { destinationBucket: "payment-preparation-assets" } }]);
  assert.equal(snapshot.createPublicInvitationSnapshot(h.row, input.assetMap).snapshot.content.wedding.heroImage, `storage://${imagePath}`);
});

test("bilingual publishing requires Luxury without changing Vietnamese-only checkout", async () => {
  for (const plan of ["basic", "premium"]) {
    const h = harness();
    await assert.rejects(h.preparePayment({ ...input, plan, bilingual: true }), (error) =>
      error.code === "plan_upgrade_required" && error.details.minimumPlan === "luxury"
      && error.details.upgradeReasons[0].id === "bilingualInvitation");
    assert.equal(h.batch, undefined);
    await h.preparePayment({ ...input, plan, bilingual: false });
    assert.equal(h.captured.p_plan_key, plan);
  }
  const h = harness();
  await h.preparePayment({ ...input, plan: "luxury", bilingual: true });
  assert.equal(h.captured.p_plan_key, "luxury");
});

test("incomplete gift details reject preparation before protecting assets", async () => {
  const h = harness({ giftError: () => "Thiếu thông tin quà cưới." });
  await assert.rejects(h.preparePayment(input), { code: "invalid", message: "Thiếu thông tin quà cưới." });
  assert.equal(h.batch, undefined);
  assert.equal(h.captured, undefined);
  assert.deepEqual(h.copies, []);
});

test("preparation validates and protects the same effective saved design", async () => {
  const previous = require.extensions[".ts"];
  require.extensions[".ts"] = (module, filename) => {
    const source = readFileSync(filename, "utf8");
    module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
  };
  try {
    const { getTemplate } = require("../src/lib/catalog.ts");
    const { weddingForTemplate } = require("../src/lib/wedding.ts");
    const { createInitialDraft } = require("../src/lib/draft.ts");
    const { defaultPresentation } = require("../src/lib/wedding-document.ts");
    const { resolveEffectiveInvitation } = require("../src/lib/effective-invitation.ts");
    const { validateInvitationPlan } = require("../src/lib/invitation-requirements.ts");
    const wedding = structuredClone(weddingForTemplate(getTemplate("hy-su")));
    wedding.rsvp.enabled = false;
    wedding.sections.rsvp = false;
    const draft = createInitialDraft(wedding);
    draft.rsvpEnabled = true;
    draft.visibleSections.push("rsvp");
    const row = { id: invitation, owner_id: owner, template_id: "hy-su", title: "Wedding", updated_at: input.expectedUpdatedAt,
      content: { version: 1, wedding, draft, artwork: null, images: { bride: imageId } }, theme_configuration: defaultPresentation("hy-su") };
    const h = harness({ row, resolve: resolveEffectiveInvitation, validate: validateInvitationPlan });
    await assert.rejects(h.preparePayment(input), { code: "plan_upgrade_required" });
    await h.preparePayment({ ...input, plan: "premium" });
    assert.equal(h.captured.p_snapshot.content.wedding.rsvp.enabled, true);
    assert.equal(h.captured.p_snapshot.content.wedding.sections.rsvp, true);
    assert.equal(h.captured.p_snapshot.content.images.bride, imageId);
    assert.equal(h.batch.p_asset_map[imageId], `${h.batch.p_id}/${imagePath}`);
    assert.equal(wedding.rsvp.enabled, false);
    draft.rsvpEnabled = false;
    draft.visibleSections = draft.visibleSections.filter((section) => section !== "rsvp");
    row.theme_configuration.removeBranding = true;
    await assert.rejects(h.preparePayment(input), (error) =>
      error.code === "plan_upgrade_required" && error.details.upgradeReasons.some(({ id }) => id === "brandingRemoval"));
    await h.preparePayment({ ...input, plan: "premium" });
    assert.equal(h.captured.p_snapshot.theme_configuration.removeBranding, true);
    assert.equal(h.captured.p_snapshot.branding_entitlement_version, 1);
    row.theme_configuration.removeBranding = false;
    for (const [preset, enabled, plan, amount] of [
      ["stars", false, "basic", 129000],
      ["stars", true, "premium", 249000],
      ["butterflies", true, "luxury", 349000],
      ["stars", true, "premium", 249000],
      ["stars", false, "basic", 129000],
    ]) {
      row.theme_configuration.effects.falling = { preset, enabled };
      const result = await h.preparePayment({ ...input, plan });
      assert.equal(result.plan, plan);
      assert.equal(result.amount, amount);
      assert.equal(h.captured.p_plan_key, plan);
      assert.equal(h.captured.p_snapshot.theme_configuration.effects.falling.enabled, enabled);
      if (plan !== "basic") await assert.rejects(h.preparePayment({ ...input, plan: "basic" }), { code: "plan_upgrade_required" });
    }
  } finally {
    if (previous) require.extensions[".ts"] = previous;
    else delete require.extensions[".ts"];
  }
});

test("stale saved revisions and atomic conflicts never finalize", async () => {
  const stale = harness();
  await assert.rejects(stale.preparePayment({ ...input, expectedUpdatedAt: "2026-01-02T00:00:00Z" }), { code: "stale" });
  assert.equal(stale.batch, undefined);
  const raced = harness({ finalizeError: "40001" });
  await assert.rejects(raced.preparePayment(input), { code: "stale" });
});

test("copy and verification failures never finalize a preparation", async () => {
  for (const overrides of [{ copyError: true }, { protectedMissing: true }]) {
    const h = harness(overrides);
    await assert.rejects(h.preparePayment(input), { code: "unavailable" });
    assert.equal(h.captured, undefined);
  }
});

test("duplicate requests use isolated asset batches", async () => {
  const first = harness();
  const second = harness({ conflict: true });
  await first.preparePayment(input);
  await assert.rejects(second.preparePayment(input), { code: "conflict" });
  assert.notEqual(first.batch.p_id, second.batch.p_id);
  assert.notEqual(first.copies[0].to, second.copies[0].to);
});

test("authentication and ownership failures do not reserve", async () => {
  const anonymous = harness({ user: null });
  await assert.rejects(anonymous.preparePayment(input), { code: "unauthorized" });
  const wrongOwner = harness({ user: other });
  await assert.rejects(wrongOwner.preparePayment(input), { code: "not_found" });
  assert.equal(wrongOwner.captured, undefined);
});

test("invalid, missing or foreign assets are rejected before reserving", async () => {
  const h = harness();
  await assert.rejects(h.preparePayment({ ...input, assetMap: {} }), { code: "invalid" });
  await assert.rejects(h.preparePayment({ ...input, assetMap: { [imageId]: imagePath.replace(owner, other) } }), { code: "invalid" });
  const missing = harness({ missing: true });
  await assert.rejects(missing.preparePayment(input), { code: "invalid" });
  assert.equal(missing.captured, undefined);
});

test("plan image limit counts gallery slots, including repeated sources", async () => {
  const h = harness({ entitlement: {
    status: "upgrade_required",
    details: { selectedPlan: "basic", minimumPlan: "premium", requiredAmount: 249000, imageCount: 21, upgradeReasons: [{ kind: "images", id: "image-count", minimumPlan: "premium", imageCount: 21 }] },
  } });
  h.row.theme_configuration.galleryImages = Array.from({ length: 21 }, () => ({ src: imageId }));
  await assert.rejects(h.preparePayment(input), (error) => {
    assert.equal(error.code, "plan_upgrade_required");
    assert.equal(error.details.imageCount, 21);
    assert.equal(error.details.minimumPlan, "premium");
    return true;
  });
  assert.equal(h.captured, undefined);
  assert.equal(h.batch, undefined);
  assert.equal(h.copies.length, 0);
});

test("insufficient and invalid entitlements reject before reservation or asset copying", async () => {
  const upgrade = harness({ entitlement: {
    status: "upgrade_required",
    details: { selectedPlan: "basic", minimumPlan: "premium", requiredAmount: 249000, imageCount: 0, upgradeReasons: [{ kind: "template", id: "love-letter", minimumPlan: "premium" }] },
  } });
  await assert.rejects(upgrade.preparePayment(input), { code: "plan_upgrade_required" });
  assert.deepEqual(upgrade.copies, []);
  assert.equal(upgrade.batch, undefined);
  assert.equal(upgrade.captured, undefined);

  const invalid = harness({ entitlement: { status: "invalid", imageCount: 0, issues: [{ code: "unknown_template", templateId: "unknown" }] } });
  await assert.rejects(invalid.preparePayment(input), { code: "invalid" });
  assert.deepEqual(invalid.copies, []);
  assert.equal(invalid.batch, undefined);
  assert.equal(invalid.captured, undefined);
});

test("slug and plan validation and atomic reservation conflicts are surfaced", async () => {
  const h = harness({ conflict: true });
  await assert.rejects(h.preparePayment({ ...input, slug: "admin" }), { code: "invalid" });
  await assert.rejects(h.preparePayment({ ...input, plan: "free" }), { code: "invalid" });
  await assert.rejects(h.preparePayment(input), { code: "conflict" });
});

test("the real publication schemas accept uploaded gallery images before rewriting their paths", () => {
  const previous = require.extensions[".ts"];
  require.extensions[".ts"] = (module, filename) => {
    const source = readFileSync(filename, "utf8");
    module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
  };
  try {
    const { getTemplate } = require("../src/lib/catalog.ts");
    const { weddingForTemplate } = require("../src/lib/wedding.ts");
    const { defaultPresentation } = require("../src/lib/wedding-document.ts");
    const { createPublicInvitationSnapshot } = require("../src/lib/publication-snapshot.ts");
    const template = getTemplate("dear-love");
    const wedding = weddingForTemplate(template);
    const theme = defaultPresentation("dear-love");
    theme.galleryImages = [{ id: "image-1", src: imageId, alt: "Portrait", caption: "", focalX: 50, focalY: 50, crop: "cover", aspectRatio: 0.75 }];
    const row = {
      id: invitation, owner_id: owner, template_id: "dear-love", title: "Wedding", updated_at: "2026-01-01T00:00:00Z",
      content: { version: 1, wedding, artwork: null, images: {}, draft: { brideName: "An", groomName: "Binh", date: "2026-12-11",
        headline: "Wedding", events: [{ id: "event", venue: "Hall", address: "Street" }], accent: "#abcdef", music: false, visibleSections: ["gallery"] } },
      theme_configuration: theme,
    };
    const result = createPublicInvitationSnapshot(row, input.assetMap);
    assert.equal(result.snapshot.theme_configuration.galleryImages[0].src, `storage://${imagePath}`);
    assert.deepEqual(result.assetPaths, [imagePath]);
  } finally {
    if (previous) require.extensions[".ts"] = previous;
    else delete require.extensions[".ts"];
  }
});

test("the real publication snapshot preserves the Moonlit atmosphere asset and its transform", () => {
  const previous = require.extensions[".ts"];
  require.extensions[".ts"] = (module, filename) => {
    const source = readFileSync(filename, "utf8");
    module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
  };
  try {
    const { getTemplate } = require("../src/lib/catalog.ts");
    const { weddingForTemplate } = require("../src/lib/wedding.ts");
    const { createInitialDraft } = require("../src/lib/draft.ts");
    const { defaultPresentation } = require("../src/lib/wedding-document.ts");
    const { createPublicInvitationSnapshot } = require("../src/lib/publication-snapshot.ts");
    const wedding = weddingForTemplate(getTemplate("moonlit-garden"));
    const transform = { source: imageId, scale: 1.8, fit: "cover", positionX: 0.1, positionY: -0.1 };
    const row = {
      id: invitation, owner_id: owner, template_id: "moonlit-garden", title: "Wedding", updated_at: "2026-01-01T00:00:00Z",
      content: { version: 1, wedding, artwork: null, images: { "moonlit-atmosphere": imageId, "closing-background": imageId }, draft: createInitialDraft(wedding) },
      theme_configuration: { ...defaultPresentation("moonlit-garden"), imageTransforms: { "moonlit-atmosphere": transform, "closing-background": transform } },
    };
    const publishedBeforeEdit = createPublicInvitationSnapshot({
      ...row,
      content: { ...row.content, images: {} },
      theme_configuration: { ...row.theme_configuration, imageTransforms: {} },
    }, {}).snapshot;
    const result = createPublicInvitationSnapshot(row, input.assetMap);
    assert.equal(result.snapshot.content.images["moonlit-atmosphere"], `storage://${imagePath}`);
    assert.deepEqual(result.snapshot.theme_configuration.imageTransforms["moonlit-atmosphere"], { ...transform, source: `storage://${imagePath}` });
    assert.equal(result.snapshot.content.images["closing-background"], `storage://${imagePath}`);
    assert.deepEqual(result.snapshot.theme_configuration.imageTransforms["closing-background"], { ...transform, source: `storage://${imagePath}` });
    assert.deepEqual(result.assetPaths, [imagePath]);
    assert.equal(publishedBeforeEdit.content.images["moonlit-atmosphere"], undefined);
    assert.equal(publishedBeforeEdit.theme_configuration.imageTransforms["moonlit-atmosphere"], undefined);
  } finally {
    if (previous) require.extensions[".ts"] = previous;
    else delete require.extensions[".ts"];
  }
});
