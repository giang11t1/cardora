import { MusicPlayback, musicSessions, type PlaybackState } from "./playback.ts";
import type { WeddingMusicSettings } from "../../../lib/wedding-audio.ts";

type Lease = { notify: (state: PlaybackState) => void; eligible: () => boolean };
type RegisteredLease = Lease & { detached: () => boolean; release: () => void };
type SharedPlayer = { playback: MusicPlayback; leases: Set<RegisteredLease>; state: PlaybackState };
type MusicHost = Window & { __cardoraMusicPlayers?: Map<string, SharedPlayer> };

function host(): MusicHost {
  try { if (window.top?.location.origin === window.location.origin) return window.top as MusicHost; }
  catch { /* Embedded external sites keep their own audio owner. */ }
  return window as MusicHost;
}

/** Must run in the app shell: discarded iframe realms no longer deliver observer callbacks. */
export function observeMusicPlayers() {
  const view = host();
  const observer = new MutationObserver(() => {
    for (const [key, player] of view.__cardoraMusicPlayers ?? []) {
      for (const lease of player.leases) if (lease.detached()) lease.release();
      if (!player.leases.size) {
        player.playback.destroy();
        view.__cardoraMusicPlayers?.delete(key);
      }
    }
  });
  observer.observe(view.document.body, { childList: true, subtree: true });
  return () => observer.disconnect();
}

export function invitationMusicKey() {
  const url = new URL(window.location.href);
  const slug = url.pathname.split("/").filter(Boolean).at(-1) ?? "";
  if (url.searchParams.get("embed") === "true") return `template-preview:${slug}`;
  const draft = url.searchParams.get("draft");
  if (draft) return `invitation:${draft}`;
  if (url.pathname.startsWith("/w/")) return `published:${slug}`;
  return `invitation:${slug}`;
}

/** A preview trigger and its iframe lease one native player, never competing players. */
export function acquireMusicPlayback(key: string, lease: Lease, published = false) {
  const players = host().__cardoraMusicPlayers ??= new Map<string, SharedPlayer>();
  let entry = players.get(key);
  if (!entry) {
    const leases = new Set<RegisteredLease>();
    const state: PlaybackState = { playing: false, loading: false, error: "", track: null };
    entry = { leases, state, playback: new MusicPlayback((next) => {
      const current = players.get(key);
      if (!current) return;
      current.state = next;
      for (const subscriber of current.leases) subscriber.notify(next);
    }, () => [...leases].some((subscriber) => subscriber.eligible()), published, true) };
    players.set(key, entry);
  }

  const playback = entry.playback;
  let released = false;
  const frame = window.frameElement as HTMLIFrameElement | null;
  const ownerDocument = document;
  const detached = () => !!frame && (!frame.isConnected || frame.contentDocument !== ownerDocument);
  const loaded = () => { if (detached()) release(); };
  const release = () => {
    if (released) return;
    released = true;
    frame?.removeEventListener("load", loaded);
    entry.leases.delete(subscriber);
    host().queueMicrotask(() => {
      if (!entry.leases.size && players.get(key) === entry) {
        playback.destroy();
        players.delete(key);
      }
    });
  };
  const subscriber = { ...lease, detached, release };
  entry.leases.add(subscriber);
  lease.notify(entry.state);
  if (frame) {
    frame.addEventListener("load", loaded);
  }
  return { playback, release };
}

/** Called synchronously before client navigation consumes the trusted interaction. */
export function primeInvitationMusic(key: string, settings: WeddingMusicSettings, destination: string) {
  if (!settings.enabled || !settings.trackId || settings.start === "manual" || musicSessions().get(key)?.disabled) return;
  const view = host();
  const origin = view.location.pathname;
  const shared = acquireMusicPlayback(key, {
    notify: () => {},
    eligible: () => view.location.pathname === origin || view.location.pathname === destination,
  });
  shared.playback.configure(settings.volume, settings.loop);
  void shared.playback.play(settings.trackId);
  const routed = () => {
    if (view.location.pathname === destination) return;
    view.removeEventListener("hy-invitation-route-change", routed);
    shared.release();
  };
  view.addEventListener("hy-invitation-route-change", routed);
}
