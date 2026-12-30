import { z } from "zod";
import { DEFAULT_TIMEZONE, galleryImageSchema, imageSourceSchema, isGoogleMapsUrl, plainText, timezoneSchema } from "./wedding-modules.ts";
import { musicSettingsSchema } from "./wedding-audio.ts";
import { imageTransformSchema, type ImageTransform } from "./image-transform.ts";
import type { InvitationImage } from "./invitation-images";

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
  embedUrl: z.string().max(8000).refine((value) => !value || isGoogleMapsUrl(value, true), "URL nhúng Google Maps không hợp lệ.").optional(),
  resolvedMapsUrl: z.string().max(8000).refine((value) => !value || isGoogleMapsUrl(value), "Liên kết Google Maps không hợp lệ.").optional(),
  mapSource: z.string().max(8000).optional(),
}).strict();

const reunionImageSchema = galleryImageSchema.extend({
  customText: z.object({ alt: z.boolean().optional() }).strict().optional(),
  transform: imageTransformSchema.extend({ source: imageSourceSchema.optional() }).strict().optional(),
}).strict();

export const reunionPhotoDefaults = {
  letter: galleryImageSchema.parse({ id: "letter", src: "/images/reunion/notebooks.webp", alt: "Một trang lưu bút còn thương", aspectRatio: 1.4 }),
  schedule: galleryImageSchema.parse({ id: "schedule", src: "/images/reunion/corridor.webp", alt: "Lối quen đưa mình trở lại", aspectRatio: 1.4 }),
  memories: galleryImageSchema.parse({ id: "memories", src: "/images/reunion/courtyard.webp", alt: "Hẹn bạn dưới mái trường xưa", aspectRatio: 1.4 }),
  footer: galleryImageSchema.parse({ id: "footer", src: "/images/reunion/alumni.webp", alt: "Dành thời gian cho nhau", aspectRatio: 1.4 }),
};
export type ReunionPhotoSlot = keyof typeof reunionPhotoDefaults;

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
  photos: z.object({
    letter: reunionImageSchema.optional(), schedule: reunionImageSchema.optional(),
    memories: reunionImageSchema.optional(), footer: reunionImageSchema.optional(),
  }).strict().optional(),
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
  music: musicSettingsSchema.optional(),
}).strict();
export const reunionDraftKey = (id: string) => `hy:reunion-draft:${id}:v1`;

export function reunionImages(content: ReunionContent): (InvitationImage & { transform?: ImageTransform })[] {
  const defaults = defaultReunionContent();
  return [
    ...(content.cover ? [{ ...content.cover, id: "hero", section: "Trang bìa", defaultSrc: defaults.cover!.src }] : []),
    ...Object.entries(reunionPhotoDefaults).map(([key, fallback]) => {
      const slot = key as ReunionPhotoSlot;
      return { ...(content.photos?.[slot] ?? fallback), id: slot, section: fallback.alt, defaultSrc: fallback.src };
    }),
    ...content.gallery.map((image) => ({ ...image, id: `gallery:${image.id}`, section: "Album ảnh",
      defaultSrc: defaults.gallery.find((original) => original.id === image.id)?.src ?? image.src })),
  ];
}

export function updateReunionImage(content: ReunionContent, id: string, update: (image: ReunionContent["gallery"][number]) => ReunionContent["gallery"][number]): ReunionContent {
  if (id === "hero") return { ...content, cover: update(content.cover ?? defaultReunionContent().cover!) };
  if (id.startsWith("gallery:") && content.gallery.some((image) => `gallery:${image.id}` === id)) {
    return { ...content, gallery: content.gallery.map((image) => `gallery:${image.id}` === id ? update(image) : image) };
  }
  if (Object.hasOwn(reunionPhotoDefaults, id)) {
    const slot = id as ReunionPhotoSlot;
    return { ...content, photos: { ...content.photos, [slot]: update(content.photos?.[slot] ?? reunionPhotoDefaults[slot]) } };
  }
  throw new Error("Ảnh không còn trong thiệp.");
}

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
    cover: { id: "cover", src: "/images/reunion/courtyard.webp", alt: "Sân trường Việt Nam trong nắng hè", aspectRatio: 1.4 },
    gallery: [
      { id: "school-days", src: "/images/reunion/school-friends.webp", alt: "Bạn bè thời áo trắng", caption: "Những ngày áo trắng", aspectRatio: 1.2 },
      { id: "classroom-memory", src: "/images/reunion/wooden-classroom.webp", alt: "Lớp học và những dãy bàn gỗ", caption: "Chỗ ngồi năm ấy", aspectRatio: 1.3 },
      { id: "summer-flowers", src: "/images/reunion/flamboyant.webp", alt: "Hoa phượng đỏ mùa hè", caption: "Mùa phượng vẫn còn đây", aspectRatio: 1 },
      { id: "class-photo", src: "/images/reunion/class-group.webp", alt: "Tấm ảnh lớp lưu niệm", caption: "Một tấm ảnh, bao gương mặt thương", aspectRatio: 1.8 },
      { id: "notebook-memory", src: "/images/reunion/notebooks.webp", alt: "Những cuốn sổ lưu niệm", caption: "Lời hẹn trong trang vở", aspectRatio: 1.2 },
      { id: "reunion-memory", src: "/images/reunion/alumni.webp", alt: "Một buổi gặp gỡ bên hiên quán", caption: "Dành thời gian cho nhau", aspectRatio: 1.3 },
    ],
    closingMessage: "Thanh xuân không trở lại, nhưng chúng ta có thể.",
    organizerName: "Ban liên lạc", organizerContact: "",
  });
}
