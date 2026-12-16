"use client";

import type { WeddingSection } from "@/lib/wedding";
import { templateAnimationProfiles } from "@/config/template-animation-profiles";
import { animationSchema } from "@/config/animation-presets";
import { useWeddingAnimation } from "./AnimationProvider";
import { AnimationSurface } from "./AnimatedElement";

export function AnimatedSection({ section, children }: { section: WeddingSection; children: React.ReactNode }) {
  const { slug, document, epoch } = useWeddingAnimation();
  const settings = animationSchema.parse({ ...templateAnimationProfiles[slug].section, ...document.sections[section] });
  const continuous = document.continuousSections?.[section];
  // A long gallery can be taller than the viewport divided by the configured threshold.
  const intersectionAmount = section === "gallery" ? 0 : undefined;
  return <div data-effect-section={section} style={{ display: "contents" }}><AnimationSurface key={`${epoch}:${JSON.stringify(settings)}`} intersectionAmount={intersectionAmount} config={{ ...settings, intensity: settings.intensity * document.effects.intensity * 2, enabled: settings.enabled && document.effects.scroll }}>{continuous ? <AnimationSurface intersectionAmount={intersectionAmount} config={{ ...continuous, intensity: continuous.intensity * document.effects.intensity * 2 }}>{children}</AnimationSurface> : children}</AnimationSurface></div>;
}
