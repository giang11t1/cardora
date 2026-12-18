"use client";

import { lunarWeddingDateLabel } from "@/lib/wedding-calendar";
import { useWeddingAnimation } from "./animation/AnimationProvider";
import { useInvitationLocale } from "@/components/i18n/LocaleProvider";

export function HeroLunarDate({ date }: { date: string }) {
  const { document } = useWeddingAnimation();
  const { locale } = useInvitationLocale();
  return document.calendarSettings.lunar
    ? <span className="hero-lunar-date">{lunarWeddingDateLabel(date, document.calendarSettings.timezone, false, locale)}</span>
    : null;
}
