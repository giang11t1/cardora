"use client";

import { useEffect, useRef, useState } from "react";
import { Heart } from "lucide-react";
import type { OpeningStyle } from "@/config/animation-presets";
import { formatWeddingDate, type WeddingData } from "@/lib/wedding";
import { defaultHeroImage } from "@/lib/hero-background";
import { InvitationPhoto } from "../InvitationPhoto";
import { useInvitationLocale } from "@/components/i18n/LocaleProvider";
import { useWeddingAnimation } from "./AnimationProvider";

export function OpeningAnimation({ style, data, coverPhoto, onOpen }: { style: OpeningStyle; data: WeddingData; coverPhoto?: string; onOpen: () => void }) {
  const { locale, t } = useInvitationLocale();
  const { slug } = useWeddingAnimation();
  const signature = slug === "the-dear-my-love" && style === "envelope";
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
    timer.current = setTimeout(() => complete.current(), signature ? 2000 : 750);
  }
  if (signature) return <section id="main-content" className={`dml-opening${leaving ? " is-opening" : ""}`} aria-label={t("Mở lời mời cưới")}>
    <div className="dml-opening-inner"><p className="dml-opening-caption">A letter for you</p><button className="dml-envelope" disabled={leaving} onClick={() => open(false)} aria-label={t("Mở thiệp cưới")}><span className="dml-envelope-back" /><span className="dml-envelope-card"><InvitationPhoto src={coverPhoto ?? data.couple.heroImage} imageId={coverPhoto ? "cover" : "hero"} alt="" sizes="300px" /><span>You are invited</span></span><span className="dml-envelope-flap" /><span className="dml-envelope-front" /><span className="dml-envelope-label">You are invited</span><span className="dml-envelope-seal" aria-hidden="true">♥</span><span className="dml-envelope-hearts" aria-hidden="true">♥ <i>♥</i> ♥</span></button><h1>{data.couple.groom.name} &amp; {data.couple.bride.name}</h1><p>{locale === "en" ? "Tap to open the letter" : "Chạm để mở thư"}</p></div>
  </section>;
  return <section id="main-content" className={`wedding-opening opening-${style === "none" ? "envelope" : style} ${leaving ? "opening-leaving" : ""}`} aria-label={t("Mở lời mời cưới")}>
    <div className="opening-panel opening-panel-left" aria-hidden="true" /><div className="opening-panel opening-panel-right" aria-hidden="true" />
    <div className="opening-letter"><span className="opening-seal" aria-hidden="true">{style === "traditional-doors" ? "囍" : <Heart size={30} strokeWidth={1} />}</span>
      <InvitationPhoto className="opening-photo" src={defaultHeroImage} alt="" imageId="hero-background" sizes="160px" />
      <p>{t("Trân trọng kính mời")}</p><h1>{data.couple.groom.name} &amp; {data.couple.bride.name}</h1><p>{formatWeddingDate(data, undefined, locale)}</p>
      <button className="button wedding-button" disabled={leaving} onClick={() => open(false)}>{t(leaving ? "Đang mở…" : "Mở thiệp cưới")}</button>
    </div>
  </section>;
}
