"use client";

import type { CSSProperties } from "react";
import { heroBackgroundDefaults, defaultHeroImage } from "@/lib/hero-background";
import { InvitationPhoto, useInvitationImageOverride } from "./InvitationPhoto";
import { useWeddingAnimation } from "./animation/AnimationProvider";

export function HeroBackground({ fallback }: { fallback?: { src: string; alt: string } }) {
  const { document, slug } = useWeddingAnimation();
  const settings = document.heroBackground ?? heroBackgroundDefaults(slug);
  const override = useInvitationImageOverride("hero-background");
  const visible = settings.visible && (!!override || !!fallback);
  return <div className={`hero-background hero-background-${settings.animation}`} data-image-visible={visible ? "true" : "false"} data-overlay-mode={settings.overlayMode ?? "custom"} data-vertical={settings.vertical} data-horizontal={settings.horizontal} style={{
    "--hero-position": `${settings.positionX}% ${settings.positionY}%`,
    "--hero-zoom": settings.zoom,
    "--hero-fit": settings.fit,
    "--hero-overlay": settings.overlayMode === "auto" ? "var(--invitation-primary)" : settings.overlayColor,
    "--hero-overlay-opacity": settings.overlayOpacity,
  } as CSSProperties}>
    {visible && <InvitationPhoto src={override ? defaultHeroImage : fallback!.src} imageId={override ? "hero-background" : "hero"} alt={override ? "Ảnh nền trang bìa" : fallback!.alt} sizes="100vw" preload />}
    {visible && <div className="hero-background-overlay" aria-hidden="true" />}
  </div>;
}
