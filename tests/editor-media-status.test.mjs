import { test } from "node:test";
import assert from "node:assert/strict";
import { editorLocalAssets, editorMediaStatus } from "../src/lib/editor-media-status.ts";

const image = "local-image:11111111-1111-4111-8111-111111111111";
const music = "local:22222222-2222-4222-8222-222222222222";
const verified = (asset_key) => ({ asset_key, status: "ready", verified_at: "2026-01-01T00:00:00Z" });

test("collects unique local media without default or remote assets", () => {
  assert.deepEqual(editorLocalAssets({ image: "/images/default.jpg", music: "demo:wedding", remote: "storage://owner/file" }), []);
  assert.deepEqual(editorLocalAssets([{ image }, { deep: [music, image] }]), [image, music].sort());
  assert.deepEqual(editorLocalAssets({ image: "/images/replacement.jpg" }), []);
});

test("requires every referenced identity to be verified", () => {
  assert.equal(editorMediaStatus([], []), null);
  assert.equal(editorMediaStatus([image, music], [verified(image)]), "local");
  assert.equal(editorMediaStatus([image], [{ asset_key: image, status: "uploading", verified_at: null }]), "pending");
  assert.equal(editorMediaStatus([image], [{ asset_key: image, status: "ready", verified_at: null }]), "pending");
  assert.equal(editorMediaStatus([image, music], [verified(image), verified(music)]), null);
  assert.equal(editorMediaStatus([music], [verified(image)]), "local");
});
