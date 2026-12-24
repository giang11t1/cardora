import assert from "node:assert/strict";
import test from "node:test";
import { animationPresets, animationSchema, animationFrames, fallingEffectsSchema, resolveFallingEffects } from "../src/config/animation-presets.ts";
import { templateAnimationProfiles } from "../src/config/template-animation-profiles.ts";
import { templates } from "../src/lib/catalog.ts";
import { defaultPresentation, resolveWeddingDocument, weddingPresentationSchema } from "../src/lib/wedding-document.ts";
import { artworkSchema, createArtwork } from "../src/lib/atelier.ts";
import { demoWishes, liveWishesSettingsSchema, validateWishSubmission, wishesSchema } from "../src/lib/wedding-wishes.ts";
import { weddingForTemplate } from "../src/lib/wedding.ts";

test("twenty bounded presets produce readable final frames and all trigger modes validate", () => {
  assert.equal(new Set(animationPresets).size, 20);
  for (const preset of animationPresets) {
    const config = animationSchema.parse({ preset });
    const frames = animationFrames(config);
    assert.equal(frames.to.opacity, 1);
    assert.equal(frames.to.filter, "blur(0px)");
    assert.ok(Object.keys(frames.from).length);
  }
  for (const trigger of ["on-load", "on-scroll", "on-click", "continuous"]) assert.ok(animationSchema.safeParse({ trigger }).success);
  for (const patch of [{ duration: 100 }, { repeat: -1 }, { threshold: 1 }, { intensity: 3 }, { preset: "unknown" }]) assert.equal(animationSchema.safeParse(patch).success, false);
});
test("all registered templates have distinct centralized motion profiles and safe isolated defaults", () => {
  assert.deepEqual(Object.keys(templateAnimationProfiles).sort(), templates.map(({ slug }) => slug).sort());
  assert.equal(new Set(templates.map(({ slug }) => {
    const value = templateAnimationProfiles[slug];
    return [value.opening, value.section.preset, value.heading.preset, value.photo.preset].join(":");
  })).size, templates.length);
  for (const template of templates) {
    assert.ok(weddingPresentationSchema.safeParse(defaultPresentation(template.slug)).success);
    assert.ok(templateAnimationProfiles[template.slug]);
  }
  const first = defaultPresentation("hy-su");
  first.effects.intensity = 0;
  assert.notEqual(defaultPresentation("hy-su").effects.intensity, 0);
});
test("older presentation and artwork documents migrate without enabling audio or changing geometry", () => {
  const defaults = defaultPresentation("hy-su");
  const { music, ...older } = defaults;
  assert.ok(music);
  assert.equal(weddingPresentationSchema.parse(older).music.enabled, false);
  const artwork = createArtwork();
  assert.deepEqual(artworkSchema.parse(artwork), artwork);
  artwork.layers[0].animation = animationSchema.parse({ preset: "handwriting", trigger: "on-click" });
  assert.deepEqual(artworkSchema.parse(artwork).layers[0].animation, artwork.layers[0].animation);
});
test("falling settings validate bounds and legacy effects retain their intended preset", () => {
  const configured = defaultPresentation("secret-garden").effects;
  assert.equal(resolveFallingEffects(configured).preset, "flowers");
  const { falling, ...older } = configured;
  assert.ok(falling);
  const legacy = { ...older, butterflies: true };
  assert.equal(resolveFallingEffects(legacy).preset, "butterflies");
  assert.equal(resolveFallingEffects({ ...legacy, background: false }).enabled, false);
  assert.equal(fallingEffectsSchema.parse({}).opacity, 0.8);
  for (const patch of [{ size: 3 }, { opacity: -1 }, { density: "extreme" }, { preset: "invalid" }]) assert.equal(fallingEffectsSchema.safeParse(patch).success, false);
});
test("continuous sections persist independently from entrance and falling effects", () => {
  const initial = defaultPresentation("just-married");
  const entrance = animationSchema.parse({ preset: "rotate-in" });
  const continuous = animationSchema.parse({ preset: "floating", trigger: "continuous" });
  const document = weddingPresentationSchema.parse({ ...initial, sections: { hero: entrance }, continuousSections: { hero: continuous } });
  assert.equal(document.sections.hero.preset, "rotate-in");
  assert.equal(document.continuousSections.hero.preset, "floating");
  assert.equal(weddingPresentationSchema.parse(initial).continuousSections, undefined);
});
test("demo guestbook validates text and rejects HTML, flooding and unbounded records", () => {
  const entry = { id: "wish", name: "Khách demo", message: "Chúc hai bạn hạnh phúc!" };
  assert.equal(validateWishSubmission(entry, 0, 0, 10000), null);
  assert.ok(validateWishSubmission(entry, 100, 0, 10000));
  assert.ok(validateWishSubmission(entry, 0, 9000, 10000));
  assert.ok(validateWishSubmission({ ...entry, message: "<img onerror=alert(1)>" }, 0, 0, 10000));
  assert.equal(wishesSchema.safeParse(Array.from({ length: 101 }, () => entry)).success, false);
});

test("live wishes retain old drafts and inherit each template palette and heart preference", () => {
  for (const template of templates) {
    const presentation = defaultPresentation(template.slug);
    const data = weddingForTemplate(template);
    assert.equal(weddingPresentationSchema.parse(presentation).liveWishes, undefined);
    const resolved = resolveWeddingDocument(data, presentation, template.slug);
    assert.equal(resolved.liveWishes.backgroundColor, data.theme.background);
    assert.equal(resolved.liveWishes.textColor, data.theme.text);
    assert.equal(resolved.liveWishes.hearts, presentation.effects.hearts);
    assert.equal(resolved.liveWishes.maxVisible, 4);
    const edited = liveWishesSettingsSchema.parse({ maxVisible: 2, hearts: false, displayDuration: 12 });
    assert.deepEqual(weddingPresentationSchema.parse({ ...presentation, liveWishes: edited }).liveWishes, edited);
    assert.equal(presentation.liveWishes, undefined);
  }
});

test("live wishes settings and sample IDs are bounded and validated", () => {
  assert.equal(liveWishesSettingsSchema.parse({}).animationDuration, 0.35);
  assert.equal(new Set(demoWishes.map((entry) => entry.id)).size, demoWishes.length);
  assert.ok(wishesSchema.safeParse(demoWishes).success);
  for (const patch of [
    { maxVisible: 0 }, { maxVisible: 6 }, { maxVisible: 1.5 }, { displayDuration: 21 },
    { animationDuration: 0 }, { backgroundOpacity: 1.1 }, { textColor: "red" }, { backgroundColor: "url(x)" },
  ]) assert.equal(liveWishesSettingsSchema.safeParse(patch).success, false);
  const entry = { id: "wish", name: "Guest", message: "Congratulations!" };
  for (const patch of [{ name: "" }, { name: "a".repeat(61) }, { message: "a".repeat(501) }, { message: "bad\u0000input" }])
    assert.ok(validateWishSubmission({ ...entry, ...patch }, 0, 0, 10000));
});
