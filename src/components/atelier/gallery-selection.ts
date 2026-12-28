"use client";

import { useEffect, useRef, type RefObject } from "react";
import { previewWorkspace, scrollPreviewTarget } from "./continuous-preview";
import type { ImageTouchPoint } from "@/lib/image-touch-gestures";
import { useAppLocale } from "@/components/i18n/LocaleProvider";

const selector = "[data-gallery-image-id], [data-invitation-image-id]";
const imageId = (element: HTMLElement) => element.dataset.galleryImageId ? `gallery:${element.dataset.galleryImageId}` : element.dataset.invitationImageId;

export function useGallerySelection(frame: RefObject<HTMLIFrameElement | null>, selected: string | null, onSelect: (id: string) => void, revision: number, onReplace: (id: string) => void, ready: boolean, onAdjust: (id: string, touches?: ImageTouchPoint[]) => void) {
  const { t } = useAppLocale();
  const translate = useRef(t);
  translate.current = t;
  const callback = useRef(onSelect);
  const replace = useRef(onReplace);
  const selection = useRef(selected);
  const adjust = useRef(onAdjust);
  useEffect(() => { callback.current = onSelect; }, [onSelect]);
  useEffect(() => { replace.current = onReplace; }, [onReplace]);
  useEffect(() => { selection.current = selected; }, [selected]);
  useEffect(() => { adjust.current = onAdjust; }, [onAdjust]);

  useEffect(() => {
    const element = frame.current;
    if (!ready || !element) return;
    let cleanup = () => {};
    const attach = () => {
      cleanup();
      const doc = element.contentDocument;
      if (!doc) return;
      const style = doc.createElement("style");
      style.textContent = `.eternity-overlay, .eternity-invitation { pointer-events: none; }
        .eternity-invitation a, .eternity-invitation button { pointer-events: auto; }
        .moonlit-editorial .moonlit-finale > .photo { z-index: 0; }
        .moonlit-editorial .moonlit-finale::after { z-index: 1; }
        .moonlit-editorial .moonlit-finale-copy { position: relative; z-index: 2; pointer-events: none; }
        .moonlit-editorial .moonlit-finale-copy [data-text-id] { pointer-events: auto; }
        .wedding-eternity .eternity-closing-photo, .wedding-vow .vow-closing-photo { z-index: 0; pointer-events: auto; }
        .wedding-eternity .eternity-closing-photo::after, .wedding-vow .vow-closing-photo::after { pointer-events: none; }
        .wedding-eternity .wedding-closing > :not(.eternity-closing-photo), .wedding-vow .wedding-closing > :not(.vow-closing-photo) { position: relative; z-index: 1; pointer-events: none; }
        .wedding-eternity .wedding-closing [data-text-id], .wedding-vow .wedding-closing [data-text-id] { pointer-events: auto; }
        ${selector} { cursor: pointer !important; touch-action: pan-x pan-y; }
        [data-editor-adjusting] { touch-action: none !important; }
        .editor-image-adjustment-grid { position: absolute; inset: 0; pointer-events: none; z-index: 10; border: 1px solid #fffc; background: linear-gradient(to right, transparent 33%, #fff8 33.333%, transparent 33.666%, transparent 66%, #fff8 66.666%, transparent 67%), linear-gradient(to bottom, transparent 33%, #fff8 33.333%, transparent 33.666%, transparent 66%, #fff8 66.666%, transparent 67%); }
        [data-gallery-image-id]:hover, [data-invitation-image-id]:hover { outline: 2px solid #792e3d; outline-offset: 2px; }
        [data-editor-selected="true"] { outline: 2px solid #792e3d !important; outline-offset: 2px; }
        #editor-image-toolbar { position: fixed; z-index: 2147483647; background: #fff; padding: 5px; border-radius: 5px; box-shadow: 0 3px 14px #0005; }
        #editor-image-toolbar[hidden] { display: none !important; }
        #editor-image-toolbar button { background: #792e3d; color: white; border: 0; border-radius: 4px; padding: 8px 12px; cursor: pointer; font: 600 13px sans-serif; }
        #editor-image-handles { position: fixed; pointer-events: none; z-index: 2147483646; border: 2px solid #792e3d; }
        #editor-image-handles::before, #editor-image-handles::after { content: ''; position: absolute; width: 9px; height: 9px; background: white; border: 2px solid #792e3d; }
        #editor-image-handles::before { top: -6px; left: -6px; } #editor-image-handles::after { bottom: -6px; right: -6px; }`;
      doc.head.appendChild(style);
      const toolbar = doc.createElement("div");
      toolbar.id = "editor-image-toolbar";
      const button = doc.createElement("button");
      button.type = "button";
      button.textContent = translate.current("Đổi ảnh");
      const adjustButton = doc.createElement("button");
      adjustButton.type = "button";
      adjustButton.textContent = translate.current("Căn chỉnh ảnh");
      toolbar.append(button, adjustButton);
      toolbar.style.display = "flex";
      toolbar.style.gap = "4px";
      const handles = doc.createElement("div");
      handles.id = "editor-image-handles";
      doc.body.append(toolbar, handles);
      const position = () => {
        const target = Array.from(doc.querySelectorAll<HTMLElement>(selector)).find((item) => imageId(item) === selection.current);
        if (!target) { toolbar.hidden = true; handles.hidden = true; return; }
        const container = target.closest("dialog[open]") ?? doc.body;
        if (toolbar.parentElement !== container) { container.append(toolbar, handles); }
        const rect = target.getBoundingClientRect();
        const workspace = previewWorkspace(element);
        const scale = element.getBoundingClientRect().width / element.offsetWidth;
        const viewportTop = workspace ? Math.max(0, (workspace.getBoundingClientRect().top - element.getBoundingClientRect().top) / scale) : 0;
        const viewportHeight = workspace ? workspace.clientHeight / scale : doc.defaultView?.innerHeight ?? 0;
        const visible = rect.bottom > viewportTop && rect.top < viewportTop + viewportHeight;
        const label = translate.current(selection.current === "hero-background" ? "Thay ảnh nền" : "Đổi ảnh");
        if (button.textContent !== label) button.textContent = label;
        const adjustmentLabel = translate.current("Căn chỉnh ảnh");
        if (adjustButton.textContent !== adjustmentLabel) adjustButton.textContent = adjustmentLabel;
        toolbar.hidden = !visible; handles.hidden = !visible;
        if (!visible) return;
        const dialog = container === doc.body ? null : container;
        const bounds = dialog?.getBoundingClientRect();
        const offsetTop = bounds ? bounds.top + dialog!.clientTop - dialog!.scrollTop : 0;
        const offsetLeft = bounds ? bounds.left + dialog!.clientLeft - dialog!.scrollLeft : 0;
        const position = dialog ? "absolute" : "fixed";
        Object.assign(handles.style, { position, top: `${rect.top - offsetTop}px`, left: `${rect.left - offsetLeft}px`, width: `${rect.width}px`, height: `${rect.height}px` });
        Object.assign(toolbar.style, { position, top: `${Math.max(viewportTop + 4, rect.top - 44) - offsetTop}px`, left: `${Math.max(4, Math.min(rect.left, (doc.defaultView?.innerWidth ?? 390) - 245)) - offsetLeft}px` });
      };
      button.addEventListener("click", () => { if (selection.current) replace.current(selection.current); });
      adjustButton.addEventListener("click", () => { if (selection.current) adjust.current(selection.current); });
      const synchronize = () => {
        doc.querySelectorAll<HTMLElement>(selector).forEach((item) => {
          if (imageId(item) === selection.current) item.dataset.editorSelected = "true";
          else delete item.dataset.editorSelected;
        });
        if (element.dataset.pendingGalleryScroll) scrollToGalleryImage(element, element.dataset.pendingGalleryScroll);
        position();
      };
      const observer = new MutationObserver(synchronize);
      observer.observe(doc.body, { childList: true, subtree: true });
      synchronize();
      let lastTap: { id: string; time: number; x: number; y: number } | null = null;
      const click = (event: MouseEvent) => {
        const target = event.target instanceof (doc.defaultView?.Element ?? Element) ? event.target.closest<HTMLElement>(selector) : null;
        const id = target && imageId(target);
        if (!id) return;
        event.preventDefault();
        event.stopPropagation();
        if (target?.querySelector("[data-editor-adjusting]") || target?.closest("[data-editor-adjusting]")) return;
        selection.current = id;
        callback.current(id);
        synchronize();
        const now = Date.now();
        const doubleTap = lastTap?.id === id && now - lastTap.time < 350 && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 24;
        if (event.detail === 2 || doubleTap) { lastTap = null; adjust.current(id); }
        else lastTap = { id, time: now, x: event.clientX, y: event.clientY };
      };
      const doubleClick = (event: MouseEvent) => {
        if (event.target instanceof (doc.defaultView?.Element ?? Element) && event.target.closest(selector)) {
          event.preventDefault(); event.stopPropagation();
        }
      };
      const touchStart = (event: TouchEvent) => {
        const target = event.target instanceof (doc.defaultView?.Element ?? Element) ? event.target.closest<HTMLElement>(selector) : null;
        if (target?.querySelector("[data-editor-adjusting]") || target?.closest("[data-editor-adjusting]")) return;
        if (target && event.touches.length >= 2) {
          const id = imageId(target);
          if (!id) return;
          event.preventDefault(); event.stopPropagation();
          lastTap = null;
          selection.current = id; callback.current(id); synchronize();
          adjust.current(id, Array.from(event.touches).map(({ identifier, clientX, clientY }) => ({ identifier, clientX, clientY })));
          return;
        }
        if (event.target instanceof (doc.defaultView?.Element ?? Element) && event.target.closest(selector) && event.touches.length === 1) {
          const touch = event.touches[0];
          if (lastTap && Date.now() - lastTap.time < 350 && Math.hypot(touch.clientX - lastTap.x, touch.clientY - lastTap.y) < 24) {
            const target = event.target.closest<HTMLElement>(selector)!;
            const id = imageId(target);
            if (id === lastTap.id) { event.preventDefault(); lastTap = null; adjust.current(id); }
          }
        }
      };
      doc.addEventListener("click", click, true);
      doc.addEventListener("dblclick", doubleClick, true);
      doc.addEventListener("touchstart", touchStart, { capture: true, passive: false });
      doc.addEventListener("scroll", position, true);
      doc.defaultView?.addEventListener("resize", position);
      doc.defaultView?.addEventListener("hy-editor-scroll", position);
      cleanup = () => { observer.disconnect(); doc.removeEventListener("click", click, true); doc.removeEventListener("dblclick", doubleClick, true); doc.removeEventListener("touchstart", touchStart, true); doc.removeEventListener("scroll", position, true); doc.defaultView?.removeEventListener("resize", position); doc.defaultView?.removeEventListener("hy-editor-scroll", position); toolbar.remove(); handles.remove(); style.remove(); };
    };
    element.addEventListener("load", attach);
    if (element.contentDocument?.readyState === "complete") attach();
    return () => { element.removeEventListener("load", attach); cleanup(); };
  }, [frame, revision, ready]);

  useEffect(() => {
    frame.current?.contentDocument?.dispatchEvent(new Event("scroll"));
  }, [frame, t]);

  useEffect(() => {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    doc.querySelectorAll<HTMLElement>(selector).forEach((item) => {
      if (imageId(item) === selected) item.dataset.editorSelected = "true";
      else delete item.dataset.editorSelected;
    });
    doc.dispatchEvent(new Event("scroll"));
  }, [frame, selected, revision]);
}

export function scrollToGalleryImage(frame: HTMLIFrameElement | null, id: string) {
  const doc = frame?.contentDocument;
  const child = frame?.contentWindow;
  const target = Array.from(doc?.querySelectorAll<HTMLElement>(selector) ?? []).find((item) => imageId(item) === id);
  if (!frame || !doc || !child) return false;
  if (!target) {
    frame.dataset.pendingGalleryScroll = id;
    if (id.startsWith("gift:")) {
      const trigger = doc.querySelector<HTMLButtonElement>(".gift-box-trigger");
      if (trigger && trigger.getAttribute("aria-expanded") !== "true" && !trigger.disabled) trigger.click();
    }
    return true;
  }
  delete frame.dataset.pendingGalleryScroll;
  const strip = target.closest<HTMLElement>(".module-gallery-images");
  const reduced = child.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (strip && strip.scrollWidth > strip.clientWidth) {
    const stripRect = strip.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    strip.scrollTo({ left: strip.scrollLeft + targetRect.left - stripRect.left - strip.clientWidth / 2 + targetRect.width / 2, behavior: reduced ? "instant" : "smooth" });
  }
  if (previewWorkspace(frame)) scrollPreviewTarget(frame, target, reduced ? "instant" : "smooth");
  else child.scrollTo({ top: child.scrollY + target.getBoundingClientRect().top - child.innerHeight / 2 + target.getBoundingClientRect().height / 2, behavior: reduced ? "instant" : "smooth" });
  return true;
}
