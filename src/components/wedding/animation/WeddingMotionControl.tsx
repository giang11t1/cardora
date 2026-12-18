"use client";

import { useState } from "react";
import { useInvitationLocale } from "@/components/i18n/LocaleProvider";

export function WeddingMotionControl() {
  const [paused, setPaused] = useState(false);
  const { t } = useInvitationLocale();
  return <button className="wedding-animation-controls" aria-pressed={paused} onClick={() => {
    setPaused(!paused);
    window.dispatchEvent(new CustomEvent("hy-animation-playback", { detail: paused ? "play" : "pause" }));
    document.documentElement.classList.toggle("demo-playback-paused", !paused);
  }}>{t(paused ? "Tiếp tục hiệu ứng" : "Dừng hiệu ứng")}</button>;
}
