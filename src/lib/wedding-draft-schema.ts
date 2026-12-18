import { z } from "zod";

export const sectionSchema = z.enum(["hero", "countdown", "couple", "story", "gallery", "events", "rsvp", "guestbook", "gift", "closing"]);
export const draftSchema = z.object({
  brideName: z.string().trim().min(1).max(60),
  groomName: z.string().trim().min(1).max(60),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
    const parsed = new Date(`${value}T12:00:00+07:00`);
    return Number.isFinite(parsed.getTime()) && new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(parsed) === value;
  }),
  headline: z.string().trim().min(1).max(160),
  customHeadline: z.boolean().optional(),
  events: z.array(z.object({ id: z.string(), venue: z.string().trim().min(1).max(150), address: z.string().trim().min(1).max(500) })).min(1).max(20),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  music: z.boolean(),
  rsvpEnabled: z.boolean().optional(),
  realGiftDefaults: z.literal(true).optional(),
  visibleSections: z.array(sectionSchema),
});
export const liveDraftSchema = draftSchema.extend({
  brideName: z.string().max(60),
  groomName: z.string().max(60),
  headline: z.string().max(160),
});
export type WeddingDraft = z.infer<typeof draftSchema>;
