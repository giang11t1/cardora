import { z } from "zod";

export const animationPresets = ["fade-in", "fade-up", "fade-down", "slide-left", "slide-right", "zoom-in", "zoom-out", "blur-reveal", "clip-reveal", "rotate-in", "parallax", "ken-burns", "stagger", "typewriter", "handwriting", "floating", "bounce", "page-flip", "svg-draw", "flower-bloom"] as const;
export const animationLabels: Record<typeof animationPresets[number], string> = {
  "fade-in": "Hiện dần", "fade-up": "Nâng nhẹ", "fade-down": "Hạ nhẹ", "slide-left": "Trượt trái", "slide-right": "Trượt phải",
  "zoom-in": "Phóng vào", "zoom-out": "Thu về", "blur-reveal": "Từ mờ đến rõ", "clip-reveal": "Mở khung ảnh",
  "rotate-in": "Xoay nhẹ", parallax: "Chiều sâu khi cuộn", "ken-burns": "Ảnh điện ảnh", stagger: "Lần lượt",
  typewriter: "Từng ký tự", handwriting: "Nét viết tay", floating: "Lơ lửng", bounce: "Nhún nhẹ", "page-flip": "Lật trang",
  "svg-draw": "Vẽ đường nét", "flower-bloom": "Hoa nở",
};
export const animationSchema = z.object({
  preset: z.enum(animationPresets).default("fade-up"),
  duration: z.number().min(0.1).max(12).default(0.8),
  delay: z.number().min(0).max(5).default(0),
  easing: z.enum(["easeOut", "easeInOut", "linear"]).default("easeOut"),
  direction: z.enum(["normal", "reverse", "alternate"]).default("normal"),
  trigger: z.enum(["on-load", "on-scroll", "on-click", "continuous"]).default("on-scroll"),
  repeat: z.number().int().min(0).max(10).default(0),
  threshold: z.number().min(0).max(0.8).default(0.12),
  intensity: z.number().min(0).max(1).default(0.5),
  enabled: z.boolean().default(true),
});
export type AnimationSettings = z.infer<typeof animationSchema>;
export const defaultAnimation = animationSchema.parse({});
export const openingStyles = ["envelope", "traditional-doors", "silk-curtain", "cinematic-intro", "magazine-cover", "illustrated-card", "none"] as const;
export type OpeningStyle = typeof openingStyles[number];
export const fallingPresets = ["snow", "hearts", "flowers", "stars", "confetti", "butterflies", "hearts-snow", "rose", "sparkles", "none"] as const;
export const fallingLabels: Record<typeof fallingPresets[number], string> = {
  snow: "Tuyết", hearts: "Trái tim", flowers: "Hoa", stars: "Sao", confetti: "Pháo giấy", butterflies: "Bướm", "hearts-snow": "Tim và tuyết", rose: "Cánh hoa hồng", sparkles: "Ánh sáng", none: "Không hiệu ứng",
};
export const fallingEffectsSchema = z.object({
  enabled: z.boolean().default(false), preset: z.enum(fallingPresets).default("hearts"),
  density: z.enum(["low", "medium", "high"]).default("medium"), speed: z.enum(["slow", "normal", "fast"]).default("slow"),
  size: z.number().min(0.5).max(2).default(1), opacity: z.number().min(0.1).max(1).default(0.8), loop: z.boolean().default(true),
});
export type FallingEffects = z.infer<typeof fallingEffectsSchema>;
export const effectsSchema = z.object({
  opening: z.enum(openingStyles).default("envelope"),
  hearts: z.boolean().default(true), petals: z.boolean().default(false), sparkles: z.boolean().default(false),
  butterflies: z.boolean().default(false), background: z.boolean().default(true), guestbook: z.boolean().default(true),
  scroll: z.boolean().default(true), intensity: z.number().min(0).max(1).default(0.5),
  falling: fallingEffectsSchema.optional(),
});
export type WeddingEffects = z.infer<typeof effectsSchema>;

export function resolveFallingEffects(effects: WeddingEffects): FallingEffects {
  if (effects.falling) return effects.falling;
  const preset = effects.butterflies ? "butterflies" : effects.petals ? "flowers" : effects.sparkles ? "sparkles" : effects.hearts ? "hearts" : "none";
  return fallingEffectsSchema.parse({ enabled: effects.background && preset !== "none", preset });
}

export function animationFrames(settings: AnimationSettings) {
  const distance = 12 + settings.intensity * 36;
  const sign = settings.direction === "reverse" ? -1 : 1;
  const visible = { opacity: 1, x: 0, y: 0, scale: 1, rotate: 0, rotateY: 0, filter: "blur(0px)", clipPath: "inset(0% 0% 0% 0%)" };
  const from = (() => {
    switch (settings.preset) {
      case "fade-in": return { opacity: 0 };
      case "fade-down": return { opacity: 0, y: -distance * sign };
      case "slide-left": return { opacity: 0, x: distance * sign };
      case "slide-right": return { opacity: 0, x: -distance * sign };
      case "zoom-in": return { opacity: 0, scale: 1 - settings.intensity * 0.18 };
      case "zoom-out": return { opacity: 0, scale: 1 + settings.intensity * 0.18 };
      case "blur-reveal": return { opacity: 0, filter: `blur(${Math.round(settings.intensity * 8)}px)` };
      case "clip-reveal": return { clipPath: `inset(0% ${sign > 0 ? 100 : 0}% 0% ${sign < 0 ? 100 : 0}%)` };
      case "rotate-in": return { opacity: 0, rotate: -8 * sign * settings.intensity, y: 12 };
      case "page-flip": return { opacity: 0, rotateY: -65 * sign };
      case "flower-bloom": return { opacity: 0, scale: 0.3, rotate: -30 * sign };
      case "ken-burns": return { scale: 1.08 + settings.intensity * 0.07 };
      case "floating": return { y: -distance / 3 };
      case "bounce": return { y: -distance / 2, scale: 0.98 };
      case "typewriter": case "handwriting": return { clipPath: "inset(0% 100% 0% 0%)" };
      default: return { opacity: 0, y: distance * sign };
    }
  })();
  return { from, to: visible };
}
