import { z } from "zod";

export const defaultHeroImage = "/images/wedding-hero.jpg";
export const heroBackgroundSchema = z.object({
  visible: z.boolean().default(true),
  positionX: z.number().min(0).max(100).default(50),
  positionY: z.number().min(0).max(100).default(50),
  zoom: z.number().min(1).max(2).default(1),
  fit: z.enum(["cover", "contain"]).default("cover"),
  overlayColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#ffffff"),
  overlayMode: z.enum(["auto", "custom"]).optional(),
  overlayOpacity: z.number().min(0).max(0.9).default(0.15),
  brightness: z.number().min(0.5).max(1.5).default(1),
  blur: z.number().min(0).max(12).default(0),
  animation: z.enum(["none", "fade", "zoom"]).default("zoom"),
  vertical: z.enum(["top", "center", "bottom"]).default("center"),
  horizontal: z.enum(["left", "center", "right"]).default("center"),
});
export type HeroBackground = z.infer<typeof heroBackgroundSchema>;
export const defaultHeroBackground = heroBackgroundSchema.parse({});
export function heroBackgroundDefaults(slug: string): HeroBackground {
  return slug === "the-eternity" || slug === "our-film" ? { ...defaultHeroBackground, overlayMode: "auto", overlayColor: "#151a16", overlayOpacity: 0.55 } : { ...defaultHeroBackground, overlayMode: "auto" };
}
