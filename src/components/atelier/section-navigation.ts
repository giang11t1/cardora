"use client";

import { useEffect, useRef, type RefObject } from "react";
import { previewWorkspace, scrollPreviewTarget } from "./continuous-preview";

type PreviewSnapshot = { draft?: string; presentation?: string };
type NavigationOptions = { after?: PreviewSnapshot; fallback?: string[]; eventId?: string; selector?: string; scroll?: boolean; onReady?: () => void };
export type SectionNavigator = (section: string, options?: NavigationOptions) => void;

export function useSectionNavigation(frame: RefObject<HTMLIFrameElement | null>): SectionNavigator {
  const cleanup = useRef<() => void>(() => {});
  useEffect(() => () => cleanup.current(), []);

  return (section: string, options: NavigationOptions = {}) => {
    cleanup.current();
    const element = frame.current;
    const doc = element?.contentDocument;
    const child = element?.contentWindow;
    if (!element || !doc || !child || !previewWorkspace(element)) { options.onReady?.(); return; }
    const show = () => {
      child.removeEventListener("hy-editor-preview-committed", committed);
      const find = (id: string) => {
        if (id === "footer") return doc.querySelector<HTMLElement>(".wedding-footer");
        if (id === "music") return doc.querySelector<HTMLElement>(".wedding-music-toggle");
        if (id === "hero") return (options.selector && doc.querySelector<HTMLElement>(options.selector)) || doc.querySelector<HTMLElement>(".wedding-hero, .saved-artwork-hero");
        const wrapper = doc.querySelector<HTMLElement>(`[data-effect-section="${CSS.escape(id)}"]`);
        if (id === "events" && options.eventId) {
          const eventTitle = doc.querySelector<HTMLElement>(`[data-text-id="${CSS.escape(`event:${options.eventId}:title`)}"]`);
          const event = eventTitle?.closest<HTMLElement>(".venue-event");
          if (event) return options.selector ? event.querySelector<HTMLElement>(options.selector) ?? event : event;
        }
        return (options.selector && wrapper?.querySelector<HTMLElement>(options.selector))
          || wrapper?.querySelector<HTMLElement>("section") || wrapper?.querySelector<HTMLElement>(".wedding-animated");
      };
      const target = [section, ...(options.fallback ?? ["events", "hero"])].map(find).find(Boolean);
      if (!target) { cleanup.current = () => {}; return; }
      const style = doc.createElement("style");
      style.textContent = '[data-editor-section-highlight="true"] { outline: 2px solid #792e3d !important; outline-offset: -2px; }';
      doc.head.appendChild(style);
      target.dataset.editorSectionHighlight = "true";
      if (options.scroll !== false) scrollPreviewTarget(element, target, child.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth");
      const timer = window.setTimeout(() => cleanup.current(), 1200);
      cleanup.current = () => {
        window.clearTimeout(timer);
        delete target.dataset.editorSectionHighlight;
        style.remove();
        cleanup.current = () => {};
      };
      options.onReady?.();
    };
    const committed = (event: Event) => {
      const snapshot = (event as CustomEvent<PreviewSnapshot>).detail;
      if (!Object.entries(options.after ?? {}).every(([key, value]) => snapshot[key as keyof PreviewSnapshot] === value)) return;
      child.removeEventListener("hy-editor-preview-committed", committed);
      const observer = new ResizeObserver(() => {
        if (Math.abs(element.offsetHeight - Math.ceil(doc.body.getBoundingClientRect().height)) > 2) return;
        observer.disconnect();
        show();
      });
      observer.observe(element);
      cleanup.current = () => { observer.disconnect(); cleanup.current = () => {}; };
    };
    if (options.after) {
      child.addEventListener("hy-editor-preview-committed", committed);
      cleanup.current = () => { child.removeEventListener("hy-editor-preview-committed", committed); cleanup.current = () => {}; };
    } else show();
  };
}
