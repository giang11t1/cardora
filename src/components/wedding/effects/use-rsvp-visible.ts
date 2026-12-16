"use client";

import { useSyncExternalStore } from "react";

function snapshot() {
  const section = document.getElementById("rsvp");
  if (!section) return false;
  const rect = section.getBoundingClientRect();
  if (document.documentElement.dataset.continuousEditor === "true") {
    const styles = getComputedStyle(document.documentElement);
    const top = parseFloat(styles.getPropertyValue("--editor-visible-top")) || 0;
    const height = parseFloat(styles.getPropertyValue("--editor-viewport-height"));
    return height > 0 && rect.bottom > top && rect.top < top + height;
  }
  return rect.bottom > 0 && rect.top < window.innerHeight;
}

function subscribe(update: () => void) {
  let target: Element | null = null;
  const resize = new ResizeObserver(update);
  const bind = () => {
    const next = document.getElementById("rsvp");
    if (target !== next) {
      if (target) resize.unobserve(target);
      target = next;
      if (target) resize.observe(target);
      update();
    }
  };
  const observer = new MutationObserver(bind);
  observer.observe(document.body, { childList: true, subtree: true });
  bind();
  window.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", update);
  window.addEventListener("hy-editor-scroll", update);
  return () => {
    observer.disconnect();
    resize.disconnect();
    window.removeEventListener("scroll", update);
    window.removeEventListener("resize", update);
    window.removeEventListener("hy-editor-scroll", update);
  };
}

export function useRsvpVisible() {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
