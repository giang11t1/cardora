"use client";


import { useAppLocale } from "@/components/i18n/LocaleProvider";
import type { CSSProperties, ReactNode } from "react";
import type { Artwork, ArtworkLayer } from "@/lib/atelier";
import { artworkText } from "@/lib/atelier";
import type { WeddingData } from "@/lib/wedding";
import { Photo } from "../ui";
import { AnimatedElement } from "../wedding/animation/AnimatedElement";
import { InvitationPhoto } from "../wedding/InvitationPhoto";
import { InvitationText } from "../wedding/InvitationText";
import { HeroLunarDate } from "../wedding/HeroLunarDate";
import { textFonts } from "@/lib/text-fonts";

export function layerStyle(layer: ArtworkLayer): CSSProperties {
  return {
    position: "absolute",
    left: layer.x,
    top: layer.y,
    width: layer.width,
    fontSize: layer.size,
    color: layer.color,
    fontFamily: (layer.fontFamily && textFonts[layer.fontFamily].css) || (layer.font === "handwritten" ? "var(--font-handwritten), cursive" : layer.font === "editorial" ? "var(--font-editorial), serif" : "var(--font-body), sans-serif"),
    transform: `rotate(${layer.rotation}deg)`,
    lineHeight: 1.25,
    textAlign: "center",
    overflowWrap: "anywhere",
  };
}

export function ArtworkSurface({ document, children, invitationImage = false }: { document: Artwork; children: ReactNode; invitationImage?: boolean }) {
  const { t } = useAppLocale();
  return <div className="artwork-surface" style={{ background: document.background }}>
    <div className="artwork-photo">{invitationImage ? <InvitationPhoto imageId="cover" src={document.photo} alt={t("Ảnh cưới minh họa trên thiệp")} sizes="360px" /> : <Photo src={document.photo} alt={t("Ảnh cưới minh họa trên thiệp")} sizes="360px" />}</div>
    {children}
  </div>;
}

export function InvitationArtwork({ document, data, invitationImage = false }: { document: Artwork; data: WeddingData; invitationImage?: boolean }) {
  return <ArtworkSurface document={document} invitationImage={invitationImage}>{document.layers.filter((layer) => !layer.hidden).map((layer, index) => <div key={layer.id} style={{ ...layerStyle(layer), zIndex: index + 1 }}><AnimatedElement animationId={layer.id} settings={layer.animation ?? { enabled: false }}>{layer.binding === "bride" && "& "}<InvitationText textId={`artwork:${layer.id}`} binding={layer.binding === "bride" ? "brideName" : layer.binding === "groom" ? "groomName" : layer.binding === "headline" || layer.binding === "date" ? layer.binding : undefined} generated={layer.binding === "date"}>{layer.binding === "bride" ? data.couple.bride.name : artworkText(layer, data)}</InvitationText>{invitationImage && layer.binding === "date" && <HeroLunarDate date={data.couple.date} />}</AnimatedElement></div>)}</ArtworkSurface>;
}
