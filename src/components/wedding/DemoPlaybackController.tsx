"use client";

import { useInvitationLocale } from "@/components/i18n/LocaleProvider";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { TemplateSlug } from "@/lib/catalog";
import { previewCommandSchema, trustedPreviewMessage, type PreviewState } from "@/lib/preview-message-types";
import { startCinematicPlayback } from "./cinematic-playback";

const subscribeMotion = (notify: () => void) => {
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
};

export function DemoPlaybackController({ slug, session, embed, autoPreview = false, musicAvailable = false, suspendMusicOnCleanup = true }: { slug: TemplateSlug; session: string | null; embed: boolean; autoPreview?: boolean; musicAvailable?: boolean; suspendMusicOnCleanup?: boolean }) {
  const { t } = useInvitationLocale();
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const reducedMotion = useSyncExternalStore(subscribeMotion, () => window.matchMedia("(prefers-reduced-motion: reduce)").matches, () => false);
  const controls = useRef<{ play: () => void; pause: () => void; restart: () => void } | null>(null);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let playing = false;
    let music = false;
    let animation = 0;
    let readyFrame = 0;
    let previous = 0;
    let expectedScroll = window.scrollY;
    const root = document.documentElement;
    root.dataset.demoEmbed = String(embed);
    root.dataset.demoOpened = "true";
    const report = () => {
      if (autoPreview) setPreviewPlaying(playing);
      if (embed && session) window.parent.postMessage({
        channel: "hy-preview/v1", type: "state", session, slug,
        playing, music, opened: true, reducedMotion: media.matches, musicAvailable,
      } satisfies PreviewState, window.location.origin);
    };
    const pause = () => {
      playing = false;
      cancelAnimationFrame(readyFrame);
      readyFrame = 0;
      cancelAnimationFrame(animation);
      report();
    };
    const play = () => {
      if (!media.matches && !playing) { playing = true; expectedScroll = window.scrollY; previous = performance.now(); animation = requestAnimationFrame(tick); }
      report();
    };
    const tick = (time: number) => {
      if (!playing) return;
      const elapsed = Math.min(64, time - previous);
      previous = time;
      if (document.querySelector("dialog[open]")) { animation = requestAnimationFrame(tick); return; }
      window.scrollBy({ top: elapsed * 0.035, behavior: "instant" });
      expectedScroll = window.scrollY;
      if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) { pause(); return; }
      animation = requestAnimationFrame(tick);
    };
    const restart = () => {
      pause();
      window.scrollTo({ top: 0, behavior: "instant" });
      expectedScroll = 0;
      window.dispatchEvent(new Event("hy-animation-restart"));
      play();
    };
    const musicCommand = (command: "toggle" | "stop") => window.dispatchEvent(new CustomEvent("hy-demo-music-command", { detail: command }));
    if (embed && session && new URLSearchParams(window.location.search).get("cinematic") === "true") {
      root.dataset.cinematic = "true";
      const cleanup = startCinematicPlayback({
        slug, session, media, musicAvailable,
        musicCommand,
      });
      return () => {
        cleanup();
        delete root.dataset.demoEmbed;
        delete root.dataset.cinematic;
        delete root.dataset.demoOpened;
        if (suspendMusicOnCleanup) window.dispatchEvent(new CustomEvent("hy-demo-music-command", { detail: "suspend" }));
      };
    }
    const receive = (event: MessageEvent) => {
      if (!embed || !session || window.parent === window || !trustedPreviewMessage(event, window.location.origin, window.parent)) return;
      const result = previewCommandSchema.safeParse(event.data);
      if (!result.success || result.data.slug !== slug || result.data.session !== session) return;
      switch (result.data.command) {
        case "ping": report(); break;
        case "play":
          play();
          break;
        case "pause": pause(); break;
        case "restart":
          restart();
          break;
        case "music": musicCommand("toggle"); break;
        case "stop": pause(); musicCommand("stop"); break;
      }
    };
    const manual = (event: Event) => {
      if (event.target instanceof Element && event.target.closest(".demo-auto-controls, .demo-header-actions, .publishing-dialog, .floating-wishes, .wish-compose")) return;
      if (playing || readyFrame) pause();
    };
    const scroll = () => { if (playing && !document.querySelector("dialog[open]") && Math.abs(window.scrollY - expectedScroll) > 1) pause(); };
    const restored = () => { expectedScroll = window.scrollY; previous = performance.now(); };
    const keydown = (event: KeyboardEvent) => {
      manual(event);
      if (embed && event.key === "Escape" && !document.querySelector("dialog[open]")) {
        // Escape from a focused iframe does not reach the parent dialog.
        window.parent.postMessage({ channel: "hy-preview/v1", type: "close", session, slug }, window.location.origin);
      }
    };
    const musicState = (event: Event) => { if (event instanceof CustomEvent && typeof event.detail === "boolean") { music = event.detail; report(); } };
    const visibility = () => { if (document.hidden) pause(); };
    window.addEventListener("message", receive);
    window.addEventListener("wheel", manual, { passive: true });
    window.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("touchstart", manual, { passive: true });
    window.addEventListener("pointerdown", manual);
    window.addEventListener("keydown", keydown);
    window.addEventListener("hy-demo-music-state", musicState);
    window.addEventListener("hy-demo-scroll-restored", restored);
    document.addEventListener("visibilitychange", visibility);
    const motion = () => { if (media.matches) pause(); };
    media.addEventListener("change", motion);
    controls.current = { play, pause, restart };
    if ((embed && session) || autoPreview) readyFrame = requestAnimationFrame(() => { readyFrame = requestAnimationFrame(() => { readyFrame = 0; play(); }); });
    else report();
    return () => {
      cancelAnimationFrame(readyFrame);
      cancelAnimationFrame(animation);
      controls.current = null;
      delete root.dataset.demoEmbed;
      if (suspendMusicOnCleanup) window.dispatchEvent(new CustomEvent("hy-demo-music-command", { detail: "suspend" }));
      delete document.documentElement.dataset.demoOpened;
      window.removeEventListener("message", receive);
      window.removeEventListener("wheel", manual);
      window.removeEventListener("scroll", scroll);
      window.removeEventListener("touchstart", manual);
      window.removeEventListener("pointerdown", manual);
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("hy-demo-music-state", musicState);
      window.removeEventListener("hy-demo-scroll-restored", restored);
      document.removeEventListener("visibilitychange", visibility);
      media.removeEventListener("change", motion);
    };
  }, [embed, session, slug, autoPreview, musicAvailable, suspendMusicOnCleanup]);
  return <>
    {autoPreview && <div className="demo-auto-controls" role="group" aria-label={t("Điều khiển bản xem trước")}>
      <button type="button" disabled={reducedMotion} onClick={() => previewPlaying ? controls.current?.pause() : controls.current?.play()}>{t(previewPlaying ? "Tạm dừng tự cuộn" : "Tiếp tục tự cuộn")}</button>
      <button type="button" onClick={() => controls.current?.restart()}>{t("Phát lại từ đầu")}</button>
    </div>}
  </>;
}
