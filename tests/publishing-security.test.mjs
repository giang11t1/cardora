import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { projectPublicArtwork, projectPublicDraft, projectPublicImages, projectPublicPresentation, projectPublicWedding } from "../src/lib/publication-allowlist.ts";
import { assertAssetPathsMatch, rewriteAssetReferences, validateAssetMap } from "../src/lib/publication-assets.ts";

const hardening = await readFile(new URL("../supabase/migrations/20261209060000_harden_wedding_publishing.sql", import.meta.url), "utf8");
const reader = await readFile(new URL("../supabase/migrations/20261209050000_public_wedding_publication.sql", import.meta.url), "utf8");
const foundation = await readFile(new URL("../supabase/migrations/20261209000000_invitations_foundation.sql", import.meta.url), "utf8");
const api = await readFile(new URL("../src/app/api/invitations/[invitationId]/publish/route.ts", import.meta.url), "utf8");

const ownerA = "11111111-1111-4111-8111-111111111111";
const ownerB = "22222222-2222-4222-8222-222222222222";
const invitationA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const invitationB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const imagePathA = `${ownerA}/${invitationA}/cccccccc-cccc-4ccc-8ccc-cccccccccccc.jpg`;
const imagePathB = `${ownerB}/${invitationB}/dddddddd-dddd-4ddd-8ddd-dddddddddddd.jpg`;

test("public snapshots use the wedding allowlist, disable guest flows, and preserve wedding gift QR data", () => {
  const wedding = projectPublicWedding({
    id: invitationA, couple: { bride: { name: "A", fullName: "A B", introduction: "Hi", photo: imagePathA, privateNotes: "internal note", email: "guest@example.test" }, groom: {}, private_notes: "internal note" },
    events: [], loveStory: [], gallery: [], theme: {}, music: {}, rsvp: { enabled: true }, guestbook: { enabled: true, entries: [{ id: "g", name: "Guest", message: "guest@example.test" }] },
    gift: { enabled: true, qrPayload: "bank-transfer-public-qr", recipients: { bride: { accountNumber: "123", qrImage: imagePathA, private_note: "internal note" } } },
    sections: { hero: true, rsvp: true, guestbook: true }, private_notes: "internal note", guest_list: [{ email: "guest@example.test" }], auth_data: { refreshToken: "secret" },
  }, "public-random-id");
  const draft = projectPublicDraft({ brideName: "A", groomName: "B", visibleSections: ["hero", "rsvp", "guestbook"], internal_note: "internal note", guests: ["guest@example.test"] });
  const artwork = projectPublicArtwork({ version: 1, background: "#ffffff", photo: "/images/couple.jpg", layers: [{ id: "title", text: "A & B", privateNote: "internal note" }], private_notes: "internal note" });
  const images = projectPublicImages({ bride: imagePathA, private_note: "/images/couple.jpg" });
  const presentation = projectPublicPresentation({ version: 1, sections: { hero: {}, guestbook: {}, private_notes: "internal note" }, effects: { guestbook: true, private_note: "internal note" }, liveWishes: { enabled: true, guestbookEnabled: true, allowSubmissions: true, privateNote: "internal note" }, textFields: { "closing.message": "Welcome", private_note: "internal note" }, private_notes: "internal note" });
  const snapshot = { wedding, draft, artwork, images, presentation };
  assert.equal(wedding.gift.qrPayload, "bank-transfer-public-qr");
  assert.equal(wedding.gift.recipients.bride.qrImage, imagePathA);
  assert.equal(wedding.rsvp.enabled, true);
  assert.deepEqual(wedding.guestbook, { enabled: false, entries: [] });
  assert.equal(wedding.sections.rsvp, true);
  assert.equal(wedding.sections.guestbook, false);
  assert.deepEqual(draft.visibleSections, ["hero", "rsvp"]);
  assert.equal(images.private_note, undefined);
  assert.equal(artwork.private_notes, undefined);
  assert.equal(presentation.effects.guestbook, false);
  assert.equal(presentation.liveWishes.allowSubmissions, false);
  const serialized = JSON.stringify(snapshot);
  for (const secret of ["internal note", "guest@example.test", "refreshToken", "private_notes", "guest_list", "auth_data"]) {
    assert.equal(serialized.includes(secret), false, `public snapshot leaked ${secret}`);
  }
  assert.equal(serialized.includes(imagePathA), true);
});

test("independent publication snapshots preserve only configured guestbook features and never source entries", () => {
  const wedding = projectPublicWedding({
    couple: { bride: {}, groom: {} }, events: [], loveStory: [], gallery: [], theme: {}, music: {},
    rsvp: { enabled: true, maxGuests: 4, deadline: "2027-01-01T00:00:00Z" },
    guestbook: { enabled: true, entries: [{ id: "private", name: "Private", message: "Must not publish" }] },
    gift: {}, sections: { rsvp: true, guestbook: true },
  }, "publication-a", true);
  const presentation = projectPublicPresentation({
    effects: { guestbook: true },
    liveWishes: { guestbookEnabled: true, enabled: true, allowSubmissions: true },
  }, true);
  assert.deepEqual(wedding.guestbook, { enabled: true, entries: [] });
  assert.equal(wedding.sections.guestbook, true);
  assert.equal(presentation.effects.guestbook, true);
  assert.deepEqual(presentation.liveWishes, { guestbookEnabled: true, enabled: true, allowSubmissions: true });
  assert.equal(JSON.stringify({ wedding, presentation }).includes("Must not publish"), false);
});

test("public projections preserve explicit RSVP ceremony settings without inventing legacy defaults", () => {
  const source = { couple: { bride: {}, groom: {} }, rsvp: { enabled: true, maxGuests: 4, deadline: "2099-01-01T00:00:00Z", ceremonySelectionEnabled: true } };
  assert.equal(projectPublicWedding(source, "id", true).rsvp.ceremonySelectionEnabled, true);
  assert.equal(projectPublicWedding(source, "id", false).rsvp.ceremonySelectionEnabled, undefined);
  assert.equal(projectPublicWedding({ ...source, rsvp: { enabled: true } }, "id", true).rsvp.ceremonySelectionEnabled, undefined);
  assert.equal(projectPublicPresentation({ rsvpCeremonySelectionEnabled: false }, true).rsvpCeremonySelectionEnabled, false);
  assert.equal(projectPublicPresentation({ rsvpCeremonySelectionEnabled: true }, true).rsvpCeremonySelectionEnabled, true);
  assert.equal(projectPublicPresentation({ textFields: { "rsvp:deadline": "2099-01-01T00:00:00Z" } }, true).textFields["rsvp:deadline"], "2099-01-01T00:00:00Z");
});
test("Account A cannot map Account B's invitation asset into a publication", () => {
  assert.throws(() => validateAssetMap({ "local-image:eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee": imagePathB }, ownerA, invitationA));
  assert.throws(() => validateAssetMap({ "local-image:eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee": imagePathA }, ownerA, invitationB));
  assert.deepEqual(validateAssetMap({ "local-image:eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee": imagePathA }, ownerA, invitationA), [imagePathA]);
});

test("snapshot and asset mapping reject missing, excess, malformed, and foreign references", () => {
  assert.throws(() => rewriteAssetReferences("local-image:eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", {}, new Set()), /missing/i);
  assert.throws(() => assertAssetPathsMatch([imagePathA], []), /exactly match/i);
  assert.throws(() => assertAssetPathsMatch([imagePathA], [imagePathA, imagePathB]), /exactly match/i);
  assert.throws(() => rewriteAssetReferences(`https://example.supabase.co/storage/v1/object/sign/invitation-assets/${imagePathB}?token=x`, {}, new Set()), /signed or public storage URLs/);
  assert.throws(() => validateAssetMap({ private_notes: imagePathA }, ownerA, invitationA));
});

test("Moonlit atmosphere image and crop survive public projection without widening the allowlist", () => {
  const image = `storage://${imagePathA}`;
  const transform = { source: image, scale: 1.8, fit: "cover", positionX: 0.1, positionY: -0.2 };
  assert.deepEqual(projectPublicImages({ "moonlit-atmosphere": image, "moonlit-private": image }), { "moonlit-atmosphere": image });
  assert.deepEqual(projectPublicPresentation({ imageTransforms: { "moonlit-atmosphere": { ...transform, privateNote: "private" }, "moonlit-private": transform } }).imageTransforms, { "moonlit-atmosphere": transform });
  const used = new Set();
  const rewritten = rewriteAssetReferences({ images: { "moonlit-atmosphere": "local-image:eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee" } }, { "local-image:eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee": imagePathA }, used);
  assert.equal(rewritten.images["moonlit-atmosphere"], image);
  assertAssetPathsMatch(used, [imagePathA]);
});

test("publishing RPC is service-role only and direct publication-column updates are revoked", () => {
  assert.match(hardening, /grant execute on function public\.publish_wedding_invitation\(uuid,uuid,text,jsonb,text\[\]\) to service_role/i);
  assert.match(hardening, /revoke all on function public\.publish_wedding_invitation\(uuid,uuid,text,jsonb,text\[\]\) from public, anon, authenticated/i);
  assert.match(hardening, /auth\.role\(\).*service_role/s);
  assert.match(hardening, /revoke insert, update on public\.invitations from authenticated/i);
  assert.doesNotMatch(hardening, /grant update\s*\([^)]*(?:status|wedding_slug|published_at|published_snapshot)/is);
  assert.match(api, /process\.env\.NODE_ENV === "development" && process\.env\.CARDORA_DEV_PUBLISH_ENABLED === "true"/);
  assert.match(api, /\.eq\("id", id\.data\)\.eq\("owner_id", user\.id\)/);
  assert.match(hardening, /where i\.id = target_id and i\.owner_id = target_owner/i);
  assert.doesNotMatch(api, /NEXT_PUBLIC_CARDORA_DEV_PUBLISH/);
});

test("anonymous invitation reads are publication-only and published assets are exact, owner-bound references", () => {
  assert.match(reader, /where wedding_slug = candidate and status = 'published' and published_at is not null and published_snapshot is not null/i);
  assert.match(hardening, /grant execute on function public\.is_published_invitation_asset\(text\) to anon, authenticated/i);
  assert.match(hardening, /for select to anon, authenticated using/i);
  assert.match(hardening, /a\.object_name = \$1/i);
  assert.match(hardening, /a\.owner_id::text = split_part\(\$1, '\/', 1\)/i);
  assert.match(hardening, /a\.invitation_id::text = split_part\(\$1, '\/', 2\)/i);
  assert.match(foundation, /revoke all on public\.invitations from public, anon, authenticated/i);
  assert.match(foundation, /grant select, insert, update, delete on public\.invitations to authenticated/i);
  assert.doesNotMatch(hardening, /published_snapshot::text.*(?:strpos|like)/i);
});

test("unpublished assets cannot receive new signed URLs for either role", () => {
  assert.match(hardening, /grant execute on function public\.is_published_invitation_asset\(text\) to anon, authenticated/i);
  assert.match(hardening, /for select to anon, authenticated using/i);
  assert.match(hardening, /and i\.status = 'published' and i\.published_at is not null and i\.published_snapshot is not null/i);
  assert.match(hardening, /if changed then delete from public\.invitation_published_assets where invitation_id = target_id/i);
});

test("unpublishing removes asset authorization, while existing draft CRUD grants remain", () => {
  assert.match(hardening, /if changed then delete from public\.invitation_published_assets where invitation_id = target_id/i);
  assert.match(hardening, /i\.status = 'published' and i\.published_at is not null and i\.published_snapshot is not null/i);
  assert.match(hardening, /grant insert \(id, owner_id, template_id, title, content, theme_configuration, thumbnail, local_draft_id\)/i);
  assert.match(hardening, /grant update \(template_id, title, content, theme_configuration, thumbnail\)/i);
  assert.match(foundation, /grant select, insert, update, delete on public\.invitations to authenticated/i);
  assert.match(foundation, /Owners can read invitations/i);
  assert.match(foundation, /Owners can create invitations/i);
  assert.match(foundation, /Owners can delete invitations/i);
});
