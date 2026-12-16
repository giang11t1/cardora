import type { TemplateSlug } from "@/lib/catalog";
import { previewCommandSchema, trustedPreviewMessage, type PreviewState } from "@/lib/preview-message-types";

const stops: [string, number][] = [
  [".couple-section", 2000], [".story-section", 2500], ["#gallery", 3000],
  [".wedding-countdown, #wedding-calendar", 2000], ["#events", 2000],
  ["#rsvp", 2000], [".gift-section", 2000], [".wedding-closing", 4000],
];

export function startCinematicPlayback({ slug, session, media, musicCommand, musicAvailable, speed = 55 }: {
  slug: TemplateSlug; session: string; media: MediaQueryList;
  musicCommand: (command: "toggle" | "stop") => void;
  musicAvailable: boolean; speed?: number;
}) {
  let intended = !media.matches;
  let visible = false;
  let pageActive = !document.hidden;
  let music = false;
  let frame = 0;
  let previous = 0;
  let wait = 2000;
  let returning = false;
  let returnFrom = 0;
  let returnElapsed = 0;
  let position = 0;
  let composing = !!document.querySelector(".wish-compose[open]");
  const visited = new Set<Element>();
  const report = () => window.parent.postMessage({
    channel: "hy-preview/v1", type: "state", session, slug,
    playing: intended && visible && pageActive && !composing, music, opened: true, reducedMotion: media.matches, musicAvailable,
  } satisfies PreviewState, window.location.origin);
  const running = () => intended && visible && pageActive && !composing;
  const schedule = () => {
    if (running() && !frame) { previous = 0; frame = requestAnimationFrame(tick); }
    if (!running() && frame) { cancelAnimationFrame(frame); frame = 0; previous = 0; }
    report();
  };
  const tick = (time: number) => {
    frame = 0;
    if (!running()) return;
    const elapsed = previous ? Math.min(64, time - previous) : 0;
    previous = time;
    if (wait > 0) {
      wait = Math.max(0, wait - elapsed);
    } else if (returning) {
      returnElapsed = Math.min(4000, returnElapsed + elapsed);
      const progress = returnElapsed / 4000;
      window.scrollTo({ top: returnFrom * (1 - progress * progress * (3 - 2 * progress)), behavior: "instant" });
      if (progress === 1) {
        returning = false;
        position = 0;
        visited.clear();
        wait = 2000;
        window.dispatchEvent(new Event("hy-animation-restart"));
      }
    } else {
      const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      position = Math.min(max, position + speed * elapsed / 1000);
      window.scrollTo({ top: position, behavior: "instant" });
      for (const [selector, duration] of stops) {
        const element = document.querySelector(selector);
        if (!element || visited.has(element)) continue;
        const top = element.getBoundingClientRect().top;
        if (top <= window.innerHeight * 0.45 && top > -window.innerHeight * 0.5) {
          visited.add(element);
          wait = duration;
          break;
        }
      }
      if (window.scrollY >= max - 1) {
        wait = Math.max(wait, 4000);
        returning = true;
        returnFrom = window.scrollY;
        returnElapsed = 0;
      }
    }
    frame = requestAnimationFrame(tick);
  };
  const interactive = (event: Event) => event.target instanceof Element
    && !!event.target.closest(".floating-wishes, .wish-compose, .wedding-music");
  const manual = (event: Event) => {
    if (composing || interactive(event)) return;
    if (intended) { intended = false; returning = false; schedule(); }
  };
  const keydown = (event: KeyboardEvent) => {
    if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "].includes(event.key)) manual(event);
  };
  const receive = (event: MessageEvent) => {
    if (!trustedPreviewMessage(event, window.location.origin, window.parent)) return;
    const result = previewCommandSchema.safeParse(event.data);
    if (!result.success || result.data.slug !== slug || result.data.session !== session) return;
    switch (result.data.command) {
      case "ping": break;
      case "visible": visible = true; break;
      case "hidden": visible = false; break;
      case "play": intended = true; position = window.scrollY; break;
      case "pause": intended = false; break;
      case "restart":
        window.scrollTo({ top: 0, behavior: "instant" });
        position = 0;
        visited.clear();
        returning = false;
        wait = 2000;
        intended = !media.matches;
        window.dispatchEvent(new Event("hy-animation-restart"));
        break;
      case "music": musicCommand("toggle"); break;
      case "stop": intended = false; musicCommand("stop"); break;
    }
    schedule();
  };
  const visibility = () => { pageActive = !document.hidden; schedule(); };
  const hide = () => { pageActive = false; schedule(); };
  const show = () => { pageActive = !document.hidden; schedule(); };
  const motion = () => { if (media.matches) intended = false; schedule(); };
  const musicState = (event: Event) => { if (event instanceof CustomEvent && typeof event.detail === "boolean") { music = event.detail; report(); } };
  const forms = new MutationObserver(() => {
    const open = !!document.querySelector(".wish-compose[open]");
    if (open === composing) return;
    composing = open;
    schedule();
  });
  forms.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open"] });
  window.addEventListener("message", receive);
  window.addEventListener("wheel", manual, { passive: true });
  window.addEventListener("touchstart", manual, { passive: true });
  window.addEventListener("pointerdown", manual);
  window.addEventListener("keydown", keydown);
  window.addEventListener("pagehide", hide);
  window.addEventListener("pageshow", show);
  document.addEventListener("visibilitychange", visibility);
  document.addEventListener("freeze", hide);
  document.addEventListener("resume", show);
  window.addEventListener("hy-demo-music-state", musicState);
  media.addEventListener("change", motion);
  report();
  return () => {
    cancelAnimationFrame(frame);
    forms.disconnect();
    window.removeEventListener("message", receive);
    window.removeEventListener("wheel", manual);
    window.removeEventListener("touchstart", manual);
    window.removeEventListener("pointerdown", manual);
    window.removeEventListener("keydown", keydown);
    window.removeEventListener("pagehide", hide);
    window.removeEventListener("pageshow", show);
    document.removeEventListener("visibilitychange", visibility);
    document.removeEventListener("freeze", hide);
    document.removeEventListener("resume", show);
    window.removeEventListener("hy-demo-music-state", musicState);
    media.removeEventListener("change", motion);
  };
}
