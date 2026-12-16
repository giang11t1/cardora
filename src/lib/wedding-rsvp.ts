import { z } from "zod";
import { rsvpStatusSchema } from "./guest-rsvp.ts";

const eventResponseSchema = z.object({
  eventId: z.string().min(1).max(80),
  attendeeCount: z.number().int().min(0),
  status: rsvpStatusSchema.optional(),
}).refine((event) => event.status === undefined || event.status === "confirmed" ? event.attendeeCount > 0 : event.attendeeCount === 0);

export const rsvpSubmissionSchema = z.object({
  guestName: z.string().trim().min(1).max(150),
  phone: z.string().trim().max(40).optional(),
  email: z.string().trim().max(254).refine((value) => !value || z.email().safeParse(value).success).optional(),
  attending: z.boolean(),
  events: z.array(eventResponseSchema).max(20),
  message: z.string().trim().max(300),
}).superRefine((entry, context) => {
  if (entry.attending && !entry.events.some((event) => !event.status || event.status === "confirmed")) {
    context.addIssue({ code: "custom", path: ["events"], message: "Chọn ít nhất một buổi lễ." });
  }
  if (!entry.attending && entry.events.some((event) => !event.status || event.status === "confirmed")) {
    context.addIssue({ code: "custom", path: ["events"], message: "Không chọn buổi lễ khi không tham dự." });
  }
  if (new Set(entry.events.map((event) => event.eventId)).size !== entry.events.length) {
    context.addIssue({ code: "custom", path: ["events"], message: "Mỗi buổi lễ chỉ được chọn một lần." });
  }
});

export const rsvpEntrySchema = rsvpSubmissionSchema.and(z.object({ id: z.string() }));
const legacyEntrySchema = z.object({
  id: z.string(),
  name: z.string().trim().min(1).max(60),
  attendance: z.enum(["yes", "no"]),
  guests: z.number().int().min(0).max(5),
  eventId: z.string(),
  message: z.string().max(300),
}).transform((entry) => ({
  id: entry.id,
  guestName: entry.name,
  attending: entry.attendance === "yes",
  events: entry.attendance === "yes" ? [{ eventId: entry.eventId, attendeeCount: entry.guests }] : [],
  message: entry.message,
})).pipe(rsvpEntrySchema);

export const rsvpSchema = z.array(z.union([rsvpEntrySchema, legacyEntrySchema]));
export type RsvpEntry = z.output<typeof rsvpEntrySchema>;

export function validateRsvpForWedding(entry: unknown, eventIds: readonly string[], maxGuests: number) {
  return rsvpSubmissionSchema.superRefine((response, context) => {
    response.events.forEach((event, index) => {
      if (!eventIds.includes(event.eventId)) {
        context.addIssue({ code: "custom", path: ["events", index, "eventId"], message: "Buổi lễ không hợp lệ." });
      }
      if (event.attendeeCount > maxGuests) {
        context.addIssue({ code: "custom", path: ["events", index, "attendeeCount"], message: "Số người vượt quá giới hạn." });
      }
    });
  }).safeParse(entry);
}

export function rsvpEventTotals(entries: readonly RsvpEntry[]) {
  const totals = new Map<string, number>();
  for (const entry of entries) {
    for (const event of entry.events) {
      if (event.status && event.status !== "confirmed") continue;
      totals.set(event.eventId, (totals.get(event.eventId) ?? 0) + event.attendeeCount);
    }
  }
  return totals;
}
