"use client";

import { createContext, Suspense, useCallback, useContext, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { getTemplate, type TemplateInfo } from "@/lib/catalog";
import { MusicRouteLifecycle } from "../wedding/music/WeddingMusicPlayer";
import { musicSessions } from "../wedding/music/playback";
import { useAppLocale } from "../i18n/LocaleProvider";
import { acquireMusicPlayback } from "../wedding/music/shared-playback";
import { defaultPresentation, presentationKey, weddingPresentationSchema } from "@/lib/wedding-document";
import { preloadMusicLibrary } from "@/lib/wedding-audio";

const TemplatePreviewModal = dynamic(() => import("./TemplatePreviewModal").then((module) => module.TemplatePreviewModal));

const PreviewContext = createContext<((template: TemplateInfo, variant?: string) => void) | null>(null);

export function TemplatePreviewProvider({ children }: { children: React.ReactNode }) {
  const [template, setTemplate] = useState<TemplateInfo | null>(null);
  const [variant, setVariant] = useState("original");
  const trigger = useRef<HTMLElement | null>(null);
  const music = useRef<ReturnType<typeof acquireMusicPlayback> | null>(null);
  const navigationMusic = useRef<{ lease: ReturnType<typeof acquireMusicPlayback>; path: string } | null>(null);
  useEffect(() => () => music.current?.release(), []);
  useEffect(() => {
    if (/^\/(?:templates\/?)?$/.test(window.location.pathname)) {
      void preloadMusicLibrary().catch((error: unknown) => console.error("[music library] preview preload failed", error));
    }
  }, []);
  useEffect(() => {
    const navigate = (event: MouseEvent) => {
      if (!event.isTrusted || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      const match = url.pathname.match(/^\/(templates|editor)\/([^/]+)\/?$/);
      const selected = match && getTemplate(match[2]);
      if (!match || !selected) return;
      let settings = defaultPresentation(selected.slug).music;
      if (match[1] === "editor") {
        try {
          const raw = localStorage.getItem(presentationKey(selected.slug));
          const saved = raw ? weddingPresentationSchema.safeParse(JSON.parse(raw)) : null;
          if (saved?.success) settings = saved.data.music;
        } catch (error) { console.error("[music] cannot read saved editor settings", error); return; }
      }
      if (!settings.enabled || !settings.trackId || settings.start === "manual") return;
      navigationMusic.current?.lease.release();
      const originPath = window.location.pathname;
      const path = url.pathname;
      const key = match[1] === "templates" ? `template-preview:${selected.slug}` : `invitation:${selected.slug}`;
      if (musicSessions().get(key)?.disabled) return;
      const lease = acquireMusicPlayback(key, {
        notify: () => {},
        eligible: () => window.location.pathname === path || window.location.pathname === originPath,
      });
      navigationMusic.current = { lease, path };
      lease.playback.configure(settings.volume, settings.loop);
      void lease.playback.play(settings.trackId);
    };
    const routed = () => {
      if (navigationMusic.current && navigationMusic.current.path !== window.location.pathname) {
        navigationMusic.current.lease.release();
        navigationMusic.current = null;
      }
    };
    document.addEventListener("click", navigate, true);
    window.addEventListener("hy-invitation-route-change", routed);
    return () => {
      document.removeEventListener("click", navigate, true);
      window.removeEventListener("hy-invitation-route-change", routed);
      navigationMusic.current?.lease.release();
    };
  }, []);
  const open = useCallback((selected: TemplateInfo, theme = "original") => {
    music.current?.release();
    const settings = defaultPresentation(selected.slug).music;
    const route = window.location.pathname;
    music.current = acquireMusicPlayback(`template-preview:${selected.slug}`, {
      notify: () => {},
      eligible: () => window.location.pathname === route,
    });
    music.current.playback.configure(settings.volume, settings.loop);
    if (settings.enabled && settings.trackId && settings.start !== "manual" &&
        !musicSessions().get(`template-preview:${selected.slug}`)?.disabled) void music.current.playback.play(settings.trackId);
    if (document.activeElement instanceof HTMLElement && !document.activeElement.closest(".live-preview-modal")) trigger.current = document.activeElement;
    setTemplate(selected);
    setVariant(theme);
  }, []);
  const close = useCallback(() => {
    music.current?.release();
    music.current = null;
    setTemplate(null);
    requestAnimationFrame(() => { if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true }); });
  }, []);
  return <PreviewContext.Provider value={open}><Suspense fallback={null}><MusicRouteLifecycle /></Suspense>{children}{template && <TemplatePreviewModal key={template.slug} template={template} variant={variant} onClose={close} onSelect={open} />}</PreviewContext.Provider>;
}

export function useTemplatePreview() {
  const open = useContext(PreviewContext);
  if (!open) throw new Error("Template preview requires TemplatePreviewProvider.");
  return open;
}

export function TemplatePreviewTrigger({ template, children, className }: { template: TemplateInfo; children: React.ReactNode; className?: string }) {
  const open = useTemplatePreview();
  const { t } = useAppLocale();
  return <button className={className ?? "template-preview-thumbnail"} onClick={() => open(template)} aria-label={`${t("Xem trước mẫu")} ${template.name}`}>{children}</button>;
}
