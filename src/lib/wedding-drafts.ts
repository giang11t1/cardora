import { z } from "zod";
import { getTemplate, type TemplateInfo } from "./catalog.ts";
import { weddingForTemplate } from "./wedding.ts";
import { templateSlugSchema } from "./template-schema.ts";
import { defaultPresentation, weddingPresentationSchema } from "./wedding-document.ts";
import { resolveThemeVariant } from "./template-themes.ts";
import { eventSchema } from "./wedding-modules.ts";
import { giftRecipientsSchema } from "./wedding-gifts.ts";
import { templatePlanMetadata } from "../config/payment-entitlement-metadata.ts";

const person = z.object({ name: z.string().min(1), fullName: z.string(), introduction: z.string(), photo: z.string() });
const visibility = z.object({
  hero: z.boolean(), countdown: z.boolean(), couple: z.boolean(), story: z.boolean(), gallery: z.boolean(),
  events: z.boolean(), rsvp: z.boolean(), guestbook: z.boolean(), gift: z.boolean(), closing: z.boolean(),
});
export const weddingDataSchema = z.object({
  id: z.string().min(1),
  couple: z.object({ bride: person, groom: person, headline: z.string(), date: z.string().datetime({ offset: true }), heroImage: z.string(), closingMessage: z.string() }),
  events: z.array(eventSchema).min(1).max(20),
  loveStory: z.array(z.object({ id: z.string().optional(), date: z.string(), title: z.string(), description: z.string(), image: z.string() })),
  gallery: z.array(z.object({ src: z.string(), alt: z.string() })),
  theme: z.object({ accent: z.string().regex(/^#[\da-f]{6}$/i), background: z.string(), text: z.string() }),
  music: z.object({ enabled: z.boolean(), title: z.string(), source: z.string() }),
  rsvp: z.object({ enabled: z.boolean(), maxGuests: z.number(), deadline: z.string().datetime({ offset: true }), ceremonySelectionEnabled: z.boolean().optional() }),
  guestbook: z.object({ enabled: z.boolean(), entries: z.array(z.object({ id: z.string(), name: z.string(), message: z.string() })) }),
  gift: z.object({ enabled: z.boolean(), message: z.string(), qrPayload: z.string(), demo: z.boolean(), recipients: giftRecipientsSchema.optional() }),
  sections: visibility,
  presentation: weddingPresentationSchema.optional(),
});
export const weddingDraftRecordSchema = z.object({
  version: z.literal(1), id: z.string().uuid(), templateSlug: templateSlugSchema,
  createdAt: z.string().datetime(), wedding: weddingDataSchema,
}).refine((record) => record.wedding.id === record.id);
export const nullableWeddingDraftSchema = weddingDraftRecordSchema.nullable();
export type WeddingDraftRecord = z.infer<typeof weddingDraftRecordSchema>;
export const draftRecordKey = (id: string) => `hy:wedding-draft:${id}:v1`;
export const isDraftId = (id: string) => z.string().uuid().safeParse(id).success;

export function freshInvitationWedding(template: TemplateInfo) {
  const wedding = structuredClone(weddingForTemplate(template));
  wedding.gift = { ...wedding.gift, enabled: false, demo: false, qrPayload: "", recipients: undefined, message: "Sự hiện diện của bạn là món quà quý giá nhất." };
  wedding.guestbook.entries = [];
  if (templatePlanMetadata[template.slug].minimumPlan === "basic") {
    wedding.rsvp.enabled = false;
    wedding.sections.rsvp = false;
  }
  return wedding;
}

export function createWeddingDraft(template: TemplateInfo, storage: Pick<Storage, "getItem" | "setItem">, id = crypto.randomUUID(), createdAt = new Date().toISOString(), variant?: string): WeddingDraftRecord {
  if (!getTemplate(template.slug)) throw new Error("Mẫu thiệp không tồn tại.");
  const wedding = freshInvitationWedding(template);
  const record = weddingDraftRecordSchema.parse({
    version: 1, id, templateSlug: template.slug, createdAt,
    wedding: { ...wedding, id,
      ...(variant ? { presentation: { ...defaultPresentation(template.slug), themeVariant: resolveThemeVariant(template.slug, variant).id } } : {}),
    },
  });
  if (storage.getItem(draftRecordKey(id)) !== null) throw new Error("Mã bản nháp đã tồn tại. Vui lòng thử lại.");
  storage.setItem(draftRecordKey(id), JSON.stringify(record));
  return record;
}
