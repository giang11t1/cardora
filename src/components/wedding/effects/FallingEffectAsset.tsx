import { useId } from "react";
import type { FallingEffects } from "@/config/animation-presets";

type Preset = FallingEffects["preset"];
type Asset = Exclude<Preset, "hearts-snow" | "none">;

export const fallingEffectAssets: Record<Preset, readonly Asset[]> = {
  snow: ["snow"], hearts: ["hearts"], flowers: ["flowers"], stars: ["stars"],
  confetti: ["confetti"], butterflies: ["butterflies"], "hearts-snow": ["hearts", "snow"],
  rose: ["rose"], sparkles: ["sparkles"], none: [],
};

export function FallingEffectAsset({ preset, index = 0 }: { preset: Preset; index?: number }) {
  const gradient = useId();
  const asset = fallingEffectAssets[preset][index % fallingEffectAssets[preset].length];
  if (!asset) return <span aria-hidden="true">∅</span>;
  const confettiViews = ["0 0 128 128", "6 67 34 56", "42 65 34 58", "88 65 34 58"];
  return <svg className={`falling-asset falling-asset-${asset}`} data-effect-asset={asset} viewBox={asset === "confetti" ? confettiViews[index % confettiViews.length] : asset === "butterflies" ? "0 0 128 128" : "0 0 48 48"} aria-hidden="true">
    {asset === "snow" && <g fill="none" stroke="#eaf9ff" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M24 4v40M7 14l34 20M7 34l34-20M19 9l5 5 5-5M19 39l5-5 5 5M8 20l7-2-2-7M40 28l-7 2 2 7M8 28l7 2-2 7M40 20l-7-2 2-7" />
      <circle cx="24" cy="24" r="3" fill="#9ad6f5" stroke="#fff" />
    </g>}
    {asset === "hearts" && <><path fill={index % 2 ? "#e83e67" : "#f56b99"} d="M24 42C19 38 5 29 5 18 5 7 18 4 24 13 30 4 43 7 43 18c0 11-14 20-19 24Z" /><path d="M10 17c0-4 3-7 7-7" fill="none" stroke="#ffd3df" strokeWidth="3" strokeLinecap="round" /></>}
    {asset === "flowers" && <g>
      <defs><radialGradient id={gradient} cx="50%" cy="75%" r="80%"><stop stopColor="#eb829f" /><stop offset=".45" stopColor="#ffbdd1" /><stop offset="1" stopColor="#fff1f4" /></radialGradient></defs>
      {[0, 72, 144, 216, 288].map((angle) => <g key={angle} transform={`rotate(${angle} 24 24)`}>
        <path d="M24 24C17 20 13 13 16 7c1-3 4-4 6-3l2 3 2-3c3-1 6 1 6 4 2 7-2 13-8 16Z" fill={`url(#${gradient})`} stroke="#eaa0b5" strokeWidth=".55" />
        <path d="M24 22V10m0 12-4-9m4 9 4-9" fill="none" stroke="#dc7894" strokeWidth=".6" opacity=".65" />
      </g>)}
      <circle cx="24" cy="24" r="4.3" fill="#f6c65e" />
      <path d="M24 24l-3-7m3 7 4-6m-4 6 6 2m-6-2-5 4m5-4 1 6" fill="none" stroke="#bd7652" strokeWidth=".8" strokeLinecap="round" />
      <g fill="#fff3ae"><circle cx="21" cy="17" r="1.2" /><circle cx="28" cy="18" r="1.2" /><circle cx="30" cy="26" r="1.1" /><circle cx="19" cy="28" r="1.1" /><circle cx="25" cy="30" r="1.1" /></g>
    </g>}
    {asset === "stars" && <><path fill="#e5a928" d="m24 3 5.7 13.2 14.3 1.3-10.9 9.4 3.2 14-12.3-7.3L11.7 41l3.2-14L4 17.5l14.3-1.3Z" /><path fill="#ffe993" d="m24 7 4.3 11 11.6.9-8.8 7.3 2.5 11-9.6-5.8-9.6 5.8 2.5-11-8.8-7.3 11.6-.9Z" /></>}
    {asset === "confetti" && <image href="/effects/noto-emoji/emoji_u1f38a.png" width="128" height="128" />}
    {asset === "butterflies" && <image href="/effects/noto-emoji/emoji_u1f98b.png" width="128" height="128" />}
    {asset === "rose" && <><path fill={index % 2 ? "#c92d54" : "#ef6888"} d="M24 43C15 38 6 28 8 17 9 10 15 7 20 9c2-7 12-6 15 0 7 1 8 7 6 13-3 10-10 16-17 21Z" /><path fill="#ffb2bd" opacity=".8" d="M10 17c2-6 6-6 10-4 5 3 9 2 15-1-1 7-6 11-12 11-5 0-9-3-13-6Z" /><path d="M24 40c-5-7-7-12-6-18" fill="none" stroke="#a72d50" strokeWidth="1.5" opacity=".45" /></>}
    {asset === "sparkles" && <><circle cx="24" cy="24" r="15" fill="#f5d894" opacity=".25" /><path fill="#e8c77d" d="M24 3c1.7 13 4 17 17 21-13 3-15 7-17 21-2-14-4-18-17-21C20 20 22 16 24 3Z" /><path fill="#fff8d9" d="M24 11c1 8 3 11 11 13-8 2-10 5-11 13-1-8-3-11-11-13 8-2 10-5 11-13Z" /></>}
  </svg>;
}
