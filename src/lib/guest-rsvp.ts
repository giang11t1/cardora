import { z } from "zod";

export const publicRsvpFieldsSchema = z.object({
  fullName: z.string().trim().min(1).max(150),
  attending: z.boolean(),
  attendeeCount: z.number().int().min(0).max(100),
  guestSide: z.enum(["bride", "groom", "both"]),
});

export const publicRsvpResponseSchema = publicRsvpFieldsSchema.superRefine((entry, context) => {
  if ((entry.attending && entry.attendeeCount < 1) || (!entry.attending && entry.attendeeCount !== 0)) {
    context.addIssue({ code: "custom", path: ["attendeeCount"], message: "Số người tham dự không hợp lệ." });
  }
});

export const publicRsvpRequestSchema = publicRsvpFieldsSchema.extend({
  slug: z.string().min(3).max(60).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  submissionKey: z.string().uuid(),
  publicationId: z.string().uuid().optional(),
  eventResponses: z.array(z.object({
    eventId: z.string().min(1).max(80),
    attendeeCount: z.number().int().min(1).max(100),
  }).strict()).max(20).optional(),
}).strict().superRefine((entry, context) => {
  if ((entry.attending && entry.attendeeCount < 1) || (!entry.attending && entry.attendeeCount !== 0)) {
    context.addIssue({ code: "custom", path: ["attendeeCount"], message: "Số người tham dự không hợp lệ." });
  }
  if (!entry.attending && entry.eventResponses?.length) {
    context.addIssue({ code: "custom", path: ["eventResponses"], message: "Không chọn buổi lễ khi không tham dự." });
  }
  if (new Set(entry.eventResponses?.map((event) => event.eventId) ?? []).size !== (entry.eventResponses?.length ?? 0)) {
    context.addIssue({ code: "custom", path: ["eventResponses"], message: "Mỗi buổi lễ chỉ được chọn một lần." });
  }
});

export const localRsvpRecordSchema = publicRsvpResponseSchema.extend({
  id: z.string().uuid(),
  submittedAt: z.string().datetime({ offset: true }),
  eventResponses: z.array(z.object({ eventId: z.string().min(1).max(80), attendeeCount: z.number().int().min(1).max(100) })).max(20).optional(),
});

export function validatePublicRsvp(value: unknown, maxGuests: number) {
  return publicRsvpResponseSchema.superRefine((entry, context) => {
    if (entry.attending && entry.attendeeCount > maxGuests) {
      context.addIssue({ code: "custom", path: ["attendeeCount"], message: "Số người vượt quá giới hạn của thiệp." });
    }
  }).safeParse(value);
}

export const guestIdentitySchema = z.object({
  fullName: z.string().trim().min(1).max(150),
  phone: z.string().trim().max(40),
  email: z.string().trim().max(254).refine((value) => !value || z.email().safeParse(value).success),
});
export const rsvpStatusSchema = z.enum(["pending", "confirmed", "declined"]);
export type RsvpStatus = z.infer<typeof rsvpStatusSchema>;
export const rsvpStatusLabels: Record<RsvpStatus, string> = { pending: "Chờ phản hồi", confirmed: "Tham dự", declined: "Không tham dự" };
export const eventAssignmentSchema = z.object({
  eventId: z.string().min(1).max(80),
  status: rsvpStatusSchema,
  companionCount: z.number().int().min(0).max(100),
}).refine((item) => item.status === "confirmed" || item.companionCount === 0, "Chỉ nhập người đi cùng khi tham dự.");

export const guestResponseSchema = guestIdentitySchema.extend({
  events: z.array(eventAssignmentSchema).max(20),
  message: z.string().trim().max(300),
}).superRefine((value, context) => {
  if (new Set(value.events.map((event) => event.eventId)).size !== value.events.length) {
    context.addIssue({ code: "custom", path: ["events"], message: "Mỗi sự kiện chỉ được chọn một lần." });
  }
});

export function validateGuestResponse(value: unknown, eventIds: readonly string[], maximum: number) {
  return guestResponseSchema.superRefine((entry, context) => {
    entry.events.forEach((event, index) => {
      if (!eventIds.includes(event.eventId)) context.addIssue({ code: "custom", path: ["events", index], message: "Sự kiện không hợp lệ." });
      if (event.companionCount > maximum) context.addIssue({ code: "custom", path: ["events", index], message: "Số người đi cùng vượt quá giới hạn." });
    });
  }).safeParse(value);
}
