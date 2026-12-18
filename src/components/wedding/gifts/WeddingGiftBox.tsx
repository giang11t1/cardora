"use client";

import { InvitationText } from "../InvitationText";

import { useEffect, useRef, useState } from "react";
import { visibleGiftRecipients, type GiftSettings } from "@/lib/wedding-gifts";
import { GiftOpeningAnimation } from "./GiftOpeningAnimation";
import { GiftParticleEffects } from "./GiftParticleEffects";
import { WeddingGiftDialog } from "./WeddingGiftDialog";
import "./gifts.css";
import { useInvitationLocale } from "@/components/i18n/LocaleProvider";

export function WeddingGiftBox({ settings, demo, preview = false }: { settings: GiftSettings; demo: boolean; preview?: boolean }) {
  const { t } = useInvitationLocale();
  const [phase, setPhase] = useState<"closed" | "opening" | "open">("closed");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const available = settings.enabled && (preview || visibleGiftRecipients(settings, demo).length > 0);
  if (!available) return null;
  const open = () => {
    if (phase !== "closed") return;
    if (!settings.animation || matchMedia("(prefers-reduced-motion: reduce)").matches) { setPhase("open"); return; }
    setPhase("opening");
    timer.current = setTimeout(() => { timer.current = null; setPhase("open"); }, 650);
  };
  return <section className={`wedding-section gift-section wedding-gift-box gift-style-${settings.style}${settings.animation ? " gift-motion" : ""}`}>
    <div className="wedding-section-heading"><InvitationText as="h2" textId="gift.heading" binding="gift:heading">{settings.heading}</InvitationText><InvitationText as="p" textId="gift.description" binding="gift:description">{settings.description}</InvitationText></div>
    <button ref={button} type="button" className="gift-box-trigger" onClick={open} aria-haspopup="dialog" aria-expanded={phase === "open"} aria-label={t("Chạm để mở hộp quà")} disabled={phase === "opening"}>
      <GiftOpeningAnimation style={settings.style} opening={phase !== "closed"} />
      {phase === "opening" && <GiftParticleEffects style={settings.style} />}
      <span>{t(phase === "opening" ? "Đang mở hộp quà…" : "Chạm để mở hộp quà")}</span>
    </button>
    {demo && <InvitationText as="p" textId="gift.demo" className="gift-box-demo">Minh họa không thanh toán</InvitationText>}
    {phase === "open" && <WeddingGiftDialog settings={settings} demo={demo} preview={preview} opener={button} close={() => setPhase("closed")} />}
  </section>;
}
