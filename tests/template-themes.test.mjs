import assert from "node:assert/strict";
import test from "node:test";
import { templates } from "../src/lib/catalog.ts";
import { contrastRatio, resolveThemeVariant, themeHref, themeVariants } from "../src/lib/template-themes.ts";
import { defaultPresentation, projectWeddingData, resolveWeddingDocument, weddingPresentationSchema } from "../src/lib/wedding-document.ts";
import { weddingForTemplate } from "../src/lib/wedding.ts";
import { createWeddingDraft } from "../src/lib/wedding-drafts.ts";

test("every existing swatch has a complete coordinated accessible variant and invalid IDs resolve safely", () => {
  for (const template of templates) {
    const variants = themeVariants(template);
    assert.equal(variants.length, template.colors.length);
    assert.equal(new Set(variants.map((variant) => variant.id)).size, variants.length);
    assert.equal(variants[0].id, "original");
    assert.equal(resolveThemeVariant(template.slug, "not-a-theme").id, "original");
    assert.equal(resolveThemeVariant(template.slug, "<script>").id, "original");
    for (const variant of variants) {
      assert.equal(Object.keys(variant.tokens).length, 14);
      for (const value of Object.values(variant.tokens)) assert.match(value, /^#[0-9a-f]{6}$/i);
      for (const background of ["background", "surface", "secondary"]) {
        for (const foreground of ["text", "mutedText", "heading"])
          assert.ok(contrastRatio(variant.tokens[background], variant.tokens[foreground]) >= 4.5, `${template.slug}/${variant.id}: ${foreground} on ${background}`);
      }
      assert.ok(contrastRatio(variant.tokens.buttonBackground, variant.tokens.buttonText) >= 4.5);
      assert.ok(contrastRatio(variant.tokens.wishBubbleBackground, variant.tokens.wishBubbleText) >= 4.5);
      assert.ok(weddingPresentationSchema.safeParse({ ...defaultPresentation(template.slug), themeVariant: variant.id }).success);
    }
  }
});

test("legacy drafts stay original; theme projection preserves photos, content and explicit styles", () => {
  for (const template of templates) {
    const wedding = weddingForTemplate(template);
    const initial = defaultPresentation(template.slug);
    assert.equal(initial.themeVariant, undefined);
    assert.deepEqual(projectWeddingData(wedding, resolveWeddingDocument(wedding, initial, template.slug)).theme, wedding.theme);
    const variant = themeVariants(template)[1];
    const document = weddingPresentationSchema.parse({ ...initial, themeVariant: variant.id,
      textElements: { "hero.bride": { styles: { color: "#123456" } } },
      liveWishes: { enabled: true, hearts: false, backgroundColor: "#111111", textColor: "#eeeeee" },
    });
    const resolved = resolveWeddingDocument(wedding, document, template.slug);
    const projected = projectWeddingData(wedding, resolved);
    assert.equal(projected.theme.background, variant.tokens.background);
    assert.equal(resolved.liveWishes.backgroundColor, "#111111");
    assert.deepEqual(resolved.textElements, document.textElements);
    assert.deepEqual(projected.couple, wedding.couple);
    assert.deepEqual(projected.loveStory, wedding.loveStory);
    assert.deepEqual(projected.gallery.map((photo) => photo.src), wedding.gallery.map((photo) => photo.src));
    const customized = resolveWeddingDocument({ ...wedding, theme: { background: "#ddeeff", text: "#112233", accent: "#345678" } }, document, template.slug);
    assert.equal(customized.themeTokens.accent, "#345678");
    assert.equal(customized.themeTokens.buttonBackground, "#345678");
    assert.equal(projectWeddingData(wedding, customized).theme.accent, "#345678");
    assert.equal(projectWeddingData(wedding, customized).theme.background, "#ddeeff");
    assert.equal(projectWeddingData(wedding, customized).theme.text, "#112233");
  }
});

test("new UUID drafts persist validated variants in the existing record and navigation keeps queries", () => {
  const items = new Map();
  const storage = { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, value) };
  const draft = createWeddingDraft(templates[0], storage, undefined, undefined, "champagne");
  assert.equal(draft.wedding.presentation.themeVariant, "champagne");
  assert.equal(createWeddingDraft(templates[1], storage, undefined, undefined, "invalid").wedding.presentation.themeVariant, "original");
  assert.equal(themeHref("/demo/hy-su?autoPreview=true#rsvp", "champagne"), "/demo/hy-su?autoPreview=true&theme=champagne#rsvp");
  assert.equal(themeHref("/templates/hy-su", "original"), "/templates/hy-su");
});
