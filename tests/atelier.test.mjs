import test from "node:test";
import assert from "node:assert/strict";
import { createArtwork, createAtelierStore, artworkSchema } from "../src/lib/atelier.ts";

test("initial artwork is valid and immutable edits preserve history", () => {
  const original = createArtwork();
  const store = createAtelierStore(original);
  assert.equal(artworkSchema.safeParse(original).success, true);
  store.getState().updateLayer("groom", { x: 55, size: 38 });
  assert.equal(store.getState().document.layers[1].x, 55);
  assert.equal(original.layers[1].x, 30);
  store.getState().undo();
  assert.equal(store.getState().document.layers[1].x, 30);
  store.getState().redo();
  assert.equal(store.getState().document.layers[1].size, 38);
});

test("layer reorder is reversible and retains data bindings", () => {
  const store = createAtelierStore(createArtwork());
  store.getState().reorder("groom", "headline");
  assert.equal(store.getState().document.layers.at(-1).id, "groom");
  assert.equal(store.getState().document.layers.at(-1).binding, "groom");
  store.getState().undo();
  assert.equal(store.getState().document.layers[1].id, "groom");
});

test("new edits invalidate redo, history is capped and visibility is reversible", () => {
  const store = createAtelierStore(createArtwork());
  store.getState().updateLayer("groom", { hidden: true });
  store.getState().undo();
  assert.equal(store.getState().document.layers[1].hidden, false);
  store.getState().setBackground("#F3DFDC");
  assert.equal(store.getState().future.length, 0);
  for (let index = 0; index < 45; index++) store.getState().updateLayer("groom", { x: index });
  assert.equal(store.getState().past.length, 30);
  store.getState().load(createArtwork());
  assert.equal(store.getState().past.length, 0);
});

test("validation rejects duplicate IDs, invalid content and out-of-bounds geometry", () => {
  const original = createArtwork();
  const duplicate = structuredClone(original);
  duplicate.layers[1].id = duplicate.layers[0].id;
  assert.equal(artworkSchema.safeParse(duplicate).success, false);
  const invalid = structuredClone(original);
  invalid.layers[0].text = "   ";
  assert.equal(artworkSchema.safeParse(invalid).success, false);
  invalid.layers[0].text = "Lời mời";
  invalid.layers[0].x = 1000;
  assert.equal(artworkSchema.safeParse(invalid).success, false);
});

test("custom layers have unique IDs and adding layers respects the demo cap", () => {
  const store = createAtelierStore(createArtwork());
  for (let index = 0; index < 30; index++) store.getState().addText();
  assert.equal(store.getState().document.layers.length, 20);
  assert.equal(artworkSchema.safeParse(store.getState().document).success, true);
  store.getState().undo();
  assert.equal(store.getState().document.layers.length, 19);
  assert.equal(store.getState().selected, null);
});
