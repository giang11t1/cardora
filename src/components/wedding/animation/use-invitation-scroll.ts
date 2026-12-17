"use client";

import { useEffect, type RefObject } from "react";
import { useMotionValue, useScroll } from "motion/react";

export function useInvitationScroll(target: RefObject<HTMLElement | null>, start = 1, end = 0) {
  const { scrollYProgress } = useScroll({ target, offset: [`start ${start * 100}%`, `end ${end * 100}%`] });
  const editorProgress = useMotionValue(0);
  const continuousEditor = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("continuousEditor") === "true";
  useEffect(() => {
    if (!continuousEditor) return;
    const update = () => {
      const element = target.current;
      if (!element) return;
      const theme = element.closest<HTMLElement>('.invitation-theme[data-continuous-editor="true"]');
      if (!theme) return;
      const styles = getComputedStyle(theme);
      const viewportTop = parseFloat(styles.getPropertyValue("--editor-visible-top"));
      const viewportHeight = parseFloat(styles.getPropertyValue("--editor-viewport-height"));
      if (!Number.isFinite(viewportTop) || !Number.isFinite(viewportHeight) || viewportHeight <= 0) return;
      const rect = element.getBoundingClientRect();
      const distance = rect.height + viewportHeight * (start - end);
      if (!Number.isFinite(distance) || distance <= 0) return;
      editorProgress.set(Math.max(0, Math.min(1, (viewportTop + viewportHeight * start - rect.top) / distance)));
    };
    update();
    window.addEventListener("hy-editor-scroll", update);
    return () => window.removeEventListener("hy-editor-scroll", update);
  }, [continuousEditor, editorProgress, target, start, end]);
  return continuousEditor ? editorProgress : scrollYProgress;
}
