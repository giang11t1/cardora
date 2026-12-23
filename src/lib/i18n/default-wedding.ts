import { defaultGroomIntroduction, mockWedding, type WeddingData } from "../wedding.ts";
import type { GalleryImage, WeddingEvent } from "../wedding-modules.ts";
import type { ResolvedWeddingDocument } from "../wedding-document.ts";
import type { GiftSettings } from "../wedding-gifts.ts";
import type { Locale } from "./translate.ts";
import { invitationDictionary } from "./invitation-dictionary.ts";

const eventTitles: Record<string, readonly string[]> = {
  bride: ["Lễ vu quy"],
  groom: ["Lễ thành hôn", "Lễ tân hôn"],
  reception: ["Tiệc chung vui"],
};
const storyTranslations = [
  { month: 6, year: 2021 },
  { month: 8, year: 2023 },
  { month: 2, year: 2027 },
];
const translateDefault = (value: string) => invitationDictionary[value] ?? value;

export function localizeDefaultEvent(event: WeddingEvent, locale: Locale): WeddingEvent {
  if (locale !== "en") return event;
  const original = mockWedding.events.find((item) => item.id === event.id);
  if (!original) return event;
  return {
    ...event,
    title: !event.customText?.title && eventTitles[event.id]?.includes(event.title) ? translateDefault(event.title) : event.title,
    venue: !event.customText?.venue && event.venue === original.venue ? translateDefault(event.venue) : event.venue,
  };
}

export function localizeDefaultPhoto(photo: GalleryImage, locale: Locale): GalleryImage {
  if (locale !== "en" || photo.customText?.alt) return photo;
  const index = Number(photo.id.match(/^photo-(\d+)$/)?.[1] ?? -1);
  const original = mockWedding.gallery[index];
  return original && photo.alt === original.alt
    ? { ...photo, alt: translateDefault(photo.alt) }
    : photo;
}

export function localizeDefaultDocument(document: ResolvedWeddingDocument, locale: Locale): ResolvedWeddingDocument {
  if (locale !== "en") return document;
  return {
    ...document,
    weddingEvents: document.weddingEvents.map((event) => localizeDefaultEvent(event, locale)),
    galleryImages: document.galleryImages.map((photo) => localizeDefaultPhoto(photo, locale)),
    giftSettings: localizeDefaultGift(document.giftSettings, locale),
  };
}

export function localizeDefaultGift(settings: GiftSettings, locale: Locale): GiftSettings {
  if (locale !== "en") return settings;
  const descriptions = ["Sự hiện diện của bạn là món quà quý giá nhất.", mockWedding.gift.message];
  return {
    ...settings,
    heading: !settings.customText?.heading && settings.heading === "Gửi chút yêu thương" ? translateDefault(settings.heading) : settings.heading,
    description: !settings.customText?.description && descriptions.includes(settings.description) ? translateDefault(settings.description) : settings.description,
  };
}

export function localizeDefaultHeadline(value: string, locale: Locale, custom = false): string {
  return locale === "en" && !custom && value === mockWedding.couple.headline ? translateDefault(value) : value;
}

export function localizeDefaultWedding(data: WeddingData, document: ResolvedWeddingDocument, locale: Locale, customHeadline = false): WeddingData {
  if (locale !== "en") return data;
  const fields = document.textFields ?? {};
  const stories = data.loveStory.map((story, index) => {
    const original = mockWedding.loveStory[index];
    const translation = storyTranslations[index];
    if (!original || !translation || (story.id ?? original.id) !== original.id) return story;
    const id = original.id;
    return {
      ...story,
      date: fields[`story:${id}:date`] === undefined && story.date === original.date
        ? new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(translation.year, translation.month - 1, 1))) : story.date,
      title: fields[`story:${id}:title`] === undefined && story.title === original.title ? translateDefault(story.title) : story.title,
      description: fields[`story:${id}:description`] === undefined && story.description === original.description ? translateDefault(story.description) : story.description,
    };
  });
  const couple = data.couple;
  return {
    ...data,
    loveStory: stories,
    couple: {
      ...couple,
      headline: localizeDefaultHeadline(couple.headline, locale, customHeadline),
      bride: { ...couple.bride, introduction: fields["couple:bride:introduction"] === undefined && couple.bride.introduction === mockWedding.couple.bride.introduction ? translateDefault(couple.bride.introduction) : couple.bride.introduction },
      groom: { ...couple.groom, introduction: fields["couple:groom:introduction"] === undefined && [mockWedding.couple.groom.introduction, defaultGroomIntroduction].includes(couple.groom.introduction) ? translateDefault(couple.groom.introduction) : couple.groom.introduction },
      closingMessage: fields.closingMessage === undefined && couple.closingMessage === mockWedding.couple.closingMessage ? translateDefault(couple.closingMessage) : couple.closingMessage,
    },
  };
}
