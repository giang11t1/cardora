"use client";

import type { GiftSettings } from "@/lib/wedding-gifts";

export function GiftParticleEffects({ style }: { style: GiftSettings["style"] }) {
  return <span className={`gift-particles gift-particles-${style}`} aria-hidden="true">{Array.from({ length: 12 }, (_, index) =>
    <svg key={index} viewBox="0 0 24 24" style={{ "--gift-x": `${Math.cos(index * Math.PI / 6) * 125}px`, "--gift-y": `${Math.sin(index * Math.PI / 6) * 100 - 65}px`, "--gift-turn": `${index * 47}deg` } as React.CSSProperties}>
      {index % 2 === 0 || style === "heart" || style === "pastel" ? <path d="M12 21C-7 9 3-4 12 5C21-4 31 9 12 21Z" /> :
        style === "botanical" ? <path d="M12 12C-8-9 0 29 12 12C32-9 24 29 12 12ZM12 10V23" /> :
          style === "traditional" || style === "letter" ? <path d="M12 12C-2 2 2-4 12 6C22-4 26 2 15 12C26 22 20 27 12 16C4 27-2 22 9 12Z" /> :
            <path d="M12 0L15 9L24 12L15 15L12 24L9 15L0 12L9 9Z" />}
    </svg>)}</span>;
}
