import { z } from "zod";
import type { TemplateSlug } from "./catalog";

export const DEFAULT_TIMEZONE = "Asia/Ho_Chi_Minh";
export const plainText = (max: number) => z.string().trim().max(max).refine((value) => !/[<>\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value), "Không dùng thẻ HTML hoặc ký tự điều khiển.");
export const timezoneSchema = z.string().refine((value) => {
  try { new Intl.DateTimeFormat("vi-VN", { timeZone: value }).format(); return true; } catch { return false; }
}, "Múi giờ IANA không hợp lệ.");
export function isGoogleMapsUrl(value: string, embed = false): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return false;
    if (embed) {
      if (!["www.google.com", "maps.google.com"].includes(url.hostname)) return false;
      if (url.pathname === "/maps/embed") return !!url.searchParams.get("pb") && !url.searchParams.has("key");
      return url.hostname === "maps.google.com" && url.pathname === "/maps" &&
        url.searchParams.getAll("q").length === 1 && !!url.searchParams.get("q")?.trim() &&
        url.searchParams.getAll("output").length === 1 && url.searchParams.get("output") === "embed" &&
        [...url.searchParams.keys()].every((key) => key === "q" || key === "output");
    }
    return (["www.google.com", "maps.google.com", "google.com"].includes(url.hostname) && /^\/maps(?:\/|$)/.test(url.pathname)) ||
      (url.hostname === "maps.app.goo.gl" && url.pathname.length > 1);
  } catch { return false; }
}
const mapsUrl = z.string().max(8000).refine((value) => !value || isGoogleMapsUrl(value), "Chỉ nhận liên kết HTTPS Google Maps.");
const embedUrl = z.string().max(8000).refine((value) => !value || isGoogleMapsUrl(value, true), "Dùng URL https://www.google.com/maps/embed?pb=… từ tính năng Nhúng bản đồ.");

export function isPublicInvitationAssetUrl(value: string): boolean {
    const prefix = "/api/public-invitation-asset?path=";

    if (!value.startsWith(prefix)) return false;

    try {
        const [encodedPath, publication] = value.slice(prefix.length).split("&");
        const path = decodeURIComponent(encodedPath);

        const validPath =
            /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp|mp3|wav|ogg|m4a)$/.test(path);
        const validPublication = publication === undefined ||
            /^publication_id=[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(publication);
        return (
            validPath && validPublication &&
            value === `${prefix}${encodeURIComponent(path)}${publication ? `&${publication}` : ""}`
        );
    } catch {
        return false;
    }
}

export const imageSourceSchema = z.string().refine((value) => {
    if (
        /^\/images\/[\w-]+\.(jpg|jpeg|png|webp)$/.test(value) ||
        /^\/images\/moonlit-editorial\/(?:couple|horizon|silk|moonlight|garden-candles)\.webp$/.test(value) ||
        /^\/images\/dear-my-love\/(?:embrace|dance|ribbon|joy|portrait|bride|groom)\.webp$/.test(value) ||
        /^local-image:[0-9a-f-]{36}$/.test(value)
    ) {
        return true;
    }

    // Accept strictly formatted public invitation asset URLs.
    if (isPublicInvitationAssetUrl(value)) {
        return true;
    }

    try {
        const parsed = new URL(value);
        const configured = process.env.NEXT_PUBLIC_SUPABASE_URL;

        return (
            !!configured &&
            parsed.origin === new URL(configured).origin &&
            /^\/storage\/v1\/object\/sign\/invitation-assets\/[a-f0-9-]{36}\/[a-f0-9-]{36}\/[a-f0-9-]{36}\.(?:jpg|png|webp|mp3|wav|ogg|m4a)$/.test(parsed.pathname) &&
            parsed.searchParams.has("token")
        );
    } catch {
        return false;
    }
}, "Ảnh phải là ảnh mẫu hoặc tệp đã xác thực trên thiết bị.");
export const eventSchema = z.object({
  id: z.string().min(1).max(80), family: z.enum(["bride", "groom", "both"]),
  customText: z.object({ title: z.boolean().optional(), venue: z.boolean().optional() }).optional(),
  kind: z.enum(["engagement", "bride", "groom", "reception", "custom"]).default("custom"),
  title: plainText(150).refine(Boolean), date: z.string().datetime({ offset: true }),
  timezone: timezoneSchema.default(DEFAULT_TIMEZONE), durationMinutes: z.number().int().min(15).max(1440).default(120),
  venue: plainText(150).refine(Boolean), address: plainText(500).refine(Boolean),
  latitude: z.number().min(-90).max(90).nullable().default(null),
  longitude: z.number().min(-180).max(180).nullable().default(null),
  mapsUrl: mapsUrl.default(""), embedUrl: embedUrl.default(""),
  mapEmbedSource: z.enum(["manual", "generated"]).optional(),
  image: imageSourceSchema.optional(), description: plainText(1000).default(""),
  visible: z.boolean().default(true), mapVisible: z.boolean().default(true),
}).refine((event) => (event.latitude === null) === (event.longitude === null), "Nhập cả vĩ độ và kinh độ.");
export type WeddingEvent = z.infer<typeof eventSchema>;
export const galleryLayouts = ["grid", "masonry", "carousel", "polaroid", "filmstrip", "scrapbook", "editorial", "slideshow"] as const;
export const galleryLayoutLabels: Record<typeof galleryLayouts[number], string> = { grid: "Lưới ảnh", masonry: "Xếp gạch", carousel: "Băng chuyền", polaroid: "Ảnh Polaroid", filmstrip: "Dải phim", scrapbook: "Sổ kỷ niệm", editorial: "Tạp chí", slideshow: "Trình chiếu toàn màn hình" };
export const galleryImageSchema = z.object({
  id: z.string().min(1).max(80), src: imageSourceSchema, alt: plainText(250).refine(Boolean),
  customText: z.object({ alt: z.boolean().optional() }).optional(),
  caption: plainText(300).default(""), focalX: z.number().min(0).max(100).default(50), focalY: z.number().min(0).max(100).default(50),
  crop: z.enum(["cover", "contain"]).default("cover"), aspectRatio: z.number().min(0.4).max(2.5).default(0.75),
});
export type GalleryImage = z.infer<typeof galleryImageSchema>;
export const gallerySettingsSchema = z.object({
  layout: z.enum(galleryLayouts).default("grid"), columns: z.number().int().min(1).max(4).default(3),
  aspectRatio: z.number().min(0.4).max(2.5).nullable().default(null),
  animation: z.enum(["profile", "fade-up", "rotate-in", "clip-reveal", "flower-bloom", "none"]).default("profile"),
  slideshow: z.boolean().default(false), interval: z.number().int().min(3).max(20).default(5),
});
export type GallerySettings = z.infer<typeof gallerySettingsSchema>;
export const calendarSettingsSchema = z.object({
  lunar: z.boolean().default(true), countdown: z.boolean().default(true),
  style: z.enum(["profile", "classic", "handwritten", "minimal"]).default("profile"),
  timezone: timezoneSchema.default(DEFAULT_TIMEZONE),
});
export const venueSettingsSchema = z.object({ embed: z.boolean().default(true), photos: z.boolean().default(true) });
export const moduleProfiles: Record<TemplateSlug, { gallery: GallerySettings["layout"]; music: string; venue: string }> = {
  "the-dear-my-love": { gallery: "editorial", music: "Romantic Piano", venue: "postcard" },
  "moonlit-garden": { gallery: "editorial", music: "Romantic Piano", venue: "botanical" },
  "hy-su": { gallery: "grid", music: "Traditional Wedding", venue: "traditional" },
  "love-letter": { gallery: "scrapbook", music: "Romantic Piano", venue: "postcard" },
  "dear-love": { gallery: "polaroid", music: "Acoustic Love", venue: "minimal" },
  "our-film": { gallery: "filmstrip", music: "Cinematic", venue: "cinematic" },
  "just-married": { gallery: "scrapbook", music: "Happy Wedding", venue: "journey" },
  "the-vow": { gallery: "editorial", music: "Romantic Jazz", venue: "editorial" },
  "secret-garden": { gallery: "masonry", music: "Soft Piano", venue: "botanical" },
  amour: { gallery: "carousel", music: "Romantic Instrumental", venue: "rose" },
  "the-eternity": { gallery: "slideshow", music: "Violin Instrumental", venue: "luxury" },
};
export const weddingSections = ["hero", "countdown", "couple", "story", "gallery", "events", "rsvp", "guestbook", "gift", "closing"] as const;
export function directionsUrl(event: Pick<WeddingEvent, "address" | "latitude" | "longitude"> & Partial<Pick<WeddingEvent, "mapsUrl">>): string {
  if (event.mapsUrl && isGoogleMapsUrl(event.mapsUrl)) return event.mapsUrl;
  const destination = event.latitude !== null && event.longitude !== null ? `${event.latitude},${event.longitude}` : event.address;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
}
export function reorderItems<T extends { id: string }>(items: readonly T[], activeId: string, overId: string): T[] {
  const from = items.findIndex((item) => item.id === activeId);
  const to = items.findIndex((item) => item.id === overId);
  if (from < 0 || to < 0) throw new Error("Không tìm thấy mục cần sắp xếp.");
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
