import assert from "node:assert/strict";
import test from "node:test";
import { textStyleSchema, textCss, editTextBinding, bindingValue } from "../src/lib/invitation-text.ts";
import { mockWedding } from "../src/lib/wedding.ts";
import { createInitialDraft } from "../src/lib/draft.ts";
import { defaultPresentation, projectWeddingData, resolveWeddingDocument, weddingPresentationSchema } from "../src/lib/wedding-document.ts";
import { textFontIds, textFonts } from "../src/lib/text-fonts.ts";
import { createArtwork } from "../src/lib/atelier.ts";
import { projectPublicArtwork, projectPublicPresentation } from "../src/lib/publication-allowlist.ts";

test("font registry validates legacy and new styles through publication", () => {
  for (const id of textFontIds) {
    assert.equal(textStyleSchema.safeParse({ fontFamily: id }).success, true, id);
    if (id !== "original") assert.equal(textCss({ fontFamily: id }).fontFamily, textFonts[id].css);
  }
  assert.equal(textStyleSchema.safeParse({ fontFamily: 'not-a-font' }).success, false);
  const artwork = createArtwork();
  artwork.layers[0].fontFamily = "great-vibes";
  assert.equal(projectPublicArtwork(artwork).layers[0].fontFamily, "great-vibes");
  const presentation = projectPublicPresentation({ textElements: { "story.heading": { styles: { fontFamily: "great-vibes" } } } });
  assert.equal(presentation.textElements["story.heading"].styles.fontFamily, "great-vibes");
});

test("text overrides are optional and reject invalid CSS without changing template data", () => {
  const document = defaultPresentation("dear-love");
  assert.equal(document.textElements, undefined);
  for (const style of [{ width: "-10px" }, { maxWidth: "-10%" }, { padding: "auto" }, { padding: "-2px" }, { margin: "none" }, { color: "red" }, { opacity: 2 }]) {
    assert.equal(textStyleSchema.safeParse(style).success, false, JSON.stringify(style));
  }
  assert.equal(textStyleSchema.safeParse({ width: "80%", maxWidth: "none", padding: "0 1rem", margin: "-2px auto" }).success, true);
  assert.equal(textCss({ fontSize: 24, rotation: 3 }).rotate, "3deg");
  const next = { ...document, textElements: { title: { content: "Tên riêng", styles: { fontSize: 30 } } } };
  assert.equal(weddingPresentationSchema.safeParse(next).success, true);
  assert.equal(document.textElements, undefined);
});

test("bindings preserve IDs containing colons and use canonical content", () => {
  const wedding = structuredClone(mockWedding);
  wedding.events[0].id = "family:evening";
  wedding.loveStory[0].id = "story:first";
  const document = defaultPresentation("dear-love");
  const resolved = resolveWeddingDocument(wedding, document, "dear-love");
  const draft = createInitialDraft(wedding);
  const binding = "event:family:evening:address";
  const edited = editTextBinding(binding, "Địa chỉ riêng", draft, document, resolved).document;
  assert.equal(edited.weddingEvents[0].address, "Địa chỉ riêng");
  assert.equal(bindingValue(binding, draft, resolveWeddingDocument(wedding, edited, "dear-love"), wedding), "Địa chỉ riêng");
  const story = editTextBinding("story:story:first:title", "Chuyện riêng", draft, document, resolved).document;
  const projected = projectWeddingData(wedding, resolveWeddingDocument(wedding, story, "dear-love"));
  assert.equal(bindingValue("story:story:first:title", draft, resolved, projected), "Chuyện riêng");
  assert.equal(mockWedding.loveStory[0].title, "Lần đầu gặp gỡ");
  assert.equal(editTextBinding("brideName", "Ánh Hương", draft, document, resolved).draft.brideName, "Ánh Hương");
});

test("deadline edits preserve date calculations and validate source dates", () => {
  const document = defaultPresentation("hy-su");
  const resolved = resolveWeddingDocument(mockWedding, document, "hy-su");
  const draft = createInitialDraft(mockWedding);
  const edited = editTextBinding("rsvp:deadline", "2028-04-01T10:00:00+07:00", draft, document, resolved).document;
  edited.weddingDate = "2028-04-20T17:00:00+07:00";
  assert.equal(projectWeddingData(mockWedding, resolveWeddingDocument(mockWedding, edited, "hy-su")).rsvp.deadline, "2028-04-01T10:00:00+07:00");
  assert.equal(weddingPresentationSchema.safeParse({ ...document, textFields: { "rsvp:deadline": "not-a-date" } }).success, false);
});
