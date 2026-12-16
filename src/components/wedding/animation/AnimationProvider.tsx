"use client";

import { createContext, useContext, useEffect, useState } from "react";
import type { TemplateSlug } from "@/lib/catalog";
import type { WeddingPresentation } from "@/lib/wedding-document";
import { defaultPresentation } from "@/lib/wedding-document";

interface AnimationContextValue { slug: TemplateSlug; document: WeddingPresentation; epoch: number; active: boolean; paused: boolean }
const AnimationContext = createContext<AnimationContextValue>({ slug: "dear-love", document: defaultPresentation("dear-love"), epoch: 0, active: true, paused: false });
export const useWeddingAnimation = () => useContext(AnimationContext);
export function AnimationProvider({ slug, document, children }: { slug: TemplateSlug; document: WeddingPresentation; children: React.ReactNode }) {
  const [epoch, setEpoch] = useState(0);
  const [active, setActive] = useState(true);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const reset = () => setEpoch((value) => value + 1);
    const visibility = () => {
      setActive(!window.document.hidden);
      window.document.documentElement.classList.toggle("wedding-page-hidden", window.document.hidden);
    };
    const playback = (event: Event) => { if (event instanceof CustomEvent) setPaused(event.detail === "pause"); };
    window.addEventListener("hy-animation-restart", reset);
    window.addEventListener("hy-animation-playback", playback);
    window.document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("hy-animation-restart", reset);
      window.removeEventListener("hy-animation-playback", playback);
      window.document.removeEventListener("visibilitychange", visibility);
      window.document.documentElement.classList.remove("wedding-page-hidden");
    };
  }, []);
  return <AnimationContext.Provider value={{ slug, document, epoch, active, paused }}>{children}</AnimationContext.Provider>;
}
