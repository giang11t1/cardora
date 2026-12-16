"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";

const hoverQuery = "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)";
let activePreview: { owner: string; stop: () => void } | null = null;

export function useThumbnailPreview(enabled: boolean) {
  const owner = useId();
  const viewport = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cleanup = useRef<(() => void) | null>(null);
  const lifecycle = useRef<(() => void) | null>(null);
  const [mounted, setMounted] = useState(false);
  const [ready, setReady] = useState(false);

  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    cleanup.current?.();
    cleanup.current = null;
    lifecycle.current?.();
    lifecycle.current = null;
    if (activePreview?.owner === owner) activePreview = null;
    setReady(false);
    setMounted(false);
  }, [owner]);
  const enter = () => {
    if (!enabled || !window.matchMedia(hoverQuery).matches) return;
    activePreview?.stop();
    activePreview = { owner, stop };
    const media = window.matchMedia(hoverQuery);
    const changed = () => { if (!media.matches) stop(); };
    const hidden = () => { if (document.hidden) stop(); };
    const observer = new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) stop(); });
    if (viewport.current) observer.observe(viewport.current);
    media.addEventListener("change", changed);
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("blur", stop);
    lifecycle.current = () => {
      observer.disconnect();
      media.removeEventListener("change", changed);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("blur", stop);
    };
    timer.current = setTimeout(() => {
      timer.current = null;
      setMounted(true);
    }, 250);
  };

  useEffect(() => stop, [stop]);

  const loaded = () => {
    cleanup.current?.();
    const iframe = frame.current;
    const stage = viewport.current;
    const win = iframe?.contentWindow;
    const doc = iframe?.contentDocument;
    if (!iframe || !stage || !win || !doc) return;
    let raf = 0;
    let previous = 0;
    let position = 0;
    let returning: number | null = null;
    let returnStart = 0;
    let scale = 1;
    let started = false;
    let fontsReady = false;
    let disposed = false;
    const deadline = performance.now() + 15000;
    const resize = () => {
      scale = stage.clientWidth / 390;
      if (!scale) return;
      iframe.style.width = "390px";
      iframe.style.height = `${stage.clientHeight / scale}px`;
      iframe.style.zoom = String(scale);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    resize();
    void doc.fonts.ready.then(() => { fontsReady = true; });
    const tick = (now: number) => {
      if (disposed) return;
      if (!started) {
        const hero = doc.querySelector(".wedding-hero");
        const images = hero ? Array.from(hero.querySelectorAll("img")) : [];
        if (fontsReady && doc.querySelector("[data-thumbnail-ready]") && hero && images.every((image) => image.complete)) {
          win.scrollTo({ top: 0, behavior: "instant" });
          started = true;
          setReady(true);
        } else if (now > deadline) {
          console.warn("Cardora: invitation thumbnail did not become ready.", iframe.src);
          stop();
          return;
        }
        previous = now;
      } else {
        const distance = Math.max(0, doc.documentElement.scrollHeight - win.innerHeight);
        const elapsed = Math.min(now - previous, 50);
        previous = now;
        if (returning !== null) {
          const progress = Math.min(1, (now - returning) / 1200);
          position = returnStart * (1 - progress * progress * (3 - 2 * progress));
          if (progress === 1) {
            returning = null;
            win.dispatchEvent(new Event("hy-animation-restart"));
          }
        } else {
          position = Math.min(distance, position + elapsed * 0.08 / scale);
          if (distance > 0 && position >= distance) {
            returning = now;
            returnStart = position;
          }
        }
        iframe.dataset.scrollPhase = returning === null ? "forward" : "restart";
        win.scrollTo({ top: position, behavior: "instant" });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    cleanup.current = () => {
      disposed = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      win.scrollTo({ top: 0, behavior: "instant" });
    };
  };
  const failed = () => {
    console.warn("Cardora: invitation thumbnail could not load.");
    stop();
  };
  return { viewport, frame, mounted, ready, enter, stop, loaded, failed };
}
