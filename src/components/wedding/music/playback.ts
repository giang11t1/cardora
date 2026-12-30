import { resolveMusicTrack, resolveImmediateMusicTrack, musicError } from "../../../lib/wedding-audio.ts";
import type { MusicTrack } from "../../../config/music-library.ts";
import { isValidWeddingSlug } from "../../../lib/wedding-slug.ts";

type Stop = () => void;
export interface MusicSession { disabled: boolean; trackId: string | null; intended: boolean; time: number }
type AudioWindow = Window & { Audio?: typeof Audio; __hyWeddingAudioOwners?: Set<Stop>; __hyMusicActiveOwner?: Stop; __hyMusicRecoverOwners?: Map<Stop, Stop>; __hyMusicSuspenders?: Set<Stop>; __hyMusicRouteListeners?: Set<Stop>; __hyMusicRouteReady?: boolean; __hyMusicSessions?: Map<string, MusicSession> };

function audioHost(): AudioWindow {
  try { if (window.top?.location.origin === window.location.origin) return window.top as AudioWindow; }
  catch { /* Cross-origin invitations cannot inherit a parent application's route. */ }
  return window as AudioWindow;
}

export function publishMusicRoute() {
  if (window !== window.top) return;
  const host = audioHost();
  host.__hyMusicRouteReady = true;
  host.__hyMusicRouteListeners?.forEach((update) => update());
}

/** Pauses every invitation player (including editor preview frames) while keeping its resume intent. */
export function suspendAllMusic() {
  audioHost().__hyMusicSuspenders?.forEach((suspend) => suspend());
}

export function musicSessions() {
  return audioHost().__hyMusicSessions ??= new Map<string, MusicSession>();
}

/** Retained frames have their own visible document even when their owning page is hidden. */
export function musicRouteEligible(ownerPath: string, ownerDraft: string | null = null): boolean {
  const host = audioHost();
  const path = host.location.pathname;
  if (window !== host) {
    const own = new URL(window.location.href);
    if (own.searchParams.get("quickPreview") === "true") {
      const frame = window.frameElement;
      const modal = frame?.closest<HTMLDialogElement>("dialog.live-preview-modal[open]");
      const slug = own.pathname.match(/^\/demo\/([^/]+)\/?$/)?.[1];
      const session = own.searchParams.get("previewSession");
      const collection = /^\/(?:templates\/?)?$/.test(path) || (slug === "the-reunion" && /^\/templates\/reunion\/?$/.test(path));
      if (!frame?.isConnected || !modal || !slug || !session || !collection ||
          path !== ownerPath || modal.dataset.previewRoute !== path || modal.dataset.previewSlug !== slug) return false;
      const frameUrl = new URL((frame as HTMLIFrameElement).src, host.location.href);
      if (frameUrl.origin !== host.location.origin || frameUrl.pathname !== own.pathname ||
          frameUrl.searchParams.get("quickPreview") !== "true" || frameUrl.searchParams.get("previewSession") !== session) return false;
      for (let node: Element | null = frame; node; node = node.parentElement) {
        const css = host.getComputedStyle(node);
        if (css.display === "none" || css.visibility === "hidden" || node.hasAttribute("hidden")) return false;
      }
      return true;
    }
  }
  const published = /^\/w\/([^/]+)\/?$/.exec(path);
  if (published) return window === host && path === ownerPath && isValidWeddingSlug(published[1]);
  if (!/^\/(?:editor|demo)\/[^/]+\/?$/.test(path) && !/^\/editor\/cloud\/[^/]+\/?$/.test(path) && !/^\/templates\/[^/]+\/?$/.test(path)) return false;
  if (path !== ownerPath) return false;
  if (window === host) return new URLSearchParams(host.location.search).get("draft") === ownerDraft;
  const own = new URL(window.location.href);
  const slug = own.pathname.match(/^\/demo\/([^/]+)$/)?.[1];
  if (!slug) return false;
  if (path.startsWith("/editor/")) {
    if (own.searchParams.get("editorPreview") !== "true" ||
      (!/^\/editor\/cloud\/[^/]+\/?$/.test(path) && path !== `/editor/${own.searchParams.get("draft") ?? slug}`)) return false;
  } else if (path !== `/templates/${slug}`) return false;
  const frame = window.frameElement;
  if (!frame?.isConnected) return false;
  const modal = host.document.querySelector(".live-preview-modal[open]");
  if (modal && !modal.contains(frame)) return false;
  for (let node: Element | null = frame; node; node = node.parentElement) {
    const css = host.getComputedStyle(node);
    if (css.display === "none" || css.visibility === "hidden" || node.hasAttribute("hidden")) return false;
  }
  return true;
}

/** Same-origin frames share the top window's synchronous claim; never a play command. */
export function coordinateAudio(stop: Stop, recover: Stop = () => {}): { claim: Stop; release: Stop; yield: Stop } {
  let host = window as AudioWindow;
  let isolated = false;
  try {
    if (window.top && window.top.location.origin === window.location.origin) host = window.top as AudioWindow;
    else isolated = true;
  } catch { isolated = true; }
  const owners = host.__hyWeddingAudioOwners ??= new Set<Stop>();
  owners.add(stop);
  const recoveries = host.__hyMusicRecoverOwners ??= new Map<Stop, Stop>();
  recoveries.set(stop, recover);
  let channel: BroadcastChannel | null = null;
  try {
    if (isolated && typeof BroadcastChannel !== "undefined") channel = new BroadcastChannel("hy-wedding-audio-claims");
  } catch { /* Synchronous coordination in this window still works. */ }
  let lastClaim = 0;
  if (channel) channel.onmessage = (event: MessageEvent) => {
    if (event.data?.type === "claim" && typeof event.data.at === "number" && event.data.at >= lastClaim) {
      lastClaim = event.data.at;
      stop();
    }
  };
  const yieldOwnership = () => {
    if (host.__hyMusicActiveOwner !== stop) return;
    host.__hyMusicActiveOwner = undefined;
    for (const [other, resume] of [...recoveries].reverse()) {
      if (other !== stop) resume();
      if (host.__hyMusicActiveOwner) break;
    }
  };
  return {
    claim: () => {
      lastClaim = performance.timeOrigin + performance.now();
      host.__hyMusicActiveOwner = stop;
      for (const other of owners) if (other !== stop) other();
      channel?.postMessage({ type: "claim", at: lastClaim });
    },
    yield: yieldOwnership,
    release: () => { owners.delete(stop); recoveries.delete(stop); channel?.close(); yieldOwnership(); },
  };
}

export interface PlaybackState {
  playing: boolean;
  loading: boolean;
  error: string;
  track: MusicTrack | null;
  status?: "idle" | "loading" | "playing" | "paused" | "suspended" | "blocked" | "buffering" | "error";
}

/** A player and the settings preview use exactly the same ownership and cleanup rules. */
export class MusicPlayback {
  private audio: HTMLAudioElement;
  private objectUrl: string | null = null;
  private trackId: string | null = null;
  private sequence = 0;
  private attempt = 0;
  private inFlight = false;
  private intended = false;
  private suspended = false;
  private pending = false;
  private savedTime = 0;
  private volume = 0.5;
  private muted = false;
  private disposed = false;
  private routeAllowed = true;
  private routeCleanup: Stop;
  private lifecycleCleanup: Stop;
  private interactionCleanup: Stop = () => {};
  private preparation: { id: string; promise: Promise<boolean> } | null = null;
  private ownershipLost = false;
  private canPlay: () => boolean;
  private coordination: ReturnType<typeof coordinateAudio>;
  private state: PlaybackState = { playing: false, loading: false, error: "", track: null };
  private notify: (state: PlaybackState) => void;
  private published: boolean;
  private documents: Set<Document>;

  constructor(notify: (state: PlaybackState) => void, eligible?: () => boolean, published = false, retained = false) {
    this.notify = notify;
    this.published = published;
    const host = audioHost();
    this.documents = new Set(retained ? [host.document] : [document, host.document]);
    const ownerPath = host.location.pathname;
    const ownerDraft = new URLSearchParams(host.location.search).get("draft");
    this.canPlay = eligible ?? (() => !host.__hyMusicRouteReady || musicRouteEligible(ownerPath, ownerDraft));
    this.audio = new (host.Audio ?? Audio)();
    this.audio.preload = "auto";
    this.coordination = coordinateAudio(() => { this.ownershipLost = true; this.suspend(); }, () => {
      if (!this.ownershipLost) return;
      this.ownershipLost = false;
      void this.resume();
    });
    const ownerFrame = window.frameElement;
    const ownerDocument = document;
    const updateRoute = () => {
      if (!retained && ownerFrame && (!ownerFrame.isConnected || ("contentDocument" in ownerFrame && ownerFrame.contentDocument !== ownerDocument))) { this.destroy(); return; }
      const allowed = this.canPlay();
      const changed = allowed !== this.routeAllowed;
      this.routeAllowed = allowed;
      if (!allowed) {
        if (!this.suspended || !this.audio.paused) this.suspend();
        this.coordination.yield();
      } else if (changed) void this.resume();
    };
    const listeners = host.__hyMusicRouteListeners ??= new Set<Stop>();
    listeners.add(updateRoute);
    const observer = window.frameElement ? new MutationObserver(updateRoute) : null;
    for (let node = window.frameElement; node; node = node.parentElement) {
      observer?.observe(node, { attributes: true, attributeFilter: ["style", "class", "hidden", "open"] });
    }
    observer?.observe(host.document.body, { childList: true, subtree: true });
    const suspenders = host.__hyMusicSuspenders ??= new Set<Stop>();
    const suspendForNavigation = () => this.suspend();
    suspenders.add(suspendForNavigation);
    this.routeCleanup = () => { listeners.delete(updateRoute); suspenders.delete(suspendForNavigation); observer?.disconnect(); };
    this.routeAllowed = this.canPlay();
    listeners.forEach((update) => { if (update !== updateRoute) update(); });
    this.audio.onended = () => {
      this.intended = false; this.pending = false; this.clearInteraction();
      this.emit({ playing: false, status: "paused" });
      this.coordination.yield();
    };
    this.audio.onpause = () => {
      if (this.audio.paused) {
        if (this.intended) this.pending = true;
        this.emit({ playing: false, loading: false });
        if (this.intended) this.watchInteraction();
      }
    };
    this.audio.onplaying = () => {
      if (!this.canPlay() || this.suspended || this.hidden || !this.intended) { this.audio.pause(); return; }
      if (!this.audio.paused) { this.pending = false; this.clearInteraction(); this.emit({ playing: true, loading: false, error: "", status: "playing" }); }
    };
    this.audio.onloadedmetadata = () => this.restorePosition();
    this.audio.onerror = () => {
      if (!this.trackId) return;
      this.attempt++;
      this.inFlight = false;
      this.pending = this.intended;
      this.emit({ playing: false, loading: false, status: "error", error: "Không phát được bản nhạc. Hãy kiểm tra tệp hoặc kết nối rồi thử lại." });
      this.watchInteraction();
    };
    this.audio.onwaiting = this.audio.onstalled = () => {
      if (this.intended && !this.suspended) this.emit({ loading: true, status: "buffering" });
    };
    const suspend = () => this.suspend();
    const foreground = () => { if (!this.hidden) void this.resume(); };
    const visibility = () => { if (this.hidden) suspend(); else foreground(); };
    const blur = () => { if (this.hidden) suspend(); };
    const windows = new Set(retained ? [host] : [window, host]);
    const documents = this.documents;
    for (const view of windows) {
      view.addEventListener("pagehide", suspend);
      view.addEventListener("pageshow", foreground);
      view.addEventListener("focus", foreground);
      view.addEventListener("blur", blur);
    }
    for (const doc of documents) {
      doc.addEventListener("visibilitychange", visibility);
      doc.addEventListener("freeze", suspend);
      doc.addEventListener("resume", foreground);
    }
    this.lifecycleCleanup = () => {
      for (const view of windows) {
        view.removeEventListener("pagehide", suspend);
        view.removeEventListener("pageshow", foreground);
        view.removeEventListener("focus", foreground);
        view.removeEventListener("blur", blur);
      }
      for (const doc of documents) {
        doc.removeEventListener("visibilitychange", visibility);
        doc.removeEventListener("freeze", suspend);
        doc.removeEventListener("resume", foreground);
      }
    };
  }

  private emit(next: Partial<PlaybackState>) {
    if (this.disposed) return;
    this.state = { ...this.state, ...next };
    this.notify({ ...this.state });
  }

  private get hidden() { return [...this.documents].some((doc) => doc.hidden); }

  private clearInteraction() { this.interactionCleanup(); this.interactionCleanup = () => {}; }

  private watchInteraction() {
    this.clearInteraction();
    if (!this.intended || this.disposed) return;
    const interact = (event: Event) => {
      if (!event.isTrusted || !this.recoveryPending ||
        (event.target instanceof Element && event.target.closest(".wedding-music-toggle, .hy-music-settings button"))) return;
      void this.resume();
    };
    const documents = this.documents;
    const events = ["click", "touchend", "keydown"] as const;
    for (const doc of documents) for (const event of events) doc.addEventListener(event, interact, true);
    this.interactionCleanup = () => {
      for (const doc of documents) for (const event of events) doc.removeEventListener(event, interact, true);
    };
  }

  private restorePosition() {
    if (!this.pending || (!this.audio.paused && (!this.inFlight || this.state.playing)) || this.savedTime <= 0 || this.audio.currentTime > 0 || this.audio.readyState < 1) return;
    if (Number.isFinite(this.audio.duration) && this.savedTime >= this.audio.duration) return;
    try { this.audio.currentTime = this.savedTime; }
    catch { this.emit({ error: "Không thể khôi phục vị trí nhạc. Hãy chạm nút đĩa nhạc để thử lại." }); }
  }

  configure(volume: number, loop: boolean, muted = false) {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.5));
    this.muted = muted;
    this.audio.loop = loop;
    this.audio.muted = muted;
    this.audio.volume = this.volume;
  }

  prepare(id: string): Promise<boolean> {
    if (this.disposed) return Promise.resolve(false);
    if (this.trackId === id) return Promise.resolve(true);
    if (this.preparation?.id === id) return this.preparation.promise;
    this.stop();
    const sequence = this.sequence;
    this.emit({ loading: true, error: "", track: null, status: "loading" });
    const apply = (source: { track: MusicTrack; blob?: Blob }) => {
      if (this.disposed || sequence !== this.sequence) return false;
      this.trackId = id;
      this.objectUrl = source.blob ? URL.createObjectURL(source.blob) : null;
      const url = this.objectUrl ?? source.track.audioUrl;
      if (!url) throw new Error("Bản nhạc chưa có tệp âm thanh.");
      this.audio.src = url;
      this.audio.load();
      this.emit({ loading: false, track: source.track, status: "idle" });
      return true;
    };
    const fail = (error: unknown) => {
      if (sequence === this.sequence) {
        this.stop();
        this.emit({ error: musicError(error), status: "error" });
      }
      return false;
    };
    try {
      const immediate = resolveImmediateMusicTrack(id, this.published);
      if (immediate) return Promise.resolve(apply(immediate));
    } catch (error) { return Promise.resolve(fail(error)); }
    const promise = resolveMusicTrack(id, this.published).then(apply).catch(fail).finally(() => {
      if (this.preparation?.promise === promise) this.preparation = null;
    });
    this.preparation = { id, promise };
    return promise;
  }

  play(id: string): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.trackId === id) {
      this.ownershipLost = false;
      this.intended = true;
      this.pending = true;
      this.watchInteraction();
      return this.resume();
    }
    const prepared = this.prepare(id);
    this.ownershipLost = false;
    const sequence = this.sequence;
    this.intended = true;
    this.pending = true;
    this.watchInteraction();
    if (this.trackId === id) return this.resume();
    return prepared.then((ready) => {
      if (ready && sequence === this.sequence && this.intended && this.trackId === id) return this.resume();
    });
  }

  get recoveryPending() { return this.intended && this.pending && !this.ownershipLost && !this.muted && this.volume > 0; }

  get session() { return { trackId: this.trackId, intended: this.intended, time: this.audio.currentTime || this.savedTime }; }

  restoreTime(time: number) {
    this.savedTime = Number.isFinite(time) ? Math.max(0, time) : 0;
  }

  suspend() {
    if (this.disposed) return;
    this.suspended = true;
    if (Number.isFinite(this.audio.currentTime) && this.audio.currentTime > 0) this.savedTime = this.audio.currentTime;
    if (this.intended) this.pending = true;
    this.attempt++;
    this.inFlight = false;
    this.audio.pause();
    this.emit({ playing: false, loading: false, status: "suspended" });
    this.watchInteraction();
  }

  async resume() {
    if (this.disposed || this.ownershipLost || !this.canPlay() || !this.intended || !this.trackId || this.muted || this.volume === 0 || this.hidden) return;
    this.suspended = false;
    if (!this.audio.paused) { this.pending = false; return; }
    if (this.inFlight) return;
    this.coordination.claim();
    const attempt = ++this.attempt;
    this.inFlight = true;
    this.restorePosition();
    // Request audible playback first: a zero-volume play would bypass autoplay policy.
    this.audio.volume = this.muted ? 0 : this.volume;
    this.emit({ loading: true, error: "", status: "loading" });
    try {
      await this.audio.play();
      if (this.disposed || attempt !== this.attempt) {
        if (!this.intended || this.suspended || this.disposed || this.hidden) this.audio.pause();
        return;
      }
      this.inFlight = false;
      if (!this.canPlay() || this.suspended || this.hidden || !this.intended) { this.audio.pause(); return; }
      this.pending = false;
      this.clearInteraction();
      this.emit({ playing: !this.audio.paused, loading: false, status: this.audio.paused ? "paused" : "playing" });
    } catch (error) {
      if (this.disposed || attempt !== this.attempt) return;
      this.inFlight = false;
      this.pending = true;
      this.watchInteraction();
      if (error instanceof Error && error.name === "AbortError") {
        this.emit({ playing: !this.audio.paused, loading: false, status: "suspended" });
        return;
      }
      const blocked = error instanceof Error && error.name === "NotAllowedError";
      this.emit({ status: blocked ? "blocked" : "error", error: blocked
        ? "Trình duyệt chặn tự phát. Chạm nút đĩa nhạc để nghe."
        : "Chưa thể phát nhạc. Hãy chạm nút đĩa nhạc để thử lại hoặc kiểm tra tệp trong trình chỉnh sửa." });
      this.emit({ playing: false, loading: false });
    }
  }

  pause() {
    this.intended = false;
    this.pending = false;
    this.attempt++;
    this.inFlight = false;
    this.sequence++;
    this.clearInteraction();
    this.audio.pause();
    this.emit({ playing: false, loading: false, status: "paused" });
    this.coordination.yield();
  }

  stop() {
    const hadSource = this.trackId !== null || this.objectUrl !== null;
    this.intended = false;
    this.pending = false;
    this.suspended = false;
    this.savedTime = 0;
    this.attempt++;
    this.inFlight = false;
    this.sequence++;
    this.clearInteraction();
    this.preparation = null;
    this.trackId = null;
    this.audio.pause();
    this.audio.removeAttribute("src");
    if (hadSource) this.audio.load();
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = null;
    this.emit({ playing: false, loading: false, error: "", track: null, status: "idle" });
    this.coordination.yield();
  }

  destroy() {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.audio.onended = null;
    this.audio.onpause = null;
    this.audio.onplaying = null;
    this.audio.onloadedmetadata = null;
    this.audio.onerror = null;
    this.audio.onwaiting = null;
    this.audio.onstalled = null;
    this.routeCleanup();
    this.lifecycleCleanup();
    this.coordination.release();
  }
}
