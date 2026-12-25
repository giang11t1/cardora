"use client";

import { useSyncExternalStore } from "react";

function snapshot(includeGuestbook = false) {
  return [document.getElementById("rsvp"), ...(includeGuestbook ? [document.getElementById("guestbook")] : [])].some((section) => {
    if (!section) return false;
    const rect = section.getBoundingClientRect();
    const preview = section.closest<HTMLElement>('.invitation-theme[data-continuous-editor="true"]');
    if (preview) {
      const styles = getComputedStyle(preview);
      const top = parseFloat(styles.getPropertyValue("--editor-visible-top")) || 0;
      const height = parseFloat(styles.getPropertyValue("--editor-viewport-height"));
      return height > 0 && rect.bottom > top && rect.top < top + height;
    }
    return rect.bottom > 0 && rect.top < window.innerHeight;
  });
}

function subscribe(update: () => void) {
  let targets: Element[] = [];
  const resize = new ResizeObserver(update);
  const bind = () => {
    const next = [document.getElementById("rsvp"), document.getElementById("guestbook")].filter((node): node is HTMLElement => !!node);
    if (targets.length !== next.length || targets.some((node, index) => node !== next[index])) {
      targets.forEach((node) => resize.unobserve(node));
      targets = next;
      targets.forEach((node) => resize.observe(node));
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

const rsvpSnapshot = () => snapshot();
const formsSnapshot = () => snapshot(true);
export function useRsvpVisible(includeGuestbook = false) {
  return useSyncExternalStore(subscribe, includeGuestbook ? formsSnapshot : rsvpSnapshot, () => false);
}
