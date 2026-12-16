"use client";

import { AnimatedElement, AnimationSurface } from "./AnimatedElement";
import { useWeddingAnimation } from "./AnimationProvider";

export function HeroInvitation({ children, className }: { children: React.ReactNode; className?: string }) {
  const { document } = useWeddingAnimation();
  const continuous = document.continuousSections?.hero;
  return <div data-effect-section="hero" style={{ display: "contents" }}><AnimatedElement animationId="hero-names" className={className} settings={document.sections.hero}>{continuous ? <AnimationSurface config={{ ...continuous, intensity: continuous.intensity * document.effects.intensity * 2 }}>{children}</AnimationSurface> : children}</AnimatedElement></div>;
}
