"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

const targets = [
  ".studio-section-heading",
  ".studio-centered-heading",
  ".popular-story-visual",
  ".popular-story-grid > div:last-child",
  ".studio-steps article",
  ".studio-features-grid article",
  ".templates-grid .template-card",
  ".pricing-grid .price-card",
  ".guest-demo-copy > h2",
  ".faq-section > div:first-child",
  ".studio-final-cta > .container",
].join(", ");

export function MarketingReveal() {
  const path = usePathname();
  useEffect(() => {
    if (!("IntersectionObserver" in window) || !Element.prototype.animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const elements = document.querySelectorAll<HTMLElement>(`.marketing #main-content :is(${targets})`);
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        const element = entry.target as HTMLElement;
        const siblings = element.parentElement ? Array.from(element.parentElement.children).filter((child) => child.matches(targets)) : [];
        const delay = Math.min(siblings.indexOf(element) * 90, 360);
        const photo = element.matches(".popular-story-visual");
        element.animate(
          [{ opacity: 0, transform: photo ? "scale(0.97)" : "translateY(20px)" }, { opacity: 1, transform: "none" }],
          { duration: 700, delay: Math.max(0, delay), easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
        );
      }
    }, { threshold: 0.1 });
    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [path]);
  return null;
}
