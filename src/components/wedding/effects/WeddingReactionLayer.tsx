"use client";

import { useEffect, useRef, useState } from "react";
import { Heart } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { useWeddingAnimation } from "../animation/AnimationProvider";

export const MAX_REACTION_PARTICLES = 24;
interface Particle { id: number; x: number; y: number; size: number; color: string; kind: number }
export function WeddingReactionLayer() {
  const [particles, setParticles] = useState<Particle[]>([]);
  const last = useRef(0);
  const next = useRef(0);
  const reduced = useReducedMotion();
  const { epoch, active } = useWeddingAnimation();
  useEffect(() => {
    if (!particles.length) return;
    const timer = setTimeout(() => setParticles([]), 2800);
    return () => clearTimeout(timer);
  }, [particles]);
  const burst = () => {
    if (performance.now() - last.current < 180) return;
    last.current = performance.now();
    if (reduced) return;
    setParticles((current) => [...current, ...Array.from({ length: 5 }, () => ({
      id: next.current++, x: (Math.random() - 0.5) * 170, y: -90 - Math.random() * 150,
      size: 15 + Math.random() * 18, color: ["#a63c56", "#c47785", "#a46e28", "#617b55"][Math.floor(Math.random() * 4)], kind: 0,
    }))].slice(-MAX_REACTION_PARTICLES));
  };
  useEffect(() => {
    window.addEventListener("hy-wish-sent", burst);
    return () => window.removeEventListener("hy-wish-sent", burst);
  });
  return <aside key={epoch} className={`wedding-reactions ${active ? "" : "effects-paused"}`} aria-hidden="true">
    <div className="reaction-particles" aria-hidden="true">{particles.map((particle) => {
      return <Heart key={particle.id} className="reaction-particle" size={particle.size} style={{ color: particle.color, "--particle-x": `${particle.x}px`, "--particle-y": `${particle.y}px` } as React.CSSProperties} onAnimationEnd={() => setParticles((current) => current.filter((item) => item.id !== particle.id))} />;
    })}</div>
  </aside>;
}
