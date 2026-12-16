import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import ts from "typescript";

const require = createRequire(import.meta.url);
require.extensions[".ts"] = (module, filename) => {
  const source = readFileSync(filename, "utf8");
  module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
};
const { getTemplate } = require("../src/lib/catalog.ts");
const { weddingForTemplate } = require("../src/lib/wedding.ts");
const { createInitialDraft, applyDraft } = require("../src/lib/draft.ts");
const { defaultPresentation } = require("../src/lib/wedding-document.ts");
const { resolveEffectiveInvitation } = require("../src/lib/effective-invitation.ts");
const { extractInvitationRequirements, validateInvitationPlan } = require("../src/lib/invitation-requirements.ts");
const { createPublicInvitationSnapshot } = require("../src/lib/publication-snapshot.ts");
const { freshInvitationWedding, createWeddingDraft } = require("../src/lib/wedding-drafts.ts");

const owner = "11111111-1111-4111-8111-111111111111";
const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const image = "local-image:cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const path = `${owner}/${id}/dddddddd-dddd-4ddd-8ddd-dddddddddddd.jpg`;
function row() {
  const wedding = structuredClone(weddingForTemplate(getTemplate("hy-su")));
  return { id, owner_id: owner, template_id: "hy-su", title: "Thiệp", updated_at: "2026-01-01T00:00:00Z",
    content: { version: 1, wedding, draft: createInitialDraft(wedding), artwork: null, images: {} },
    theme_configuration: defaultPresentation("hy-su") };
}
function compare(source, expected) {
  const effective = resolveEffectiveInvitation(source);
  const editor = extractInvitationRequirements({ ...source, content: { ...source.content, wedding: applyDraft(source.content.wedding, source.content.draft) } });
  const server = extractInvitationRequirements(effective);
  assert.equal(server.minimumPlan, expected);
  assert.deepEqual(server, editor);
  assert.equal(validateInvitationPlan(effective, expected).status, "valid");
  return effective;
}

test("fresh Basic defaults and explicit RSVP choices agree in editor and server for both base types", () => {
  for (const slug of ["hy-su", "dear-love", "just-married"]) {
    const template = getTemplate(slug);
    const fresh = freshInvitationWedding(template);
    const saved = createWeddingDraft(template, { getItem: () => null, setItem: () => {} }, id, "2026-01-01T00:00:00Z");
    for (const wedding of [weddingForTemplate(template), saved.wedding]) {
      const draft = createInitialDraft(fresh);
      const source = { template_id: slug, content: { wedding, draft }, theme_configuration: defaultPresentation(slug) };
      assert.equal(draft.rsvpEnabled, false);
      assert.equal(extractInvitationRequirements(resolveEffectiveInvitation(source)).minimumPlan, "basic", slug);
      draft.rsvpEnabled = true;
      draft.visibleSections.push("rsvp");
      assert.equal(validateInvitationPlan(resolveEffectiveInvitation(source), "basic").status, "upgrade_required", slug);
      draft.rsvpEnabled = false;
      draft.visibleSections = draft.visibleSections.filter((section) => section !== "rsvp");
      assert.equal(validateInvitationPlan(resolveEffectiveInvitation(source), "basic").status, "valid", slug);
    }
  }
});

test("branding setting survives effective resolution and public snapshot projection", () => {
  const source = row();
  source.content.wedding = freshInvitationWedding(getTemplate("hy-su"));
  source.content.draft = createInitialDraft(source.content.wedding);
  source.theme_configuration.removeBranding = true;
  const effective = resolveEffectiveInvitation(source);
  assert.equal(validateInvitationPlan(effective, "basic").status, "upgrade_required");
  assert.equal(validateInvitationPlan(effective, "premium").status, "valid");
  const snapshot = createPublicInvitationSnapshot(effective, {}).snapshot;
  assert.deepEqual(Object.keys(snapshot).sort(), ["content", "theme_configuration", "title", "version"]);
  assert.equal(snapshot.theme_configuration.brandingPolicyVersion, 1);
  assert.equal(snapshot.theme_configuration.removeBranding, true);
  source.theme_configuration.removeBranding = false;
  assert.equal(snapshot.theme_configuration.removeBranding, true);
  assert.equal(validateInvitationPlan(resolveEffectiveInvitation(source), "basic").status, "valid");
  assert.equal(createPublicInvitationSnapshot(effective, {}, { legacyBranding: true }).snapshot.theme_configuration.brandingPolicyVersion, undefined);
});

test("saved RSVP changes and effects match editor requirements without modifying the base", () => {
  const source = row();
  source.content.draft.visibleSections = source.content.draft.visibleSections.filter((name) => name !== "rsvp");
  compare(source, "basic");
  assert.equal(source.content.wedding.sections.rsvp, true);
  source.content.draft.visibleSections.push("rsvp");
  compare(source, "premium");
  source.theme_configuration.effects.falling = { enabled: true, preset: "butterflies", density: "medium", speed: "slow", size: 1, opacity: 0.8, loop: true };
  compare(source, "luxury");
  source.theme_configuration.effects.falling.enabled = false;
  compare(source, "premium");
  source.content.draft.visibleSections = source.content.draft.visibleSections.filter((name) => name !== "rsvp");
  compare(source, "basic");
});

test("RSVP can be enabled on an initially disabled invitation without changing legacy snapshots", () => {
  const source = row();
  source.content.wedding.rsvp.enabled = false;
  source.content.wedding.sections.rsvp = false;
  delete source.content.draft.rsvpEnabled;
  source.content.draft.visibleSections = source.content.draft.visibleSections.filter((name) => name !== "rsvp");
  compare(source, "basic");
  source.content.draft.visibleSections.push("rsvp");
  assert.equal(resolveEffectiveInvitation(source).content.wedding.rsvp.enabled, false);
  source.content.draft.rsvpEnabled = true;
  const enabled = compare(source, "premium");
  assert.equal(enabled.content.wedding.rsvp.enabled, true);
  const snapshot = createPublicInvitationSnapshot(enabled, {}).snapshot;
  assert.equal(snapshot.content.draft.rsvpEnabled, true);
  source.content.draft.rsvpEnabled = false;
  source.content.draft.visibleSections = source.content.draft.visibleSections.filter((name) => name !== "rsvp");
  compare(source, "basic");
});

test("replacement assets and saved date are protected in the same effective snapshot", () => {
  const source = row();
  source.content.draft.date = "2028-01-15";
  source.content.images.bride = image;
  const effective = compare(source, "premium");
  const requirements = extractInvitationRequirements(effective);
  assert.equal(requirements.requirements.imageCount, source.content.wedding.gallery.length + 1);
  const { snapshot, assetPaths } = createPublicInvitationSnapshot(effective, { [image]: path });
  assert.deepEqual(assetPaths, [path]);
  assert.equal(snapshot.content.images.bride, `storage://${path}`);
  assert.equal(snapshot.content.wedding.couple.date.slice(0, 10), "2028-01-15");
  assert.deepEqual(applyDraft(effective.content.wedding, effective.content.draft), effective.content.wedding);
  assert.notEqual(source.content.wedding.couple.date.slice(0, 10), "2028-01-15");
});

test("public snapshots cannot expose implicit demo gift content", () => {
  const source = row();
  source.content.wedding.gift.qrPayload = "demo-only";
  const { snapshot } = createPublicInvitationSnapshot(resolveEffectiveInvitation(source), {});
  assert.equal(snapshot.content.wedding.gift.demo, false);
  assert.equal(snapshot.content.wedding.gift.enabled, false);
  assert.equal(snapshot.content.wedding.gift.qrPayload, "");
  assert.equal(source.content.wedding.gift.demo, true);
});
