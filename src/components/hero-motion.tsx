"use client";

import { useEffect, useRef } from "react";

export function HeroMotion() {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const hero = marker.current?.closest<HTMLElement>(".studio-hero");
    const composition = hero?.querySelector<HTMLElement>(".hero-invitation-tilt");
    const media = window.matchMedia("(min-width: 801px) and (hover: hover) and (prefers-reduced-motion: no-preference)");
    if (!hero || !composition) return;

    let frame = 0;
    const updateScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const progress = Math.min(window.scrollY / hero.offsetHeight, 1);
        hero.style.setProperty("--hero-parallax", `${progress * 55}px`);
        hero.style.setProperty("--hero-decoration-opacity", `${1 - progress}`);
      });
    };
    const move = (event: PointerEvent) => {
      const bounds = hero.getBoundingClientRect();
      composition.style.setProperty("--tilt-x", `${((event.clientY - bounds.top) / bounds.height - 0.5) * -6}deg`);
      composition.style.setProperty("--tilt-y", `${((event.clientX - bounds.left) / bounds.width - 0.5) * 8}deg`);
    };
    const reset = () => {
      composition.style.removeProperty("--tilt-x");
      composition.style.removeProperty("--tilt-y");
    };
    const configure = () => {
      window.removeEventListener("scroll", updateScroll);
      hero.removeEventListener("pointermove", move);
      hero.removeEventListener("pointerleave", reset);
      cancelAnimationFrame(frame);
      hero.style.removeProperty("--hero-parallax");
      hero.style.removeProperty("--hero-decoration-opacity");
      reset();
      if (media.matches) {
        window.addEventListener("scroll", updateScroll, { passive: true });
        hero.addEventListener("pointermove", move, { passive: true });
        hero.addEventListener("pointerleave", reset);
        updateScroll();
      }
    };
    configure();
    media.addEventListener("change", configure);
    return () => {
      media.removeEventListener("change", configure);
      window.removeEventListener("scroll", updateScroll);
      hero.removeEventListener("pointermove", move);
      hero.removeEventListener("pointerleave", reset);
      cancelAnimationFrame(frame);
      reset();
    };
  }, []);
  return <span ref={marker} hidden />;
}
