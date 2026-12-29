import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import ts from "typescript";

process.env.NEXT_PUBLIC_CARDORA_REUNION = "local";
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:55321";
const require = createRequire(import.meta.url);
require.extensions[".ts"] = (module, filename) => {
  module._compile(ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText, filename);
};
const { templates, getTemplate } = require("../src/lib/catalog.ts");
const { defaultReunionContent, reunionDraftSchema } = require("../src/lib/reunion-content.ts");
const { defaultPresentation } = require("../src/lib/wedding-document.ts");
const { categoryAwareCloudRowSchema } = require("../src/lib/cloud-invitation.ts");
const { categoryPublishingError } = require("../src/lib/publishing-validation.ts");
const { createPublicInvitationSnapshot } = require("../src/lib/publication-snapshot.ts");
const { validateInvitationPlan } = require("../src/lib/invitation-requirements.ts");
const { freshInvitationWedding } = require("../src/lib/wedding-drafts.ts");
const { createInitialDraft } = require("../src/lib/draft.ts");

const invitation = () => ({
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", owner_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  template_id: "the-reunion", title: "Họp lớp 12A", updated_at: "2027-01-07T10:00:00.000Z",
  content: { version: 1, reunion: defaultReunionContent() }, theme_configuration: defaultPresentation("the-reunion"),
});

test("local Reunion registration, strict cloud validation and explicit local reopening need no bridal data", () => {
  const row = invitation();
  assert.equal(templates.filter((template) => template.category === "Họp lớp").length, 1);
  assert.equal(getTemplate("the-reunion").badge, "Basic");
  assert.deepEqual(categoryAwareCloudRowSchema.parse(row).content, row.content);
  assert.equal(categoryPublishingError(row), "");
  assert.equal(categoryAwareCloudRowSchema.safeParse({ ...row, template_id: "hy-su" }).success, false);
  const record = reunionDraftSchema.parse({ version: 1, id: row.id, templateSlug: "the-reunion",
    content: row.content.reunion, title: row.title, themeVariant: "school" });
  assert.deepEqual(reunionDraftSchema.parse(JSON.parse(JSON.stringify(record))), record);
});

test("all Reunion fields and independent locations survive publication snapshots exactly", () => {
  const row = invitation(), content = row.content.reunion;
  content.className = "12A đặc biệt"; content.schoolName = "Trường xưa";
  content.academicYears = "2004–2007"; content.organizerName = "Ban liên lạc"; content.organizerContact = "Liên hệ ban tổ chức";
  content.locations.push({ ...content.locations[0], id: "reception", name: "Nhà hàng", address: "Hà Nội" });
  row.theme_configuration.themeVariant = "school";
  const result = createPublicInvitationSnapshot(row, {}, { independentPublication: true });
  assert.deepEqual(result.snapshot.content.reunion, content);
  assert.equal(result.snapshot.theme_configuration.themeVariant, "school");
  assert.equal(result.snapshot.theme_configuration.brandingPolicyVersion, 1);
  assert.deepEqual(result.assetPaths, []);
});

test("Reunion managed images require exact owner-scoped protected assets", () => {
  const row = invitation(), key = "local-image:cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const path = `${row.owner_id}/${row.id}/dddddddd-dddd-4ddd-8ddd-dddddddddddd.webp`;
  row.content.reunion.cover.src = key;
  assert.throws(() => createPublicInvitationSnapshot(row, {}), /missing/i);
  const result = createPublicInvitationSnapshot(row, { [key]: path });
  assert.equal(result.snapshot.content.reunion.cover.src, `storage://${path}`);
  assert.deepEqual(result.assetPaths, [path]);
  assert.throws(() => createPublicInvitationSnapshot(row, { [key]: path.replace(row.owner_id, row.id) }), /belong/i);
});

test("Reunion defaults fit Basic without premium guest features and exceeding image limits is rejected", () => {
  const row = invitation();
  assert.equal(validateInvitationPlan(row, "basic").status, "valid");
  for (const modify of [
    (theme) => { theme.liveWishes.enabled = true; },
    (theme) => { theme.liveWishes.guestbookEnabled = true; },
    (theme) => { theme.effects.guestbook = true; },
    (theme) => { theme.rsvpCeremonySelectionEnabled = true; },
    (theme) => { theme.music.enabled = true; },
  ]) {
    const edited = structuredClone(row); modify(edited.theme_configuration);
    assert.equal(validateInvitationPlan(edited, "basic").status, "invalid");
  }
  row.content.reunion.gallery = Array.from({ length: 20 }, (_, index) => ({ ...row.content.reunion.cover, id: `image-${index}` }));
  assert.equal(validateInvitationPlan(row, "basic").status, "upgrade_required");
});

test("wedding cloud snapshots retain their original projection and public rendering shape", () => {
  const wedding = freshInvitationWedding(getTemplate("hy-su"));
  const row = { ...invitation(), template_id: "hy-su", content: { version: 1, wedding,
    draft: createInitialDraft(wedding), artwork: null, images: {} }, theme_configuration: defaultPresentation("hy-su") };
  assert.equal(categoryAwareCloudRowSchema.safeParse(row).success, true);
  const result = createPublicInvitationSnapshot(row, {}, { independentPublication: true });
  assert.ok("wedding" in result.snapshot.content);
  assert.equal(result.snapshot.content.wedding.couple.bride.name, wedding.couple.bride.name);
  assert.equal(result.snapshot.content.draft.groomName, row.content.draft.groomName);
  const legacy = createPublicInvitationSnapshot(row, {});
  assert.equal(legacy.snapshot.content.wedding.guestbook.enabled, false);
  assert.equal(legacy.snapshot.content.wedding.sections.guestbook, false);
  assert.deepEqual(legacy.snapshot.content.wedding.guestbook.entries, []);
});
