"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { attachImageTouchGestures } from "@/lib/image-touch-gestures";
import { defaultImageTransform, type ImageTransform } from "@/lib/image-transform";

export function GalleryTouchImage({ children, zoom = 1, onZoom, onOpen, onSwipe, onInteraction, resetKey }: {
  children: ReactNode; zoom?: number; onZoom?: (zoom: number) => void; onOpen?: () => void; onSwipe?: (offset: number) => void; onInteraction?: () => void; resetKey?: string | number | null;
}) {
  const root = useRef<HTMLDivElement>(null);
  const value = useRef<ImageTransform>({ ...defaultImageTransform });
  const callbacks = useRef({ onZoom, onOpen, onSwipe, onInteraction });
  useEffect(() => { callbacks.current = { onZoom, onOpen, onSwipe, onInteraction }; }, [onZoom, onOpen, onSwipe, onInteraction]);
  const render = useRef<(next: ImageTransform, animate?: boolean) => void>(() => {});
  useEffect(() => {
    const element = root.current!;
    const surface = element.querySelector<HTMLElement>(".module-photo")!;
    let animation = 0;
    const update = (next: ImageTransform, animate = false) => {
      const width = element.clientWidth, height = element.clientHeight;
      if (!width || !height) return;
      const scale = Math.max(1, Math.min(4, next.scale));
      const img = surface.querySelector("img");
      const contain = img && getComputedStyle(img).objectFit === "contain";
      const base = img?.naturalWidth && contain ? Math.min(width / img.naturalWidth, height / img.naturalHeight) : 0;
      const contentWidth = base && img ? img.naturalWidth * base : width;
      const contentHeight = base && img ? img.naturalHeight * base : height;
      const limitX = Math.max(0, (contentWidth * scale - width) / 2 / width);
      const limitY = Math.max(0, (contentHeight * scale - height) / 2 / height);
      value.current = { ...next, scale, positionX: scale === 1 ? 0 : Math.max(-limitX, Math.min(limitX, next.positionX)),
        positionY: scale === 1 ? 0 : Math.max(-limitY, Math.min(limitY, next.positionY)) };
      cancelAnimationFrame(animation);
      animation = requestAnimationFrame(() => {
        const current = value.current;
        surface.style.transition = animate && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "transform 180ms ease-out" : "none";
        surface.style.transform = `translate(${current.positionX * width}px, ${current.positionY * height}px) scale(${current.scale})`;
        element.dataset.viewZoom = String(Number(current.scale.toFixed(4)));
        element.style.touchAction = current.scale > 1 ? "none" : "pan-x pan-y";
        if (animate) callbacks.current.onZoom?.(current.scale);
      });
    };
    render.current = update;
    const cleanup = attachImageTouchGestures(element, {
      getValue: () => value.current, getSize: () => ({ frame: { width: element.clientWidth, height: element.clientHeight },
        image: { width: element.clientWidth, height: element.clientHeight } }),
      onChange: update, maximumScale: 4,
      isEnabled: () => !element.closest('.invitation-theme[data-continuous-editor="true"]'),
      onSingleTap: () => callbacks.current.onOpen?.(),
      onSwipe: (offset) => callbacks.current.onSwipe?.(offset),
      onGestureStart: () => callbacks.current.onInteraction?.(),
      onGestureEnd: () => callbacks.current.onZoom?.(value.current.scale),
      onDoubleTap: (x, y) => {
        const scale = value.current.scale > 1 ? 1 : 2;
        const ratio = scale / value.current.scale;
        update({ ...value.current, scale, positionX: x - (x - value.current.positionX) * ratio,
          positionY: y - (y - value.current.positionY) * ratio }, true);
      },
    });
    const observer = new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) update({ ...defaultImageTransform }, true); });
    observer.observe(element);
    const resize = new ResizeObserver(() => update(value.current));
    resize.observe(element);
    const strip = element.closest<HTMLElement>(".module-gallery-images");
    let stripPosition = strip?.scrollLeft ?? 0;
    const switching = () => {
      if (strip && strip.scrollLeft !== stripPosition) {
        stripPosition = strip.scrollLeft;
        if (value.current.scale > 1) update({ ...defaultImageTransform }, true);
      }
    };
    strip?.addEventListener("scroll", switching, { passive: true });
    return () => { cleanup(); observer.disconnect(); resize.disconnect(); strip?.removeEventListener("scroll", switching); cancelAnimationFrame(animation); surface.style.removeProperty("transform"); surface.style.removeProperty("transition"); };
  }, []);
  useEffect(() => {
    if (zoom !== value.current.scale) render.current({ ...value.current, scale: zoom }, true);
  }, [zoom]);
  useEffect(() => {
    if (resetKey !== undefined) render.current({ ...defaultImageTransform }, true);
  }, [resetKey]);
  return <div ref={root} className="gallery-touch-frame" data-view-zoom="1">{children}</div>;
}
