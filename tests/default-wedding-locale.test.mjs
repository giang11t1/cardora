import test from "node:test";
import assert from "node:assert/strict";
import { getTemplate, templates } from "../src/lib/catalog.ts";
import { mockWedding, weddingForTemplate } from "../src/lib/wedding.ts";
import { defaultPresentation, projectWeddingData, resolveWeddingDocument } from "../src/lib/wedding-document.ts";
import { localizeDefaultDocument, localizeDefaultEvent, localizeDefaultGift, localizeDefaultPhoto, localizeDefaultWedding } from "../src/lib/i18n/default-wedding.ts";
import { projectPublicDraft, projectPublicPresentation } from "../src/lib/publication-allowlist.ts";
import { weddingPresentationSchema } from "../src/lib/wedding-document.ts";

test("default content is projected without modifying drafts for all templates", () => {
  for (const template of templates) {
    const wedding = weddingForTemplate(getTemplate(template.slug));
    const raw = resolveWeddingDocument(wedding, defaultPresentation(template.slug), template.slug);
    const before = JSON.stringify(raw);
    const localized = localizeDefaultDocument(raw, "en");
    const data = localizeDefaultWedding(projectWeddingData(wedding, localized), raw, "en");
    assert.equal(localized.weddingEvents[0].title, "Bride's ceremony");
    assert.equal(localized.weddingEvents[0].venue, "Bride's family home");
    assert.equal(localized.weddingEvents[0].address, mockWedding.events[0].address);
    assert.equal(localized.galleryImages[0].alt, "A couple on their wedding day");
    assert.equal(data.loveStory[0].date, "June 2021");
    assert.equal(data.loveStory[1].title, "Exploring the world together");
    assert.equal(JSON.stringify(raw), before);
    assert.equal(localizeDefaultDocument(raw, "vi").weddingEvents[0].title, "Lễ vu quy");
  }
});

test("explicit custom text and overridden stories are never translated", () => {
  const template = templates[0];
  const wedding = structuredClone(weddingForTemplate(template));
  const raw = resolveWeddingDocument(wedding, defaultPresentation(template.slug), template.slug);
  const event = { ...raw.weddingEvents[0], customText: { title: true, venue: true } };
  assert.equal(localizeDefaultEvent(event, "en").title, event.title);
  assert.equal(localizeDefaultEvent(event, "en").venue, event.venue);
  const photo = { ...raw.galleryImages[0], customText: { alt: true } };
  assert.equal(localizeDefaultPhoto(photo, "en").alt, photo.alt);
  const gift = { ...raw.giftSettings, description: "Sự hiện diện của bạn là món quà quý giá nhất.", customText: { description: true } };
  assert.equal(localizeDefaultGift(gift, "en").description, gift.description);
  const document = { ...raw, textFields: { "story:meeting:title": mockWedding.loveStory[0].title, "story:meeting:date": "Ngày riêng" } };
  const projected = projectWeddingData(wedding, document);
  const data = localizeDefaultWedding(projected, document, "en");
  assert.equal(data.loveStory[0].title, mockWedding.loveStory[0].title);
  assert.equal(data.loveStory[0].date, "Ngày riêng");
  assert.equal(localizeDefaultWedding(projected, document, "en", true).couple.headline, mockWedding.couple.headline);
  const publicPresentation = weddingPresentationSchema.parse(projectPublicPresentation({ ...document, weddingEvents: [event], galleryImages: [photo], giftSettings: gift }));
  assert.equal(publicPresentation.weddingEvents[0].customText.title, true);
  assert.equal(publicPresentation.galleryImages[0].customText.alt, true);
  assert.equal(publicPresentation.giftSettings.customText.description, true);
  assert.equal(projectPublicDraft({ customHeadline: true }).customHeadline, true);
});
