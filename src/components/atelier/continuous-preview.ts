"use client";

import { useEffect, useState, type RefObject } from "react";

export function previewWorkspace(frame: HTMLIFrameElement | null) {
  return frame?.closest<HTMLElement>(".editor-canvas-scroll") ?? null;
}

export function scrollPreviewTarget(frame: HTMLIFrameElement, target: HTMLElement, behavior: ScrollBehavior = "smooth") {
  const workspace = previewWorkspace(frame);
  if (!workspace) {
    target.scrollIntoView({ block: "center", behavior });
    return;
  }
  const scale = frame.getBoundingClientRect().width / frame.offsetWidth;
  const workspaceRect = workspace.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  workspace.scrollTo({
    top: workspace.scrollTop + frame.getBoundingClientRect().top + targetRect.top * scale - workspaceRect.top
      - Math.max(0, (workspace.clientHeight - targetRect.height * scale) / 2),
    behavior,
  });
}

export function useContinuousPreview(frame: RefObject<HTMLIFrameElement | null>, workspace: RefObject<HTMLDivElement | null>, ready: boolean) {
  const [height, setHeight] = useState(0);
  const [availableWidth, setAvailableWidth] = useState(390);
  useEffect(() => {
    const element = frame.current;
    const scroll = workspace.current;
    if (!ready || !element || !scroll) return;
    const widthObserver = new ResizeObserver(() => setAvailableWidth(scroll.clientWidth));
    widthObserver.observe(scroll);
    let cleanup = () => {};
    let waitingWindow: Window | null = null;
    const attach = () => {
      cleanup();
      const doc = element.contentDocument;
      const child = element.contentWindow;
      if (!doc || !child) return;
      const continuousRoot = doc.querySelector<HTMLElement>('.invitation-theme[data-continuous-editor="true"], [data-reunion-editor-preview="true"]');
      if (!continuousRoot || continuousRoot.dataset.editorPreviewHydrated !== "true") {
        waitingWindow = child;
        child.addEventListener("hy-editor-preview-hydrated", attach, { once: true });
        cleanup = () => {
          waitingWindow?.removeEventListener("hy-editor-preview-hydrated", attach);
          waitingWindow = null;
        };
        return;
      }
      const updateViewport = () => {
        const scale = element.getBoundingClientRect().width / element.offsetWidth;
        if (!Number.isFinite(scale) || scale <= 0 || scroll.clientHeight <= 0) return;
        const bounds = scroll.getBoundingClientRect();
        const panel = scroll.closest(".editor-workarea")?.querySelector<HTMLElement>(".editor-toolpanel");
        const panelBounds = panel?.getBoundingClientRect();
        const overlaps = panelBounds && panelBounds.width > 0 && panelBounds.height > 0
          && panelBounds.left < bounds.right && panelBounds.right > bounds.left
          && panelBounds.top < bounds.bottom && panelBounds.bottom > bounds.top;
        const visibleHeight = Math.max(0, Math.min(bounds.bottom, overlaps ? panelBounds.top : bounds.bottom) - bounds.top);
        const top = Math.max(0, (bounds.top - element.getBoundingClientRect().top) / scale);
        continuousRoot.style.setProperty("--editor-visible-top", `${top}px`);
        continuousRoot.style.setProperty("--editor-viewport-height", `${visibleHeight / scale}px`);
        child.dispatchEvent(new Event("hy-editor-scroll"));
      };
      let pending = 0;
      const resize = () => {
        child.cancelAnimationFrame(pending);
        pending = child.requestAnimationFrame(() => {
          setHeight(Math.ceil(doc.body.getBoundingClientRect().height));
          updateViewport();
        });
      };
      const observer = new ResizeObserver(resize);
      observer.observe(doc.body);
      scroll.addEventListener("scroll", updateViewport, { passive: true });
      const viewportObserver = new ResizeObserver(updateViewport);
      viewportObserver.observe(scroll);
      viewportObserver.observe(element);
      const panel = scroll.closest(".editor-workarea")?.querySelector<HTMLElement>(".editor-toolpanel");
      if (panel) viewportObserver.observe(panel);
      resize();
      cleanup = () => {
        child.cancelAnimationFrame(pending);
        observer.disconnect();
        viewportObserver.disconnect();
        scroll.removeEventListener("scroll", updateViewport);
        continuousRoot.style.removeProperty("--editor-visible-top");
        continuousRoot.style.removeProperty("--editor-viewport-height");
        waitingWindow?.removeEventListener("hy-editor-preview-hydrated", attach);
        waitingWindow = null;
      };
    };
    element.addEventListener("load", attach);
    if (element.contentDocument?.readyState === "complete") attach();
    return () => { cleanup(); widthObserver.disconnect(); element.removeEventListener("load", attach); };
  }, [frame, workspace, ready]);
  return { height, availableWidth };
}
