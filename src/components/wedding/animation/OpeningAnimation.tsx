"use client";

import { useEffect, useRef, useState } from "react";
import { Heart } from "lucide-react";
import type { OpeningStyle } from "@/config/animation-presets";
import { formatWeddingDate, type WeddingData } from "@/lib/wedding";
import { defaultHeroImage } from "@/lib/hero-background";
import { InvitationPhoto } from "../InvitationPhoto";
import { useInvitationLocale } from "@/components/i18n/LocaleProvider";

export function OpeningAnimation({ style, data, onOpen }: { style: OpeningStyle; data: WeddingData; onOpen: () => void }) {
  const { locale, t } = useInvitationLocale();
  const [leaving, setLeaving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const complete = useRef(onOpen);
  useEffect(() => { complete.current = onOpen; }, [onOpen]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useEffect(() => {
    const root = document.documentElement;
    const body = document.body;
    const rootOverflow = root.style.overflow;
    const bodyOverflow = body.style.overflow;
    root.style.overflow = "hidden";
    body.style.overflow = "hidden";
    window.scrollTo({ top: 0, behavior: "instant" });
    return () => { root.style.overflow = rootOverflow; body.style.overflow = bodyOverflow; };
  }, []);
  function open(skip: boolean) {
    if (leaving) return;
    window.dispatchEvent(new CustomEvent("hy-demo-music-command", { detail: "opening" }));
    if (skip || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { onOpen(); return; }
    setLeaving(true);
    // Completion does not depend on CSS animationend, so failed/disabled animation cannot trap guests.
    timer.current = setTimeout(() => complete.current(), 750);
  }
  return <section id="main-content" className={`wedding-opening opening-${style === "none" ? "envelope" : style} ${leaving ? "opening-leaving" : ""}`} aria-label={t("Mở lời mời cưới")}>
    <div className="opening-panel opening-panel-left" aria-hidden="true" /><div className="opening-panel opening-panel-right" aria-hidden="true" />
    <div className="opening-letter"><span className="opening-seal" aria-hidden="true">{style === "traditional-doors" ? "囍" : <Heart size={30} strokeWidth={1} />}</span>
      <InvitationPhoto className="opening-photo" src={defaultHeroImage} alt="" imageId="hero-background" sizes="160px" />
      <p>{t("Trân trọng kính mời")}</p><h1>{data.couple.groom.name} &amp; {data.couple.bride.name}</h1><p>{formatWeddingDate(data, undefined, locale)}</p>
      <button className="button wedding-button" disabled={leaving} onClick={() => open(false)}>{t(leaving ? "Đang mở…" : "Mở thiệp cưới")}</button>
    </div>
  </section>;
}
