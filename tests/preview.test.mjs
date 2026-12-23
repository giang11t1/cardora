import test from "node:test";
import assert from "node:assert/strict";
import { previewCommandSchema, previewStateSchema, previewCloseSchema, trustedPreviewMessage, demoInteractionKey, standaloneDemoUrl, isLocalOrigin } from "../src/lib/preview-message-types.ts";
import { favoritesSchema, toggleFavorite } from "../src/lib/template-preferences.ts";
import { createWeddingDraft, draftRecordKey, weddingDraftRecordSchema } from "../src/lib/wedding-drafts.ts";
import { templates } from "../src/lib/catalog.ts";

const session = "8e85e86a-8988-4a2d-8676-a8f7421df765";
const message = { channel: "hy-preview/v1", session, slug: "dear-love", type: "command", command: "play" };
test("preview protocol rejects unknown types, malformed payloads and untrusted senders", () => {
  assert.equal(previewCommandSchema.safeParse(message).success, true);
  for (const patch of [{ command: "publish" }, { channel: "other" }, { session: "../draft" }, { slug: "missing" }, { unexpected: true }, { type: "state" }]) {
    assert.equal(previewCommandSchema.safeParse({ ...message, ...patch }).success, false);
  }
  const source = {};
  assert.equal(trustedPreviewMessage({ origin: "https://hy.example", source }, "https://hy.example", source), true);
  assert.equal(trustedPreviewMessage({ origin: "https://attacker.example", source }, "https://hy.example", source), false);
  assert.equal(trustedPreviewMessage({ origin: "https://hy.example", source: {} }, "https://hy.example", source), false);
  assert.equal(trustedPreviewMessage({ origin: "https://hy.example", source: null }, "https://hy.example", null), false);
  assert.equal(previewStateSchema.safeParse({ ...message, type: "state", command: undefined, playing: true, music: false, opened: true, reducedMotion: false }).success, false);
  assert.equal(previewCloseSchema.safeParse({ channel: message.channel, slug: message.slug, session, type: "close" }).success, true);
});

test("favorites toggle immutably and reject duplicate or unknown templates", () => {
  const original = ["hy-su"];
  const saved = toggleFavorite(original, "dear-love");
  assert.deepEqual(original, ["hy-su"]);
  assert.deepEqual(saved, ["hy-su", "dear-love"]);
  assert.deepEqual(toggleFavorite(saved, "hy-su"), ["dear-love"]);
  assert.equal(favoritesSchema.safeParse(saved).success, true);
  assert.equal(favoritesSchema.safeParse(["hy-su", "hy-su"]).success, false);
  assert.equal(favoritesSchema.safeParse(["unregistered"]).success, false);
});

test("new drafts are unique deep copies and never overwrite existing drafts", () => {
  const data = new Map([["hy:draft:dear-love", "existing customer data"]]);
  const storage = { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  const first = createWeddingDraft(templates[2], storage);
  const second = createWeddingDraft(templates[2], storage);
  assert.notEqual(first.id, second.id);
  assert.equal(first.wedding.id, first.id);
  assert.equal(weddingDraftRecordSchema.safeParse(first).success, true);
  assert.equal(first.wedding.events.length, 3);
  assert.equal(first.wedding.gift.demo, false);
  assert.equal(first.wedding.gift.enabled, false);
  first.wedding.couple.bride.name = "Changed locally";
  assert.equal(second.wedding.couple.bride.name, "Khánh Linh");
  assert.equal(data.get("hy:draft:dear-love"), "existing customer data");
  assert.throws(() => createWeddingDraft(templates[2], storage, second.id), /đã tồn tại/);
  assert.equal(JSON.parse(data.get(draftRecordKey(second.id))).wedding.couple.bride.name, "Khánh Linh");
  assert.throws(() => createWeddingDraft(templates[2], { getItem: () => null, setItem: () => { throw new Error("quota"); } }), /quota/);
});

test("preview responses and draft demo responses have separate non-production namespaces", () => {
  const preview = demoInteractionKey("dear-love", "customer-id", true, session);
  const demo = demoInteractionKey("dear-love", "customer-id", false);
  const draftDemo = demoInteractionKey("dear-love", "customer-id", false, session);
  assert.equal(preview, "hy:preview:dear-love:v1");
  assert.equal(draftDemo, `hy:demo:dear-love:draft:${session}`);
  assert.notEqual(preview, demo);
  assert.notEqual(draftDemo, preview);
  assert.notEqual(draftDemo, demo);
  assert.equal(preview.includes("customer-id"), false);
});

test("QR links use only the public origin and the standalone demo path", () => {
  assert.equal(standaloneDemoUrl("hy-su", "https://hy.example/path?embed=true"), "https://hy.example/demo/hy-su");
  assert.equal(isLocalOrigin("http://localhost:3000/demo/hy-su"), true);
  assert.equal(isLocalOrigin("http://127.0.0.1:3100"), true);
  assert.equal(isLocalOrigin("https://hy.example"), false);
  assert.throws(() => standaloneDemoUrl("hy-su", "javascript:alert(1)"));
  assert.throws(() => standaloneDemoUrl("hy-su", "https://user:password@hy.example"));
});
