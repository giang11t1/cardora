import test from "node:test";
import assert from "node:assert/strict";
import { draftSchema } from "../src/lib/wedding-draft-schema.ts";

const validDraft = {
  brideName: "Mai Anh",
  groomName: "Minh",
  date: "2027-01-12",
  headline: "Một đời bên nhau",
  events: [{ id: "ceremony", venue: "Nhà hàng", address: "Hà Nội" }],
  accent: "#8c252b",
  music: false,
  visibleSections: ["hero", "rsvp"],
};

test("canonical invitation draft schema accepts representative persisted data", () => {
  assert.deepEqual(draftSchema.parse(validDraft), validDraft);
});

test("canonical invitation draft schema rejects malformed persisted payloads", () => {
  assert.equal(draftSchema.safeParse({ ...validDraft, brideName: "" }).success, false);
  assert.equal(draftSchema.safeParse({ ...validDraft, date: "not-a-date" }).success, false);
  assert.equal(draftSchema.safeParse({ ...validDraft, accent: "url(javascript:alert(1))" }).success, false);
  assert.equal(draftSchema.safeParse({ ...validDraft, events: [] }).success, false);
});
