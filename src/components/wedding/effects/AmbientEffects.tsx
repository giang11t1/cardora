"use client";

import type { CSSProperties } from "react";
import { useReducedMotion } from "motion/react";
import { resolveFallingEffects } from "@/config/animation-presets";
import { useWeddingAnimation } from "../animation/AnimationProvider";
import { FallingEffectAsset, fallingEffectAssets } from "./FallingEffectAsset";

const fraction = (index: number, salt: number) => {
  const value = Math.sin((index + 1) * 127.1 + salt * 311.7) * 43758.5453;
  return value - Math.floor(value);
};
const cssNumber = (value: number, precision = 3) => Number(value.toFixed(precision)).toString();

export function AmbientEffects() {
  const { document, active } = useWeddingAnimation();
  const reduced = useReducedMotion();
  const config = resolveFallingEffects(document.effects);
  if (reduced || !config.enabled || config.preset === "none") return null;
  const count = { low: 8, medium: 16, high: 26 }[config.density];
  const speed = { slow: 1.35, normal: 1, fast: 0.7 }[config.speed];
  return <div key={`${config.preset}:${config.loop}`} className={`wedding-ambient ${!active ? "effects-paused" : ""}`} data-falling-effect={config.preset} aria-hidden="true">
    {Array.from({ length: count }, (_, index) => {
      const duration = (9 + fraction(index, 2) * 8) * speed;
      const assets = fallingEffectAssets[config.preset];
      const kind = assets[index % assets.length];
      const [minSize, range] = kind === "flowers" ? [18, 14] : kind === "confetti" ? index % 4 === 0 ? [28, 12] : [12, 12] : kind === "butterflies" ? [24, 16] : [24, 18];
      return <span key={index} className={`falling-particle falling-${kind}`} style={{
        left: `${cssNumber(2 + fraction(index, 1) * 94, 4)}%`, fontSize: `${cssNumber((minSize + fraction(index, 3) * range) * config.size)}px`,
        "--drift": `${cssNumber((fraction(index, 4) - 0.5) * 100)}px`, "--turn": `${Math.round((fraction(index, 5) - 0.5) * 540)}deg`,
        "--particle-opacity": cssNumber(config.opacity * (0.65 + fraction(index, 6) * 0.35)),
        animationDelay: `${cssNumber(config.loop ? -fraction(index, 7) * duration : fraction(index, 7) * 2)}s`,
        animationDuration: `${cssNumber(duration)}s`, animationIterationCount: config.loop ? "infinite" : 1,
      } as CSSProperties}><span className="falling-art"><FallingEffectAsset preset={kind} index={index} /></span></span>;
    })}
  </div>;
}
