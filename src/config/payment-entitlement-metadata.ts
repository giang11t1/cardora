import type { TemplateSlug } from "../lib/catalog";
import type { PaymentPlanKey } from "../lib/payment-plans";
import type {
  animationPresets,
  fallingPresets,
  openingStyles,
} from "./animation-presets";

export type MinimumPlanMetadata = Readonly<{
  minimumPlan: PaymentPlanKey | null;
}>;

type AnimationPreset = typeof animationPresets[number];
type OpeningPreset = typeof openingStyles[number];
type FallingPreset = typeof fallingPresets[number];

export const templatePlanMetadata: Readonly<
  Record<TemplateSlug, MinimumPlanMetadata>
> = {
  "the-reunion": { minimumPlan: "basic" },
  "hy-su": { minimumPlan: "basic" },
  "dear-love": { minimumPlan: "basic" },
  "just-married": { minimumPlan: "basic" },

  "the-eternity": { minimumPlan: "premium" },
  "the-dear-my-love": { minimumPlan: "premium" },
  "moonlit-garden": { minimumPlan: "premium" },
  "love-letter": { minimumPlan: "premium" },
  "our-film": { minimumPlan: "premium" },
  "the-vow": { minimumPlan: "premium" },
  "secret-garden": { minimumPlan: "premium" },
  amour: { minimumPlan: "premium" },
};

export const effectPlanMetadata: Readonly<{
  animation: Readonly<
    Record<AnimationPreset, MinimumPlanMetadata>
  >;
  opening: Readonly<
    Record<OpeningPreset, MinimumPlanMetadata>
  >;
  falling: Readonly<
    Record<FallingPreset, MinimumPlanMetadata>
  >;
}> = {
  animation: {
    "fade-in": { minimumPlan: "basic" },
    "fade-up": { minimumPlan: "basic" },
    "fade-down": { minimumPlan: "basic" },
    "slide-left": { minimumPlan: "basic" },
    "slide-right": { minimumPlan: "basic" },
    "zoom-in": { minimumPlan: "basic" },
    "zoom-out": { minimumPlan: "basic" },

    "blur-reveal": { minimumPlan: "premium" },
    "clip-reveal": { minimumPlan: "premium" },
    "rotate-in": { minimumPlan: "premium" },
    parallax: { minimumPlan: "premium" },
    "ken-burns": { minimumPlan: "premium" },
    stagger: { minimumPlan: "premium" },
    typewriter: { minimumPlan: "premium" },
    floating: { minimumPlan: "premium" },
    bounce: { minimumPlan: "premium" },

    handwriting: { minimumPlan: "luxury" },
    "page-flip": { minimumPlan: "luxury" },
    "svg-draw": { minimumPlan: "luxury" },
    "flower-bloom": { minimumPlan: "luxury" },
  },

  opening: {
    envelope: { minimumPlan: "basic" },
    "traditional-doors": { minimumPlan: "basic" },

    "silk-curtain": { minimumPlan: "premium" },
    "magazine-cover": { minimumPlan: "premium" },
    "illustrated-card": { minimumPlan: "premium" },

    "cinematic-intro": { minimumPlan: "luxury" },

    none: { minimumPlan: null },
  },

  falling: {
    snow: { minimumPlan: "basic" },
    hearts: { minimumPlan: "basic" },
    flowers: { minimumPlan: "basic" },

    stars: { minimumPlan: "premium" },
    confetti: { minimumPlan: "premium" },
    "hearts-snow": { minimumPlan: "premium" },
    rose: { minimumPlan: "premium" },

    butterflies: { minimumPlan: "luxury" },
    sparkles: { minimumPlan: "luxury" },

    none: { minimumPlan: null },
  },
};
