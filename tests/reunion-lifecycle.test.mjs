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
const { defaultReunionContent, reunionDraftSchema, reunionContentSchema, reunionImages, updateReunionImage } = require("../src/lib/reunion-content.ts");
const { defaultPresentation } = require("../src/lib/wedding-document.ts");
const { categoryAwareCloudRowSchema } = require("../src/lib/cloud-invitation.ts");
const { categoryPublishingError } = require("../src/lib/publishing-validation.ts");
const { createPublicInvitationSnapshot } = require("../src/lib/publication-snapshot.ts");
const { validateInvitationPlan } = require("../src/lib/invitation-requirements.ts");
const { freshInvitationWedding } = require("../src/lib/wedding-drafts.ts");
const { createInitialDraft } = require("../src/lib/draft.ts");
const { defaultMusicSettings } = require("../src/lib/wedding-audio.ts");
const { templateDefaultMusic } = require("../src/config/music-library.ts");
const { immediateReunionMap, resolveReunionMap } = require("../src/lib/reunion-maps.ts");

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

test("Reunion maps derive standard destinations, preserve per-venue settings and remain Basic", () => {
  const row = invitation(), original = row.content.reunion.locations[0];
  for (const mapsUrl of [
    "", "https://www.google.com/maps?q=21.03,105.85",
    "https://www.google.com/maps/place/School/data=!3d21.03!4d105.85",
    "https://www.google.com/maps/dir/?api=1&destination=School",
    "https://www.google.com/maps/embed?pb=test",
  ]) {
    const location = { ...original, mapsUrl };
    const map = immediateReunionMap(location);
    assert.ok(map.embedUrl);
    assert.equal(map.mapSource, mapsUrl || original.address);
    row.content.reunion.locations.push({ ...location, ...map, id: crypto.randomUUID() });
  }
  const record = reunionDraftSchema.parse({ version: 1, id: row.id, templateSlug: "the-reunion", title: row.title, content: row.content.reunion });
  assert.deepEqual(reunionDraftSchema.parse(JSON.parse(JSON.stringify(record))).content.locations, row.content.reunion.locations);
  assert.deepEqual(categoryAwareCloudRowSchema.parse(row).content.reunion.locations, row.content.reunion.locations);
  const published = createPublicInvitationSnapshot(row, {}, { independentPublication: true });
  assert.deepEqual(published.snapshot.content.reunion.locations, row.content.reunion.locations);
  assert.deepEqual(createPublicInvitationSnapshot(JSON.parse(JSON.stringify(row)), {}, { independentPublication: true }), published);
  assert.equal(validateInvitationPlan(row, "basic").status, "valid");
  assert.throws(() => immediateReunionMap({ ...original, mapsUrl: "https://evil.test/maps" }), /không hợp lệ/);
  assert.equal(reunionContentSchema.safeParse({ ...row.content.reunion, locations: [{ ...original, embedUrl: "https://evil.test/embed" }] }).success, false);
  const saved = { ...original, ...immediateReunionMap(original) };
  assert.notEqual(immediateReunionMap({ ...saved, address: "Đà Nẵng" }).embedUrl, saved.embedUrl);
});

test("Reunion shortened links reuse the API resolver and validate its result", async () => {
  const originalFetch = globalThis.fetch;
  const location = { ...invitation().content.reunion.locations[0], mapsUrl: "https://maps.app.goo.gl/School" };
  const map = { embedUrl: "https://maps.google.com/maps?q=School&output=embed", resolvedMapsUrl: "https://www.google.com/maps?q=School" };
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(url, "/api/maps/resolve");
      assert.deepEqual(JSON.parse(options.body), { url: location.mapsUrl });
      return Response.json(map);
    };
    assert.equal(immediateReunionMap(location), null);
    const resolved = await resolveReunionMap(location, new AbortController().signal);
    assert.deepEqual(resolved, { ...map, mapSource: location.mapsUrl });
    assert.deepEqual(immediateReunionMap({ ...location, ...resolved }), resolved);
    globalThis.fetch = async () => Response.json({ ...map, embedUrl: "https://evil.test/embed" });
    await assert.rejects(resolveReunionMap(location, new AbortController().signal), /Không thể tải bản đồ/);
    globalThis.fetch = async () => Response.json({ error: "failed" }, { status: 400 });
    await assert.rejects(resolveReunionMap(location, new AbortController().signal), /Không thể tải bản đồ/);
  } finally { globalThis.fetch = originalFetch; }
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

test("every Reunion photo and crop survives draft, cloud save and repeated publication on Basic", () => {
  const row = invitation(), keys = {}, scales = {};
  for (const [index, image] of reunionImages(row.content.reunion).entries()) {
    const asset = `${(index + 1).toString(16).padStart(8, "0")}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`;
    const key = `local-image:${asset}`, path = `${row.owner_id}/${row.id}/${asset}.webp`;
    keys[key] = path;
    scales[image.id] = 1.5 + index * .05;
    row.content.reunion = updateReunionImage(row.content.reunion, image.id, (photo) => ({
      ...photo, src: key, transform: { scale: scales[image.id], positionX: .15, positionY: -.1, fit: "cover", source: key },
    }));
  }
  assert.equal(validateInvitationPlan(row, "basic").status, "valid", "Fixed section photos must not introduce a Basic upgrade.");
  const record = reunionDraftSchema.parse({ version: 1, id: row.id, templateSlug: "the-reunion", title: row.title, content: row.content.reunion });
  assert.deepEqual(reunionDraftSchema.parse(JSON.parse(JSON.stringify(record))).content, row.content.reunion);
  assert.deepEqual(categoryAwareCloudRowSchema.parse(row).content.reunion, row.content.reunion);
  const published = createPublicInvitationSnapshot(row, keys, { independentPublication: true });
  assert.equal(published.assetPaths.length, reunionImages(row.content.reunion).length);
  for (const photo of reunionImages(published.snapshot.content.reunion)) {
    assert.match(photo.src, /^storage:\/\//);
    assert.equal(photo.transform.source, photo.src);
    assert.equal(photo.transform.scale, scales[photo.id]);
  }
  const republished = createPublicInvitationSnapshot(JSON.parse(JSON.stringify(row)), keys, { independentPublication: true });
  assert.deepEqual(republished, published);
  assert.throws(() => createPublicInvitationSnapshot(row, {}), /missing/i);
  const photo = reunionImages(row.content.reunion)[3];
  row.content.reunion = updateReunionImage(row.content.reunion, photo.id, (image) => ({ ...image, src: photo.defaultSrc, transform: undefined }));
  delete keys[photo.src];
  assert.equal(createPublicInvitationSnapshot(row, keys).assetPaths.length, published.assetPaths.length - 1);
});

test("published Reunion hydration validates all independent photo and transform references", () => {
  const loaded = { exports: {} };
  const source = ts.transpileModule(readFileSync("src/lib/public-invitation-sharing.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mockRequire = (name) => {
    if (name === "server-only" || name === "@/lib/supabase/server") return {};
    if (name === "next/cache") return { io: async () => {} };
    if (name.startsWith("@/lib/")) return require(`../src/lib/${name.slice(6)}.ts`);
    return require(name);
  };
  new Function("require", "module", "exports", source)(mockRequire, loaded, loaded.exports);
  const row = invitation(), key = "local-image:cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const path = `${row.owner_id}/${row.id}/dddddddd-dddd-4ddd-8ddd-dddddddddddd.webp`;
  for (const image of reunionImages(row.content.reunion)) row.content.reunion = updateReunionImage(row.content.reunion, image.id, (photo) => ({
    ...photo, src: key, transform: { scale: 1.7, fit: "cover", positionX: .1, positionY: -.1, source: key },
  }));
  const { snapshot } = createPublicInvitationSnapshot(row, { [key]: path });
  const publication = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const hydrated = loaded.exports.snapshotSchema.parse(loaded.exports.hydrateSnapshot(snapshot, publication));
  for (const image of reunionImages(hydrated.content.reunion)) {
    assert.equal(image.src, `/api/public-invitation-asset?${new URLSearchParams({ path, publication_id: publication })}`);
    assert.equal(image.transform.source, image.src);
  }
});

test("legacy Reunion images retain defaults; new slot settings are strictly validated", () => {
  const original = defaultReunionContent();
  assert.equal(original.photos, undefined);
  assert.equal(reunionImages(reunionContentSchema.parse(original)).length, 11);
  const noCover = { ...original, cover: undefined };
  assert.equal(updateReunionImage(noCover, "hero", (image) => ({ ...image, src: "/images/couple.jpg" })).cover.src, "/images/couple.jpg");
  assert.throws(() => updateReunionImage(original, "gallery:deleted", (image) => image), /không còn/);
  for (const change of [
    { photos: { unknown: original.cover } },
    { photos: { letter: { ...original.cover, src: "https://example.com/untrusted.jpg" } } },
    { photos: { letter: { ...original.cover, transform: { scale: 4, fit: "cover", positionX: 0, positionY: 0 } } } },
    { photos: { letter: { ...original.cover, transform: { scale: 1, fit: "cover", positionX: 0, positionY: 0, source: "https://example.com/untrusted.jpg" } } } },
  ]) assert.equal(reunionContentSchema.safeParse({ ...original, ...change }).success, false);
});

test("Reunion defaults fit Basic without premium guest features and exceeding image limits is rejected", () => {
  const row = invitation();
  assert.deepEqual(row.theme_configuration.music, { ...defaultMusicSettings, enabled: true,
    trackId: templateDefaultMusic["the-reunion"], start: "automatic" });
  assert.equal(validateInvitationPlan(row, "basic").status, "valid");
  for (const modify of [
    (theme) => { theme.liveWishes.enabled = true; },
    (theme) => { theme.liveWishes.guestbookEnabled = true; },
    (theme) => { theme.effects.guestbook = true; },
    (theme) => { theme.rsvpCeremonySelectionEnabled = true; },
  ]) {
    const edited = structuredClone(row); modify(edited.theme_configuration);
    assert.equal(validateInvitationPlan(edited, "basic").status, "invalid");
  }
  row.content.reunion.gallery = Array.from({ length: 20 }, (_, index) => ({ ...row.content.reunion.cover, id: `image-${index}` }));
  assert.equal(validateInvitationPlan(row, "basic").status, "upgrade_required");
});

test("Reunion music choices survive local drafts and publication without default replacement", () => {
  for (const music of [
    defaultMusicSettings,
    { ...defaultMusicSettings, enabled: false, trackId: "demo:ngay-chung-doi", volume: .4 },
    { ...defaultMusicSettings, enabled: true, trackId: "demo:ngay-chung-doi", volume: .35, start: "manual" },
    defaultPresentation("the-reunion").music,
  ]) {
    const row = invitation();
    row.theme_configuration.music = music;
    const saved = reunionDraftSchema.parse({ version: 1, id: row.id, templateSlug: "the-reunion",
      content: row.content.reunion, title: row.title, music });
    assert.deepEqual(reunionDraftSchema.parse(JSON.parse(JSON.stringify(saved))).music, music);
    assert.deepEqual(createPublicInvitationSnapshot(row, {}).snapshot.theme_configuration.music, music);
    assert.equal(validateInvitationPlan(row, "basic").status, "valid");
  }
  const legacy = reunionDraftSchema.parse({ version: 1, id: invitation().id, templateSlug: "the-reunion",
    content: defaultReunionContent(), title: "Họp lớp" });
  assert.equal(legacy.music, undefined);
});

test("Reunion custom audio requires an exact protected audio asset and survives projection", () => {
  const row = invitation(), key = "local:cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const path = `${row.owner_id}/${row.id}/dddddddd-dddd-4ddd-8ddd-dddddddddddd.mp3`;
  row.theme_configuration.music.trackId = key;
  assert.throws(() => createPublicInvitationSnapshot(row, {}), /âm thanh/);
  assert.throws(() => createPublicInvitationSnapshot(row, { [key]: path.replace(".mp3", ".webp") }), /âm thanh/);
  const result = createPublicInvitationSnapshot(row, { [key]: path });
  assert.equal(result.snapshot.theme_configuration.music.trackId, `storage://${path}`);
  assert.deepEqual(result.assetPaths, [path]);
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
