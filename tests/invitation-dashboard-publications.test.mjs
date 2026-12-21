import test from "node:test";
import assert from "node:assert/strict";
import { dashboardPublicationSchema, publicationCover, publicationState, publicationValidity } from "../src/lib/invitation-dashboard-publications.ts";

const publication = dashboardPublicationSchema.parse({
  id: "81a0aeb2-44c5-4b7d-8a91-86691d373c28",
  invitation_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  slug: "minh-ha-le-trung", bride_name: "Minh Hà", groom_name: "Lê Trung", template_id: "hy-su",
  status: "published", legacy: false, created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z", published_at: "2026-01-01T00:00:00Z", expires_at: "2099-01-01T00:00:00Z",
  entitlement: { plan: "luxury", source: "payment", status: "active", expiresAt: "2099-01-01T00:00:00Z" },
  paymentAmount: 349000,
  published_snapshot: { title: "Saved", content: { images: { cover: "storage://11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg" } }, theme_configuration: {} },
});

test("independent publication visibility requires its own confirmed payment and valid entitlement", () => {
  const now = Date.parse("2026-12-01T00:00:00Z");
  assert.equal(publicationState(publication, now).active, true);
  assert.equal(publicationState({ ...publication, paymentAmount: null }, now).active, false);
  assert.equal(publicationState({ ...publication, entitlement: { ...publication.entitlement, status: "revoked" } }, now).expired, true);
  assert.equal(publicationState({ ...publication, expires_at: "2020-01-01T00:00:00Z" }, now).expired, true);
  assert.equal(publicationState({ ...publication, status: "unpublished" }, now).active, false);
});

test("cover URL uses only the publication snapshot and includes its exact identity", () => {
  const cover = publicationCover(publication);
  assert.match(cover, /publication_id=81a0aeb2-44c5-4b7d-8a91-86691d373c28/);
  assert.match(cover, /bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb\.jpg/);
});

test("validity uses actual start and expiry, including upgraded entitlements", () => {
  const start = "2026-01-01T00:00:00Z";
  const end = "2026-04-11T00:00:00Z";
  const upgraded = { ...publication, published_at: "2025-01-01T00:00:00Z", expires_at: end,
    entitlement: { ...publication.entitlement, validFrom: start, expiresAt: end } };
  assert.equal(publicationValidity(upgraded, Date.parse("2026-03-22T00:00:00Z")).percentage, 20);
  assert.equal(publicationValidity(upgraded, Date.parse("2026-01-01T00:00:00Z")).percentage, 100);
  assert.equal(publicationValidity(upgraded, Date.parse("2027-01-01T00:00:00Z")).percentage, 0);
  assert.equal(publicationValidity({ ...upgraded, entitlement: { ...upgraded.entitlement, validFrom: "invalid" } }, Date.parse(start)).percentage, null);
  assert.equal(publicationValidity({ ...publication, expires_at: null, entitlement: null }, Date.parse(start)), null);
});
