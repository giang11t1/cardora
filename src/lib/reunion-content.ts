import { z } from "zod";
import { DEFAULT_TIMEZONE, galleryImageSchema, isGoogleMapsUrl, plainText, timezoneSchema } from "./wedding-modules.ts";

const requiredText = (max: number) => plainText(max).refine(Boolean, "Vui lòng nhập nội dung.");
const itemId = z.string().min(1).max(80);

export const reunionScheduleItemSchema = z.object({
  id: itemId,
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Giờ phải có định dạng HH:mm."),
  title: requiredText(150),
}).strict();

export const reunionLocationSchema = z.object({
  id: itemId,
  name: requiredText(150),
  address: requiredText(500),
  date: z.string().datetime({ offset: true }),
  mapsUrl: z.string().max(8000).refine((value) => !value || isGoogleMapsUrl(value), "Chỉ nhận liên kết HTTPS Google Maps.").default(""),
}).strict();

const reunionImageSchema = galleryImageSchema.extend({
  customText: z.object({ alt: z.boolean().optional() }).strict().optional(),
}).strict();

export const reunionContentSchema = z.object({
  version: z.literal(1),
  className: requiredText(120),
  schoolName: requiredText(150),
  academicYears: requiredText(80),
  anniversary: requiredText(150),
  eventTitle: requiredText(150).default("Thư mời họp lớp"),
  date: z.string().datetime({ offset: true }),
  timezone: timezoneSchema.default(DEFAULT_TIMEZONE),
  invitationLetter: requiredText(4000),
  schedule: z.array(reunionScheduleItemSchema).max(50),
  locations: z.array(reunionLocationSchema).min(1).max(20),
  gallery: z.array(reunionImageSchema).max(100),
  cover: reunionImageSchema.optional(),
  closingMessage: requiredText(1000),
  organizerName: plainText(150),
  organizerContact: plainText(300),
}).strict().superRefine((content, context) => {
  for (const field of ["schedule", "locations", "gallery"] as const) {
    const ids = content[field].map((item) => item.id);
    if (new Set(ids).size !== ids.length) {
      context.addIssue({ code: "custom", path: [field], message: "Mã mục phải khác nhau." });
    }
  }
});

export type ReunionContent = z.infer<typeof reunionContentSchema>;
export const reunionDraftSchema = z.object({
  version: z.literal(1), id: z.string().uuid(), templateSlug: z.literal("the-reunion"),
  content: reunionContentSchema, title: plainText(80).refine(Boolean),
  themeVariant: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/).default("original"),
}).strict();
export const reunionDraftKey = (id: string) => `hy:reunion-draft:${id}:v1`;

export function defaultReunionContent(): ReunionContent {
  return reunionContentSchema.parse({
    version: 1, className: "Lớp 12A1", schoolName: "Trường THPT thân yêu",
    academicYears: "2009 – 2012", anniversary: "15 năm gặp lại",
    eventTitle: "Thư mời họp lớp", date: "2028-07-01T08:00:00+07:00",
    invitationLetter: "Gửi bạn, người bạn của thanh xuân...\n\nNăm tháng có thể đi qua, nhưng những ký ức dưới mái trường xưa vẫn luôn còn đó. Hẹn bạn một ngày trở về, để chúng ta lại được gọi nhau bằng những cái tên thân thuộc.",
    schedule: [
      { id: "school", time: "08:00", title: "Trở về trường xưa" },
      { id: "teachers", time: "09:00", title: "Gặp gỡ thầy cô" },
      { id: "photos", time: "10:00", title: "Chụp ảnh lưu niệm" },
      { id: "meal", time: "11:30", title: "Tiệc họp lớp" },
    ],
    locations: [{ id: "school", name: "Trường THPT thân yêu", address: "Hà Nội", date: "2028-07-01T08:00:00+07:00" }],
    cover: { id: "cover", src: "/images/reunion/classroom.webp", alt: "Lớp học ở Hà Nội", aspectRatio: 1.5 },
    gallery: [],
    closingMessage: "Thanh xuân không trở lại, nhưng chúng ta có thể.",
    organizerName: "Ban liên lạc", organizerContact: "",
  });
}
