"use client";

import { useId, useRef } from "react";
import { motion, useInView, useReducedMotion, useTransform } from "motion/react";
import { useWeddingAnimation } from "./AnimationProvider";
import type { WeddingData } from "@/lib/wedding";
import { formatWeddingDate } from "@/lib/wedding";
import { useInvitationScroll } from "./use-invitation-scroll";
import { InvitationText } from "../InvitationText";
import { useInvitationLocale } from "@/components/i18n/LocaleProvider";

export function WeddingCarAnimation({ data }: { data: WeddingData }) {
  const { locale, t } = useInvitationLocale();
  const id = useId().replaceAll(":", "");
  const root = useRef<HTMLDivElement>(null);
  const inView = useInView(root);
  const reduced = useReducedMotion();
  const context = useWeddingAnimation();
  const scrollYProgress = useInvitationScroll(root, .85, .25);
  const distance = useTransform(scrollYProgress, [0, 1], ["0%", "100%"]);
  const path = "M 72 65 C 320 15 335 145 185 190 S 20 300 190 335 S 360 440 250 485";
  const brideEvent = data.events.find((event) => event.family === "bride");
  const groomEvent = data.events.find((event) => event.family === "groom");
  return <div ref={root} className="wedding-road-scene" data-testid="wedding-road">
    <InvitationText as="h3" textId="road.heading">Hai mái nhà, một hành trình</InvitationText><div className="road-family road-bride"><InvitationText textId="road.bride-label">Nhà gái</InvitationText><InvitationText as="strong" textId="road.bride" binding="brideName">{data.couple.bride.name}</InvitationText>{brideEvent && <InvitationText as="small" textId="road.bride-venue" binding={`event:${brideEvent.id}:venue`}>{brideEvent.venue}</InvitationText>}</div>
    <svg viewBox="0 0 360 540" role="img" aria-label={t("Chuyến xe cưới đi trên con đường cong nối hai gia đình")}>
      <defs><path id={`${id}-road`} d={path} /><g id={`${id}-car`}>
        <path d="M-23-8h46l-6-12H-13Z" fill="#e2ece1" stroke="#385d48" strokeWidth="2" /><rect x="-29" y="-8" width="58" height="22" rx="8" fill="#688f78" stroke="#385d48" strokeWidth="2" />
        <path d="M-10-17v9M4-17l5 9" stroke="#fff9f5" strokeWidth="2" /><circle cx="-16" cy="15" r="7" fill="#38483d" /><circle cx="18" cy="15" r="7" fill="#38483d" />
        <path d="M-2-26c-9-9-16 5 0 12 16-7 7-21 0-12" fill="#c56c7e" /><rect x="17" y="0" width="10" height="5" rx="2" fill="#f3d9a1" />
      </g></defs>
      <use href={`#${id}-road`} fill="none" stroke="#cdd8bc" strokeWidth="32" strokeLinecap="round" />
      <motion.path d={path} fill="none" stroke="#fff9f5" strokeWidth="2" strokeDasharray="7 9" initial={false} animate={{ pathLength: reduced ? 1 : inView ? 1 : 0 }} transition={{ duration: 2 }} />
      <g fill="#c47480" className={inView && context.active && !context.paused ? "road-hearts-active" : ""}><path className="road-heart" d="M83 250c-10-15-28 4 0 22 28-18 10-37 0-22" /><path className="road-heart" d="M270 390c-10-15-28 4 0 22 28-18 10-37 0-22" /></g>
      <motion.g style={!reduced ? { offsetPath: `path("${path}")`, offsetDistance: distance, offsetRotate: "auto" } : { transform: "translate(185px,190px)" }}><use href={`#${id}-car`} /></motion.g>
      <circle cx="270" cy="58" r="32" fill="#fff9f5" stroke="#bd7258" strokeWidth="1.5" /><motion.circle cx="270" cy="58" r="37" fill="none" stroke="#bd7258" strokeWidth="2" initial={false} animate={{ pathLength: reduced || inView ? 1 : 0 }} transition={{ duration: 1.8 }} />
      <text x="270" y="63" textAnchor="middle" fill="#4c6658" fontSize="18">{new Intl.DateTimeFormat(locale === "en" ? "en-US" : "vi-VN", { timeZone: data.presentation?.calendarSettings.timezone ?? "Asia/Ho_Chi_Minh", day: "2-digit" }).format(new Date(data.couple.date))}</text>
    </svg>
    <div className="road-family road-groom"><InvitationText textId="road.groom-label">Nhà trai</InvitationText><InvitationText as="strong" textId="road.groom" binding="groomName">{data.couple.groom.name}</InvitationText>{groomEvent && <InvitationText as="small" textId="road.groom-venue" binding={`event:${groomEvent.id}:venue`}>{groomEvent.venue}</InvitationText>}</div><p><InvitationText textId="road.date" binding="date" generated>{formatWeddingDate(data, undefined, locale)}</InvitationText> · <InvitationText textId="road.message">Cùng đến ngày hạnh phúc</InvitationText></p>
  </div>;
}
