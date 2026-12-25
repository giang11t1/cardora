"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { subscribeMusicLibrary, type WeddingMusicSettings } from "../../../lib/wedding-audio.ts";
import { MusicPlayback, musicRouteEligible, musicSessions, publishMusicRoute, type MusicSession, type PlaybackState } from "./playback.ts";
import "./music.css";
import { useInvitationLocale } from "@/components/i18n/LocaleProvider";

export interface WeddingMusicPlayerProps { settings: WeddingMusicSettings; openingLocked?: boolean; published?: boolean; demo?: boolean }

export function MusicRouteLifecycle() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  useLayoutEffect(() => {
    publishMusicRoute();
    if (window === window.top) window.dispatchEvent(new Event("hy-invitation-route-change"));
  }, [pathname, search]);
  return null;
}

export function WeddingMusicPlayer({ settings, openingLocked = false, published = false, demo = false }: WeddingMusicPlayerProps) {
  const { t } = useInvitationLocale();
  const locked = useRef(openingLocked);
  const openingRequested = useRef(false);
  const engine = useRef<MusicPlayback | null>(null);
  const [state, setState] = useState<PlaybackState>({ playing: false, loading: false, error: "", track: null });
  const stateRef = useRef<PlaybackState>({ playing: false, loading: false, error: "", track: null });
  const pausedByGuest = useRef(false);
  const automaticAttempted = useRef(false);
  const route = useRef("");
  const draft = useRef<string | null>(null);
  const sessionKey = useRef("");
  const sessions = useRef<Map<string, MusicSession> | null>(null);
  const [revision, setRevision] = useState(0);
  const eligible = settings.enabled && !!settings.trackId;
  const attempt = useEffectEvent((explicit = false) => {
    if (!eligible || !settings.trackId || locked.current) return;
    if (!explicit && (settings.start === "manual" || pausedByGuest.current)) return;
    if (stateRef.current.playing || stateRef.current.loading) return;
    void engine.current?.play(settings.trackId);
  });
  const toggle = () => {
    if (stateRef.current.playing || stateRef.current.loading) {
      pausedByGuest.current = true;
      if (engine.current) sessions.current?.set(sessionKey.current, { ...engine.current.session, disabled: true });
      engine.current?.pause();
    } else {
      pausedByGuest.current = false;
      if (engine.current) sessions.current?.set(sessionKey.current, { ...engine.current.session, disabled: false });
      if (eligible && settings.trackId) void engine.current?.play(settings.trackId);
    }
  };
  const commandToggle = useEffectEvent(() => toggle());
  const recover = useEffectEvent((interaction = false) => {
    if (!locked.current && eligible && !pausedByGuest.current && musicRouteEligible(route.current, draft.current) && settings.volume > 0 && document.visibilityState === "visible") void engine.current?.resume(interaction && demo);
  });
  const opening = useEffectEvent(() => {
    if (demo && openingRequested.current) return;
    locked.current = false;
    openingRequested.current = !published || settings.start !== "manual";
    if (openingRequested.current && !pausedByGuest.current && stateRef.current.track) attempt(true);
  });
  useEffect(() => {
    const url = new URL(window.location.href);
    draft.current = url.searchParams.get("draft");
    const slug = url.pathname.split("/").pop();
    const quickPreview = window !== window.top && url.searchParams.get("quickPreview") === "true";
    route.current = quickPreview ? window.top!.location.pathname : window === window.top ? url.pathname
      : url.searchParams.get("editorPreview") === "true" ? `/editor/${url.searchParams.get("draft") ?? slug}` : `/templates/${slug}`;
    sessionKey.current = quickPreview ? `quick-preview:${url.searchParams.get("previewSession")}` : `${url.pathname}:${url.searchParams.get("draft") ?? ""}`;
    sessions.current = musicSessions();
    const saved = sessions.current.get(sessionKey.current);
    pausedByGuest.current = saved?.disabled ?? false;
    const playback = new MusicPlayback((next) => {
      stateRef.current = next;
      setState(next);
      const current = engine.current?.session;
      if (current?.trackId) sessions.current?.set(sessionKey.current, {
        ...current, disabled: sessions.current.get(sessionKey.current)?.disabled ?? pausedByGuest.current,
      });
      window.dispatchEvent(new CustomEvent("hy-demo-music-state", { detail: next.playing }));
    }, () => !locked.current && musicRouteEligible(route.current, draft.current) && !sessions.current?.get(sessionKey.current)?.disabled, published, demo);
    engine.current = playback;
    const listener = (event: Event) => {
      const detail: unknown = (event as CustomEvent<unknown>).detail;
      // Standalone Demo audio is owned here, not by the scroll controller's effect cleanup.
      if (detail === "suspend" && (!demo || document.hidden || !musicRouteEligible(route.current, draft.current))) playback.suspend();
      if (detail === "stop") {
        if (musicRouteEligible(route.current, draft.current)) playback.stop();
        else playback.suspend();
      }
      if (detail === "toggle" && musicRouteEligible(route.current, draft.current)) commandToggle();
      if (detail === "opening") opening();
    };
    const suspend = () => playback.suspend();
    const visibility = () => { if (document.hidden) suspend(); else recover(); };
    const foreground = () => recover();
    const interaction = (event: Event) => {
      if (!event.isTrusted || !playback.recoveryPending) return;
      if (event.target instanceof Element && event.target.closest(".wedding-music-toggle")) return;
      recover(true);
    };
    const stop = () => playback.stop();
    const unsubscribe = subscribeMusicLibrary(() => { stop(); setRevision((value) => value + 1); });
    window.addEventListener("hy-demo-music-command", listener);
    window.addEventListener("pagehide", suspend);
    window.addEventListener("pageshow", foreground);
    window.addEventListener("focus", foreground);
    document.addEventListener("visibilitychange", visibility);
    document.addEventListener("freeze", suspend);
    document.addEventListener("resume", foreground);
    document.addEventListener("pointerdown", interaction, true);
    document.addEventListener("keydown", interaction, true);
    return () => {
      window.removeEventListener("hy-demo-music-command", listener);
      window.removeEventListener("pagehide", suspend);
      window.removeEventListener("pageshow", foreground);
      window.removeEventListener("focus", foreground);
      document.removeEventListener("visibilitychange", visibility);
      document.removeEventListener("freeze", suspend);
      document.removeEventListener("resume", foreground);
      document.removeEventListener("pointerdown", interaction, true);
      document.removeEventListener("keydown", interaction, true);
      if (playback.session.trackId) sessions.current?.set(sessionKey.current, {
        ...playback.session, disabled: sessions.current.get(sessionKey.current)?.disabled ?? pausedByGuest.current,
      });
      unsubscribe(); playback.destroy(); engine.current = null;
      if (quickPreview) sessions.current?.delete(sessionKey.current);
    };
  }, [published, demo]);
  useEffect(() => {
    const playback = engine.current;
    if (!playback || !eligible || !settings.trackId) { playback?.stop(); return; }
    let active = true;
    automaticAttempted.current = false;
    const saved = sessions.current?.get(sessionKey.current);
    void playback.prepare(settings.trackId).then((prepared) => {
      if (active && prepared && !automaticAttempted.current) {
        if (saved?.trackId === settings.trackId) playback.restoreTime(saved.time);
        automaticAttempted.current = true;
        if (locked.current) return;
        if ((saved?.intended || openingRequested.current) && !pausedByGuest.current) void playback.play(settings.trackId!);
        else attempt();
      }
    });
    return () => { active = false; };
  }, [eligible, settings.trackId, revision]);
  useEffect(() => { engine.current?.configure(settings.volume, settings.loop); }, [settings.volume, settings.loop]);
  if (!eligible) return null;
  return <aside className="music-control wedding-music music-icon-only" aria-label={t("Nhạc nền thiệp cưới")} hidden={openingLocked}>
    <button type="button" className="wedding-music-toggle" onClick={() => toggle()} aria-pressed={state.playing}
      aria-label={t(state.playing ? "Tắt nhạc nền" : "Bật nhạc nền")} aria-busy={state.loading}
      title={t(state.error || (state.playing ? "Tạm dừng nhạc" : "Chạm để phát nhạc"))}>
      <span className={`wedding-music-disc${state.playing ? " is-playing" : ""}`} aria-hidden="true">♪</span>
    </button>
    <span className="hy-music-sr-only" role="status">{t(state.error || (state.loading ? "Đang tải nhạc…" : state.playing ? "Đang phát nhạc nền" : "Chạm nút đĩa nhạc để phát"))}</span>
  </aside>;
}

export default WeddingMusicPlayer;
