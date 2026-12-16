"use client";

import type { GiftSettings } from "@/lib/wedding-gifts";

/** Original vector compositions share geometry, not externally sourced artwork. */
export function GiftOpeningAnimation({ style, opening }: { style: GiftSettings["style"]; opening: boolean }) {
  const heart = "M0 5C-18-8-20-20-10-23C-4-25 0-19 0-19C0-19 4-25 10-23C20-20 18-8 0 5Z";
  const heartBox = "M150 210C20 145 33 60 93 71Q133 69 150 102Q170 65 207 71C268 60 282 145 150 210Z";
  const ribbonLeft = style === "editorial" ? 105 : 137;
  return <svg className={`gift-illustration${opening ? " gift-is-opening" : ""}`} viewBox="0 0 300 240" aria-hidden="true">
    <ellipse cx="150" cy="216" rx="95" ry="9" className="gift-shadow" />
    {style === "car" && <g className="gift-car"><path d="M37 179L65 148H152L182 177H253V207H34Z" /><path d="M76 156H139L157 178H58Z" className="gift-car-window" /><circle cx="77" cy="207" r="17" /><circle cx="220" cy="207" r="17" /><circle cx="77" cy="207" r="7" className="gift-car-window" /><circle cx="220" cy="207" r="7" className="gift-car-window" /></g>}
    {style === "botanical" && <g className="gift-botanicals"><path d="M53 175Q7 67 85 43M247 175Q293 67 215 43" fill="none" stroke="currentColor" strokeWidth="3" />{[0, 1, 2].map((n) => <g key={n} transform={`translate(${48 + n * 12} ${135 - n * 30}) rotate(-40)`}><ellipse rx="21" ry="9" /><ellipse cx="150" cy="90" rx="22" ry="9" /></g>)}</g>}
    <g className={`gift-package gift-package-${style}`}>
      {style === "heart" ? <path className="gift-body" d={heartBox} /> :
        style === "letter" ? <><path className="gift-body" d="M55 90H245V207H55Z" /><path d="M55 207L150 143L245 207M55 90L150 155L245 90" className="gift-fold" /></> :
          style === "luxury" ? <path className="gift-body" d="M75 115L95 95H205L225 115V190L205 210H95L75 190Z" /> :
          style === "botanical" ? <path className="gift-body" d="M55 107H245L222 207H78Z" /> :
            <rect className="gift-body" x="65" y="106" width="170" height="101" rx={style === "pastel" ? 9 : 2} />}
      <rect className="gift-ribbon" x={ribbonLeft} y="102" width="26" height="105" />
      {style === "cinematic" && <g className="gift-film-holes">{[0, 1, 2, 3].map((n) => <g key={n}><rect x="74" y={115 + n * 22} width="12" height="12" /><rect x="214" y={115 + n * 22} width="12" height="12" /></g>)}</g>}
      <g className="gift-lid">
        {style === "heart" ? <path className="gift-lid-paper" d={heartBox} /> : style === "letter" ? <path className="gift-lid-paper" d="M55 90H245L150 154Z" /> :
          style === "luxury" ? <path className="gift-lid-paper" d="M65 92L90 72H210L235 92L210 113H90Z" /> :
            <rect className="gift-lid-paper" x="55" y="85" width="190" height="32" rx="3" />}
        <g transform={style === "editorial" ? "translate(-32 0)" : undefined}><path className="gift-bow" d="M149 88C110 88 95 59 113 52C133 44 148 72 150 86C151 63 171 43 187 53C207 67 178 88 151 88Z" /></g>
        <rect className="gift-ribbon" x={ribbonLeft - 1} y="85" width="28" height="32" />
      </g>
      {style === "traditional" ? <g><path className="gift-traditional-frame" d="M77 128H223V195H77Z" /><circle cx="150" cy="164" r="28" fill="var(--gift-dark)" /><text x="150" y="178" textAnchor="middle" className="gift-double-happiness">囍</text></g> :
        <g transform="translate(150 165)" className="gift-seal"><circle cy="-9" r="21" /><path d={heart} transform="translate(0 1) scale(.6)" /></g>}
      {style === "editorial" && <path d="M82 187H120M180 187H218" className="gift-fold" />}
    </g>
    <g className="gift-orbit-hearts"><path d={heart} transform="translate(49 67) rotate(-17) scale(.5)" /><path d={heart} transform="translate(250 54) rotate(17) scale(.4)" /></g>
    {style === "luxury" && <path className="gift-star" d="M51 111V131M41 121H61M248 70V92M237 81H259" />}
  </svg>;
}
