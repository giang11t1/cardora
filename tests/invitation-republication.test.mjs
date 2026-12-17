import test from "node:test";
import assert from "node:assert/strict";
import { editorPublicationLabel, republicationRequestSchema } from "../src/lib/invitation-publication.ts";

const state = {
  status: "published", draftRevision: "2026-12-17T00:00:00Z", publishedRevision: "2026-12-17T00:00:00Z",
  expired: false,
};
test("editor states distinguish initial publish, clean, dirty, publishing and expired", () => {
  assert.equal(editorPublicationLabel(null, false, false), "Xuất bản");
  assert.equal(editorPublicationLabel({ ...state, status: "draft" }, false, false), "Xuất bản");
  assert.equal(editorPublicationLabel(state, false, false), "Xem thiệp cưới");
  assert.equal(editorPublicationLabel(state, true, false), "Xuất bản lại");
  assert.equal(editorPublicationLabel({ ...state, draftRevision: "newer" }, false, false), "Xuất bản lại");
  assert.equal(editorPublicationLabel({ ...state, publishedRevision: null }, false, false), "Xuất bản lại");
  assert.equal(editorPublicationLabel(state, true, true), "Đang xuất bản...");
  assert.equal(editorPublicationLabel({ ...state, expired: true }, true, false), "Thiệp mời đã hết thời hạn hiển thị");
});
test("republication only accepts a valid slug, exact saved revision and asset map", () => {
  const request = { slug: "our-wedding", assetMap: {}, expectedUpdatedAt: "2026-12-17T00:00:00.123456+00:00" };
  assert.equal(republicationRequestSchema.safeParse(request).success, true);
  for (const slug of ["api", "UPPER", "bad--slug", "ab", "-bad", "a".repeat(61), "đám-cưới"]) {
    assert.equal(republicationRequestSchema.safeParse({ ...request, slug }).success, false);
  }
  assert.equal(republicationRequestSchema.safeParse({ ...request, plan: "luxury" }).success, false);
  assert.equal(republicationRequestSchema.safeParse({ ...request, expectedUpdatedAt: "" }).success, false);
});
