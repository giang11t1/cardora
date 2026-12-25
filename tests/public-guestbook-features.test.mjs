import test from "node:test";
import assert from "node:assert/strict";
import { templates } from "../src/lib/catalog.ts";
import { weddingForTemplate } from "../src/lib/wedding.ts";
import { createInitialDraft } from "../src/lib/draft.ts";
import { defaultPresentation, weddingPresentationSchema } from "../src/lib/wedding-document.ts";
import { normalizePublishedGuestbook, resolvePublishedFeatures } from "../src/lib/public-invitation-features.ts";
import { projectPublicDraft, projectPublicPresentation, projectPublicWedding } from "../src/lib/publication-allowlist.ts";
import { weddingDataSchema } from "../src/lib/wedding-drafts.ts";

for (const template of templates) {
  test(`${template.slug}: every paid publication feature is gated independently of renderer mode`, () => {
    const wedding = weddingForTemplate(template);
    const draft = createInitialDraft(wedding);
    const document = defaultPresentation(template.slug);
    for (const plan of ["basic", "premium", "luxury"]) {
      const result = resolvePublishedFeatures(wedding, draft, document, plan);
      assert.equal(result.wedding.guestbook.enabled, plan !== "basic");
      assert.equal(result.wedding.sections.guestbook, plan !== "basic");
      assert.equal(result.draft.visibleSections.includes("guestbook"), plan !== "basic");
      assert.equal(result.wedding.rsvp.enabled, plan !== "basic");
      assert.equal(result.wedding.sections.gift, plan !== "basic");
      assert.deepEqual(result.wedding.guestbook.entries, []);
      assert.equal(result.document.music, document.music);
      assert.equal(result.document.effects, document.effects);
    }
    for (const patch of [
      { wedding: { ...wedding, guestbook: { ...wedding.guestbook, enabled: false } } },
      { wedding: { ...wedding, sections: { ...wedding.sections, guestbook: false } } },
      { draft: { ...draft, visibleSections: draft.visibleSections.filter((section) => section !== "guestbook") } },
      { document: { ...document, liveWishes: { ...document.liveWishes, guestbookEnabled: false } } },
    ]) {
      assert.equal(resolvePublishedFeatures(patch.wedding ?? wedding, patch.draft ?? draft, patch.document ?? document, "luxury").wedding.guestbook.enabled, false);
    }
    for (const liveWishes of [{ enabled: false }, { allowSubmissions: false }]) {
      assert.equal(resolvePublishedFeatures(wedding, draft, { ...document, liveWishes: { ...document.liveWishes, ...liveWishes } }, "premium").wedding.guestbook.enabled, true);
    }
  });
}

test("missing historical flags use enabled defaults without changing explicit false or source snapshots", () => {
  const wedding = weddingForTemplate(templates[0]);
  const source = { version: 1, content: { wedding: structuredClone(wedding) } };
  delete source.content.wedding.guestbook;
  delete source.content.wedding.sections.guestbook;
  const normalized = normalizePublishedGuestbook(source);
  assert.deepEqual(normalized.content.wedding.guestbook, { enabled: true, entries: [] });
  assert.equal(normalized.content.wedding.sections.guestbook, true);
  assert.equal(source.content.wedding.guestbook, undefined);
  assert.equal(weddingDataSchema.safeParse(normalized.content.wedding).success, true);
  for (const enabled of [true, false]) {
    const snapshot = { content: { wedding: { ...wedding, guestbook: { enabled, entries: [] }, sections: { ...wedding.sections, guestbook: enabled } } } };
    assert.equal(normalizePublishedGuestbook(snapshot).content.wedding.guestbook.enabled, enabled);
  }
  assert.equal(weddingPresentationSchema.parse({ ...defaultPresentation("hy-su"), liveWishes: undefined }).liveWishes, undefined);
  const invalid = normalizePublishedGuestbook({ content: { wedding: { ...wedding, sections: { ...wedding.sections, guestbook: null } } } });
  assert.equal(weddingDataSchema.safeParse(invalid.content.wedding).success, false);
});

test("publication allowlists preserve explicit Guestbook settings and animations in legacy and independent snapshots", () => {
  const wedding = weddingForTemplate(templates[0]);
  const draft = createInitialDraft(wedding);
  const document = defaultPresentation("hy-su");
  const presentation = { ...document, sections: { guestbook: { preset: "fade-up", enabled: true } }, liveWishes: { guestbookEnabled: true, enabled: false, allowSubmissions: true } };
  for (const independent of [true, false]) {
    assert.equal(projectPublicWedding(wedding, "public-id", independent).guestbook.enabled, true);
    assert.ok(projectPublicDraft(draft).visibleSections.includes("guestbook"));
    const projected = projectPublicPresentation(presentation);
    assert.deepEqual(projected.sections, presentation.sections);
    assert.deepEqual(projected.liveWishes, presentation.liveWishes);
    assert.equal(projected.effects.guestbook, document.effects.guestbook);
    assert.deepEqual(projectPublicWedding({ ...wedding, guestbook: { enabled: false, entries: [] } }, "public-id", independent).guestbook, { enabled: false, entries: [] });
  }
});
