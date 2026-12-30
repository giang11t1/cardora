"use client";

import { useEffect, useRef, useState } from "react";
import type { ReunionContent } from "@/lib/reunion-content";
import { ModulePhoto } from "@/components/wedding/modules/ModulePhoto";
import "./reunion.css";

export function ReunionOpening({ content, onOpen, locale = "vi", musicOnOpen = true }: {
  content: ReunionContent; onOpen: () => void; locale?: "vi" | "en"; musicOnOpen?: boolean;
}) {
  const [leaving, setLeaving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const complete = useRef(onOpen);
  useEffect(() => { complete.current = onOpen; }, [onOpen]);
  useEffect(() => {
    const rootOverflow = document.documentElement.style.overflow;
    const bodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    window.scrollTo({ top: 0, behavior: "instant" });
    return () => {
      if (timer.current) clearTimeout(timer.current);
      document.documentElement.style.overflow = rootOverflow;
      document.body.style.overflow = bodyOverflow;
    };
  }, []);
  function open() {
    if (leaving) return;
    if (musicOnOpen) window.dispatchEvent(new CustomEvent("hy-demo-music-command", { detail: "opening" }));
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { onOpen(); return; }
    setLeaving(true);
    timer.current = setTimeout(() => complete.current(), 900);
  }
  return <section className={`reunion-opening${leaving ? " is-opening" : ""}`} aria-label={locale === "en" ? "Open the reunion invitation" : "Mở lời mời họp lớp"}>
    <button className="reunion-notebook" type="button" disabled={leaving} onClick={open} aria-label={locale === "en" ? "Open invitation" : "Mở thiệp họp lớp"}>
      <span className="reunion-notebook-cover"><span className="reunion-notebook-line">{content.eventTitle}</span>
        <em>{locale === "en" ? "A day to return" : "Hẹn ngày trở về"}</em>
        {content.cover && <span className="reunion-notebook-photo"><ModulePhoto image={content.cover} eager /></span>}
        <strong>{content.className}</strong><span>{content.schoolName}</span><span>{content.academicYears}</span><em>{content.anniversary}</em></span>
    </button>
    <p>{locale === "en" ? "Tap to open the notebook" : "Chạm để mở trang kỷ niệm"}</p>
  </section>;
}
