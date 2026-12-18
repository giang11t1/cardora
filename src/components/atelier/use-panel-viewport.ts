"use client";

import { useEffect, type RefObject } from "react";

export function usePanelViewport(panel: RefObject<HTMLDivElement | null>, ready: boolean) {
  useEffect(() => {
    const content = panel.current;
    const app = content?.closest<HTMLElement>(".editor-app");
    if (!ready || !content || !app) return;
    const mobile = matchMedia("(max-width: 767px)");
    let animation = 0;
    let lastTouchY: number | null = null;
    const needsBoundaryGuard = !CSS.supports("overscroll-behavior-y", "none");
    const touchStart = (event: TouchEvent) => { lastTouchY = event.touches.length === 1 ? event.touches[0].clientY : null; };
    const touchMove = (event: TouchEvent) => {
      if (!mobile.matches || lastTouchY === null || event.touches.length !== 1) return;
      const next = event.touches[0].clientY, delta = next - lastTouchY;
      lastTouchY = next;
      const atTop = content.scrollTop <= 0, atBottom = content.scrollTop + content.clientHeight >= content.scrollHeight - 1;
      if (event.cancelable && ((delta > 0 && atTop) || (delta < 0 && atBottom))) event.preventDefault();
    };
    const update = () => {
      cancelAnimationFrame(animation);
      animation = requestAnimationFrame(() => {
        if (!mobile.matches) { app.style.removeProperty("--editor-viewport-height"); return; }
        app.style.setProperty("--editor-viewport-height", `${window.visualViewport?.height ?? window.innerHeight}px`);
        const input = document.activeElement;
        if (!(input instanceof HTMLElement) || !content.contains(input) || !input.matches("input, textarea, select")) return;
        const bounds = input.getBoundingClientRect(), viewport = content.getBoundingClientRect();
        if (bounds.bottom > viewport.bottom - 16) content.scrollTop += bounds.bottom - viewport.bottom + 16;
        else if (bounds.top < viewport.top + 16) content.scrollTop -= viewport.top + 16 - bounds.top;
      });
    };
    update();
    content.addEventListener("focusin", update);
    window.visualViewport?.addEventListener("resize", update);
    window.addEventListener("resize", update);
    mobile.addEventListener("change", update);
    if (needsBoundaryGuard) {
      content.addEventListener("touchstart", touchStart, { passive: true });
      content.addEventListener("touchmove", touchMove, { passive: false });
    }
    return () => {
      cancelAnimationFrame(animation);
      content.removeEventListener("focusin", update);
      window.visualViewport?.removeEventListener("resize", update);
      window.removeEventListener("resize", update);
      mobile.removeEventListener("change", update);
      content.removeEventListener("touchstart", touchStart);
      content.removeEventListener("touchmove", touchMove);
      app.style.removeProperty("--editor-viewport-height");
    };
  }, [panel, ready]);
}
