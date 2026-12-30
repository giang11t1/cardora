import { z } from "zod";
import type { TemplateSlug } from "./catalog";
import { animationSchema, effectsSchema } from "../config/animation-presets.ts";
import { templateAnimationProfiles } from "../config/template-animation-profiles.ts";
import { musicSettingsSchema, defaultMusicSettings } from "./wedding-audio.ts";
import { calendarSettingsSchema, eventSchema, galleryImageSchema, gallerySettingsSchema, moduleProfiles, venueSettingsSchema, weddingSections } from "./wedding-modules.ts";
import type { WeddingData } from "./wedding";
import { templateDefaultMusic, DEMO_TEMPLATE_MUSIC_ENABLED } from "../config/music-library.ts";
import { giftSettingsSchema, giftRecipientSchema, templateGiftStyles } from "./wedding-gifts.ts";
import { heroBackgroundSchema } from "./hero-background.ts";
import { textElementsSchema, textFieldsSchema, projectTextFields } from "./invitation-text.ts";
import { liveWishesSettingsSchema } from "./wedding-wishes.ts";
import { resolveInvitationTheme } from "./invitation-palette.ts";
import { templatePlanMetadata } from "../config/payment-entitlement-metadata.ts";
import { getPaymentPlan } from "./payment-plans.ts";
import { imageTransformSchema } from "./image-transform.ts";

export const weddingPresentationSchema = z.object({
  version: z.literal(1).default(1),
  sections: z.record(z.string().max(80), animationSchema).default({}),
  continuousSections: z.record(z.string().max(80), animationSchema).optional(),
  heroBackground: heroBackgroundSchema.optional(),
  imageTransforms: z.record(z.string().min(1).max(100), imageTransformSchema).optional(),
  useTemplateHero: z.boolean().optional(),
  textElements: textElementsSchema.optional(),
  textFields: textFieldsSchema.optional(),
  elements: z.record(z.string().max(80), animationSchema).default({}),
  effects: effectsSchema,
  music: musicSettingsSchema.default(defaultMusicSettings),
  weddingDate: z.string().datetime({ offset: true }).optional(),
  weddingEvents: z.array(eventSchema).min(1).max(20).refine((items) => new Set(items.map((item) => item.id)).size === items.length, "Mã sự kiện phải khác nhau.").optional(),
  rsvpCeremonySelectionEnabled: z.boolean().optional(),
  calendarSettings: calendarSettingsSchema.default(() => calendarSettingsSchema.parse({})),
  venueSettings: venueSettingsSchema.default(() => venueSettingsSchema.parse({})),
  gallerySettings: gallerySettingsSchema.optional(),
  galleryLimit: z.union([z.literal(20), z.literal(50), z.literal(100)]).default(100),
  albumPlanSource: z.enum(["default", "manual"]).optional(),
  galleryImages: z.array(galleryImageSchema).max(100).refine((items) => new Set(items.map((item) => item.id)).size === items.length, "Mã ảnh phải khác nhau.").optional(),
  sectionOrder: z.array(z.enum(weddingSections)).length(10).refine((items) => new Set(items).size === 10).optional(),
  giftSettings: giftSettingsSchema.optional(),
  liveWishes: liveWishesSettingsSchema.optional(),
  removeBranding: z.boolean().default(false),
  brandingPolicyVersion: z.literal(1).optional(),
  themeVariant: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/).optional(),
}).superRefine((document, context) => {
  if (document.galleryImages && document.galleryImages.length > document.galleryLimit) context.addIssue({ code: "custom", path: ["galleryImages"], message: "Số ảnh vượt giới hạn ảnh theo gói." });
});
export type WeddingPresentation = z.infer<typeof weddingPresentationSchema>;
export type WeddingDocument = WeddingPresentation;
export function templateAlbumLimit(slug: TemplateSlug) {
  const plan = templatePlanMetadata[slug].minimumPlan;
  if (!plan) throw new Error(`Chưa xác định gói mặc định cho mẫu ${slug}.`);
  return getPaymentPlan(plan).imageLimit;
}
export function defaultPresentation(slug: TemplateSlug): WeddingPresentation {
  if (slug === "the-reunion") return weddingPresentationSchema.parse({
    version: 1, galleryLimit: 20, albumPlanSource: "default",
    effects: { opening: "none", hearts: false, petals: false, sparkles: false, butterflies: false, background: false, guestbook: false, scroll: true },
    music: { ...defaultMusicSettings, enabled: true, trackId: templateDefaultMusic[slug], start: "automatic" },
    themeVariant: "original", removeBranding: false,
    liveWishes: { enabled: false, guestbookEnabled: false, allowSubmissions: false, hearts: false },
  });
  return weddingPresentationSchema.parse({ version: 1, galleryLimit: templateAlbumLimit(slug), albumPlanSource: "default", sections: {}, elements: {}, effects: { ...templateAnimationProfiles[slug].effects }, music: { ...defaultMusicSettings, ...(DEMO_TEMPLATE_MUSIC_ENABLED ? { enabled: true, trackId: templateDefaultMusic[slug], start: "automatic" } : {}) } });
}
export const presentationKey = (id: string) => `hy:presentation:${id}:v1`;

/** Legacy fields are projections; once edited, the document owns module content. */
export function resolveWeddingDocument(data: WeddingData, document: WeddingDocument, slug: TemplateSlug) {
  if (slug === "the-reunion") throw new Error("The Reunion requires its category-specific renderer.");
  const theme = resolveInvitationTheme(slug, data.theme, document.themeVariant);
  const themeTokens = theme.tokens;
  const weddingEvents = document.weddingEvents ?? data.events.map((event) => eventSchema.parse({ ...event, kind: event.family === "both" ? "reception" : event.family }));
  const galleryImages = document.galleryImages ?? data.gallery.map((image, index) => galleryImageSchema.parse({ aspectRatio: moduleProfiles[slug].gallery === "masonry" && index % 2 ? 1.1 : 0.75, ...image, id: `photo-${index}` }));
  const giftSettings = document.giftSettings ?? giftSettingsSchema.parse({
    enabled: data.gift.enabled, description: data.gift.message, style: templateGiftStyles[slug],
    recipients: Object.fromEntries((["bride", "groom"] as const).map((side) => [side,
      giftRecipientSchema.parse(data.gift.recipients?.[side] ?? { enabled: data.gift.demo, name: data.couple[side].fullName, avatar: data.couple[side].photo }),
    ])),
  });
  return {
    ...document, themeTokens, invitationTheme: theme, resolvedThemeVariant: theme.variant, weddingDate: document.weddingDate ?? data.couple.date,
    weddingEvents, galleryImages, giftSettings,
    liveWishes: document.liveWishes ?? liveWishesSettingsSchema.parse({
      enabled: document.effects.guestbook, hearts: document.effects.hearts,
      backgroundColor: !theme.custom && theme.variant === "original" ? data.theme.background : theme.tokens.wishBubbleBackground,
      textColor: !theme.custom && theme.variant === "original" ? data.theme.text : theme.tokens.wishBubbleText,
    }),
    gallerySettings: document.gallerySettings ?? gallerySettingsSchema.parse({ layout: moduleProfiles[slug].gallery, slideshow: slug === "the-eternity" }),
  };
}
export type ResolvedWeddingDocument = ReturnType<typeof resolveWeddingDocument>;
export function projectWeddingData(data: WeddingData, document: ResolvedWeddingDocument): WeddingData {
  const dateShift = new Date(document.weddingDate).getTime() - new Date(data.couple.date).getTime();
  const textData = projectTextFields(data, document);
  return { ...textData, presentation: document,
    theme: !document.invitationTheme.custom && document.resolvedThemeVariant === "original" ? textData.theme : {
      ...textData.theme, background: document.themeTokens.background, text: document.themeTokens.text, accent: document.themeTokens.accent,
    },
    couple: { ...textData.couple, date: document.weddingDate },
    rsvp: { ...textData.rsvp, ceremonySelectionEnabled: document.rsvpCeremonySelectionEnabled ?? data.rsvp.ceremonySelectionEnabled ?? false, deadline: document.textFields?.["rsvp:deadline"] ?? (dateShift === 0 ? data.rsvp.deadline : new Date(new Date(data.rsvp.deadline).getTime() + dateShift).toISOString()) },
    events: document.weddingEvents.filter((event) => event.visible), gallery: document.galleryImages };
}
