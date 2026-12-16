"use client";

import { lunarWeddingDateLabel } from "@/lib/wedding-calendar";
import { useWeddingAnimation } from "./animation/AnimationProvider";

export function HeroLunarDate({ date }: { date: string }) {
  const { document } = useWeddingAnimation();
  return document.calendarSettings.lunar
    ? <span className="hero-lunar-date">{lunarWeddingDateLabel(date, document.calendarSettings.timezone)}</span>
    : null;
}
