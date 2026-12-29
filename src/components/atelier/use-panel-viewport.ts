"use client";

import { useEffect, type RefObject } from "react";

export function usePanelViewport(panel: RefObject<HTMLElement | null>, ready: boolean) {
  useEffect(() => {
    const content = panel.current;
    const app = content?.closest<HTMLElement>(".editor-app");
    if (!ready || !content || !app) return;
    const mobile = matchMedia("(max-width: 767px)");
    const visual = window.visualViewport;
    let baseline = Math.max(window.innerHeight, document.documentElement.clientHeight);
    let width = window.innerWidth;
    let keyboard = false;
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
        if (!mobile.matches) {
          clear();
          return;
        }
        const input = document.activeElement;
        const editable = input instanceof HTMLElement && app.contains(input) && input.matches(
          'textarea:not([readonly]):not([disabled]), select:not([disabled]), input:not([readonly]):not([disabled]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]):not([type="file"]):not([type="button"]):not([type="submit"]), [contenteditable="true"], [contenteditable=""]',
        );
        const height = visual?.height ?? window.innerHeight;
        const layoutHeight = Math.max(window.innerHeight, document.documentElement.clientHeight);
        if (window.innerWidth !== width) { baseline = layoutHeight; width = window.innerWidth; }
        if (!editable && !keyboard) baseline = layoutHeight;
        else baseline = Math.max(baseline, layoutHeight);
        // Pinch zoom also shrinks the visual viewport; it is not a keyboard.
        const zoomed = visual && Math.abs(visual.scale - 1) >= 0.05;
        const reduced = !zoomed && baseline - height > Math.max(100, baseline * 0.15);
        keyboard = reduced && (editable || keyboard && input === document.body);
        app.toggleAttribute("data-keyboard-open", keyboard);
        app.style.setProperty("--editor-viewport-height", `${zoomed ? layoutHeight : height}px`);
        app.style.setProperty("--editor-viewport-top", `${visual?.offsetTop ?? 0}px`);
        if (!editable) return;
        const scroller = content.contains(input) ? content : input.closest<HTMLElement>(".editor-inspector.is-text-editing");
        if (!scroller) return;
        const bounds = input.getBoundingClientRect(), viewport = scroller.getBoundingClientRect();
        const top = Math.max(viewport.top, visual?.offsetTop ?? 0) + 12;
        const bottom = Math.min(viewport.bottom, (visual?.offsetTop ?? 0) + height) - 12;
        if (bounds.height > bottom - top || bounds.top < top) scroller.scrollTop += bounds.top - top;
        else if (bounds.bottom > bottom) scroller.scrollTop += bounds.bottom - bottom;
      });
    };
    const clear = () => {
      keyboard = false;
      app.removeAttribute("data-keyboard-open");
      app.style.removeProperty("--editor-viewport-height");
      app.style.removeProperty("--editor-viewport-top");
    };
    update();
    app.addEventListener("focusin", update);
    app.addEventListener("focusout", update);
    visual?.addEventListener("resize", update);
    visual?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    mobile.addEventListener("change", update);
    if (needsBoundaryGuard) {
      content.addEventListener("touchstart", touchStart, { passive: true });
      content.addEventListener("touchmove", touchMove, { passive: false });
    }
    return () => {
      cancelAnimationFrame(animation);
      app.removeEventListener("focusin", update);
      app.removeEventListener("focusout", update);
      visual?.removeEventListener("resize", update);
      visual?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
      mobile.removeEventListener("change", update);
      content.removeEventListener("touchstart", touchStart);
      content.removeEventListener("touchmove", touchMove);
      clear();
    };
  }, [panel, ready]);
}
