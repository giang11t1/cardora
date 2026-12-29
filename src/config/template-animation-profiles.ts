import type { TemplateSlug } from "../lib/catalog";
import { animationSchema, effectsSchema, type AnimationSettings, type OpeningStyle, type WeddingEffects } from "./animation-presets.ts";

interface TemplateAnimationProfile {
  opening: OpeningStyle;
  section: AnimationSettings;
  heading: AnimationSettings;
  photo: AnimationSettings;
  effects: WeddingEffects;
}
const preset = (name: AnimationSettings["preset"], duration = 0.9): AnimationSettings => animationSchema.parse({ preset: name, duration });
function profile(opening: OpeningStyle, section: AnimationSettings["preset"], heading: AnimationSettings["preset"], photo: AnimationSettings["preset"], effects: Partial<WeddingEffects>): TemplateAnimationProfile {
  return { opening, section: preset(section), heading: preset(heading, 1.2), photo: preset(photo, photo === "ken-burns" ? 9 : 1.1), effects: effectsSchema.parse({ opening, ...effects }) };
}
export const templateAnimationProfiles: Record<TemplateSlug, TemplateAnimationProfile> = {
  "the-reunion": profile("none", "fade-in", "fade-in", "fade-in", {}),
  "the-dear-my-love": profile("envelope", "fade-up", "fade-in", "fade-in", { intensity: 0.2, falling: { enabled: true, preset: "hearts", density: "low", speed: "slow", size: 0.5, opacity: 0.3, loop: true } }),
  "moonlit-garden": profile("illustrated-card", "fade-up", "fade-in", "zoom-in", { falling: { enabled: true, preset: "stars", density: "low", speed: "slow", size: 0.7, opacity: 0.55, loop: true }, intensity: 0.2 }),
  "hy-su": profile("traditional-doors", "zoom-in", "fade-in", "fade-up", { petals: true }),
  "the-eternity": profile("silk-curtain", "blur-reveal", "fade-down", "zoom-out", { sparkles: false, falling: { enabled: true, preset: "stars", density: "medium", speed: "slow", size: 1, opacity: 0.8, loop: true }, intensity: 0.3 }),
  "dear-love": profile("envelope", "fade-up", "fade-in", "zoom-in", { hearts: true, intensity: 0.25 }),
  "love-letter": profile("envelope", "slide-right", "typewriter", "fade-in", { petals: true }),
  "our-film": profile("magazine-cover", "clip-reveal", "typewriter", "ken-burns", { hearts: false, intensity: 0.35 }),
  "just-married": profile("envelope", "fade-up", "fade-up", "fade-up", { hearts: true }),
  "the-vow": profile("magazine-cover", "clip-reveal", "stagger", "clip-reveal", { hearts: false, intensity: 0.35 }),
  "secret-garden": profile("illustrated-card", "rotate-in", "fade-down", "zoom-in", { petals: true, falling: { enabled: true, preset: "flowers", density: "medium", speed: "slow", size: 1, opacity: 0.8, loop: true } }),
  amour: profile("envelope", "blur-reveal", "typewriter", "zoom-out", { hearts: true, petals: true }),
};
