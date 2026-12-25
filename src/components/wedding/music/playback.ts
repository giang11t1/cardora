import { resolveMusicTrack, musicError } from "../../../lib/wedding-audio.ts";
import type { MusicTrack } from "../../../config/music-library.ts";
import { isValidWeddingSlug } from "../../../lib/wedding-slug.ts";

type Stop = () => void;
export interface MusicSession { disabled: boolean; trackId: string | null; intended: boolean; time: number }
type AudioWindow = Window & { __hyWeddingAudioOwners?: Set<Stop>; __hyMusicSuspenders?: Set<Stop>; __hyMusicRouteListeners?: Set<Stop>; __hyMusicRouteReady?: boolean; __hyMusicSessions?: Map<string, MusicSession> };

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
      if (!frame?.isConnected || !modal || !slug || !session || !/^\/(?:templates\/?)?$/.test(path) ||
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
  if (!/^\/(?:editor|demo)\/[^/]+\/?$/.test(path) && !/^\/templates\/[^/]+\/?$/.test(path)) return false;
  if (path !== ownerPath) return false;
  if (window === host) return new URLSearchParams(host.location.search).get("draft") === ownerDraft;
  const own = new URL(window.location.href);
  const slug = own.pathname.match(/^\/demo\/([^/]+)$/)?.[1];
  if (!slug) return false;
  if (path.startsWith("/editor/")) {
    if (path !== `/editor/${own.searchParams.get("draft") ?? slug}` || own.searchParams.get("editorPreview") !== "true") return false;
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
export function coordinateAudio(stop: Stop): { claim: Stop; release: Stop } {
  let host = window as AudioWindow;
  let isolated = false;
  try {
    if (window.top && window.top.location.origin === window.location.origin) host = window.top as AudioWindow;
    else isolated = true;
  } catch { isolated = true; }
  const owners = host.__hyWeddingAudioOwners ??= new Set<Stop>();
  owners.add(stop);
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
  return {
    claim: () => {
      lastClaim = performance.timeOrigin + performance.now();
      for (const other of owners) if (other !== stop) other();
      channel?.postMessage({ type: "claim", at: lastClaim });
    },
    release: () => { owners.delete(stop); channel?.close(); },
  };
}

export interface PlaybackState {
  playing: boolean;
  loading: boolean;
  error: string;
  track: MusicTrack | null;
}

/** A player and the settings preview use exactly the same ownership and cleanup rules. */
export class MusicPlayback {
  private audio: HTMLAudioElement;
  private objectUrl: string | null = null;
  private trackId: string | null = null;
  private sequence = 0;
  private frame = 0;
  private playTimer: ReturnType<typeof setTimeout> | undefined;
  private attempt = 0;
  private inFlight = false;
  private intended = false;
  private suspended = false;
  private pending = false;
  private autoplayBlocked = false;
  private savedTime = 0;
  private volume = 0.5;
  private muted = false;
  private disposed = false;
  private routeAllowed = true;
  private routeCleanup: Stop;
  private canPlay: () => boolean;
  private coordination: ReturnType<typeof coordinateAudio>;
  private state: PlaybackState = { playing: false, loading: false, error: "", track: null };
  private notify: (state: PlaybackState) => void;

  constructor(notify: (state: PlaybackState) => void, eligible?: () => boolean, private published = false, private demo = false) {
    this.notify = notify;
    const host = audioHost();
    const ownerPath = host.location.pathname;
    const ownerDraft = new URLSearchParams(host.location.search).get("draft");
    this.canPlay = eligible ?? (() => !host.__hyMusicRouteReady || musicRouteEligible(ownerPath, ownerDraft));
    this.audio = new Audio();
    this.audio.preload = "metadata";
    this.coordination = coordinateAudio(() => { if (this.canPlay()) this.stop(); else this.suspend(); });
    const ownerFrame = window.frameElement;
    const ownerDocument = document;
    const updateRoute = () => {
      if (ownerFrame && (!ownerFrame.isConnected || ("contentDocument" in ownerFrame && ownerFrame.contentDocument !== ownerDocument))) { this.destroy(); return; }
      const allowed = this.canPlay();
      const changed = allowed !== this.routeAllowed;
      this.routeAllowed = allowed;
      if (!allowed && (!this.suspended || !this.audio.paused)) this.suspend();
      else if (changed) void this.resume();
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
    this.audio.onended = () => { this.intended = false; this.pending = false; this.cancelRamp(); this.emit({ playing: false }); };
    this.audio.onpause = () => {
      if (this.audio.paused) {
        if (this.intended) this.pending = true;
        this.emit({ playing: false, loading: false });
      }
    };
    this.audio.onplaying = () => {
      if (!this.canPlay() || this.suspended || document.hidden || !this.intended) { this.audio.pause(); return; }
      if (!this.audio.paused) { this.pending = false; this.emit({ playing: true, loading: false, error: "" }); }
    };
    this.audio.onloadedmetadata = () => this.restorePosition();
    this.audio.onerror = () => {
      if (!this.trackId) return;
      this.attempt++;
      this.inFlight = false;
      clearTimeout(this.playTimer);
      this.cancelRamp();
      this.pending = this.intended;
      this.emit({ playing: false, loading: false, error: "Không phát được bản nhạc. Hãy kiểm tra tệp hoặc kết nối rồi thử lại." });
    };
  }

  private emit(next: Partial<PlaybackState>) {
    if (this.disposed) return;
    this.state = { ...this.state, ...next };
    this.notify({ ...this.state });
  }

  private cancelRamp() { cancelAnimationFrame(this.frame); this.frame = 0; }

  private restorePosition() {
    if (!this.pending || (!this.audio.paused && (!this.inFlight || this.state.playing)) || this.savedTime <= 0 || this.audio.currentTime > 0 || this.audio.readyState < 1) return;
    if (Number.isFinite(this.audio.duration) && this.savedTime >= this.audio.duration) return;
    try { this.audio.currentTime = this.savedTime; }
    catch { this.emit({ error: "Không thể khôi phục vị trí nhạc. Hãy chạm nút đĩa nhạc để thử lại." }); }
  }

  private ramp(target: number, done?: () => void) {
    this.cancelRamp();
    const from = this.audio.volume;
    const started = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - started) / 220);
      this.audio.volume = Math.max(0, Math.min(1, from + (target - from) * progress));
      if (progress < 1) this.frame = requestAnimationFrame(step);
      else { this.frame = 0; done?.(); }
    };
    this.frame = requestAnimationFrame(step);
  }

  configure(volume: number, loop: boolean, muted = false) {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.5));
    this.muted = muted;
    this.audio.loop = loop;
    this.audio.muted = muted;
    if (this.state.playing) this.ramp(muted ? 0 : this.volume);
  }

  async prepare(id: string): Promise<boolean> {
    if (this.disposed) return false;
    this.stop();
    const sequence = this.sequence;
    this.emit({ loading: true, error: "", track: null });
    try {
      const source = await resolveMusicTrack(id, this.published);
      if (this.disposed || sequence !== this.sequence) return false;
      this.trackId = id;
      this.objectUrl = source.blob ? URL.createObjectURL(source.blob) : null;
      const url = this.objectUrl ?? source.track.audioUrl;
      if (!url) throw new Error("Bản nhạc chưa có tệp âm thanh.");
      this.audio.src = url;
      this.audio.load();
      this.emit({ loading: false, track: source.track });
      return true;
    } catch (error) {
      if (sequence === this.sequence) {
        this.stop();
        this.emit({ error: musicError(error) });
      }
      return false;
    }
  }

  async play(id: string) {
    if (this.disposed) return;
    if (this.trackId !== id && !(await this.prepare(id))) return;
    if (this.disposed || this.trackId !== id) return;
    this.intended = true;
    this.pending = true;
    await this.resume(true);
  }

  get recoveryPending() { return this.intended && this.pending && !this.muted && this.volume > 0; }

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
    clearTimeout(this.playTimer);
    this.cancelRamp();
    this.audio.pause();
    this.emit({ playing: false, loading: false });
  }

  async resume(explicit = false) {
    if (this.disposed || !this.canPlay() || !this.intended || !this.trackId || (!explicit && (this.muted || this.volume === 0 || this.demo && this.autoplayBlocked)) || document.visibilityState === "hidden") return;
    this.suspended = false;
    if (!this.audio.paused) { this.pending = false; return; }
    if (this.inFlight) return;
    this.coordination.claim();
    const attempt = ++this.attempt;
    this.inFlight = true;
    this.restorePosition();
    this.cancelRamp();
    clearTimeout(this.playTimer);
    // Request audible playback first: a zero-volume play would bypass autoplay policy.
    this.audio.volume = this.muted ? 0 : this.volume;
    this.emit({ loading: true, error: "" });
    try {
      await Promise.race([
        this.audio.play(),
        new Promise<never>((_, reject) => {
          this.playTimer = setTimeout(() => reject(new Error("Playback timeout")), 15_000);
        }),
      ]);
      if (this.demo && (this.disposed || attempt !== this.attempt)) return;
      if (!this.canPlay() || this.disposed || this.suspended || !this.intended) { this.audio.pause(); return; }
      if (this.disposed || attempt !== this.attempt) return;
      clearTimeout(this.playTimer);
      this.inFlight = false;
      if (!this.canPlay() || this.suspended || document.hidden || !this.intended) { this.audio.pause(); return; }
      this.pending = false;
      this.autoplayBlocked = false;
      this.audio.volume = 0;
      this.emit({ playing: true, loading: false });
      this.ramp(this.muted ? 0 : this.volume);
    } catch (error) {
      if (this.disposed || attempt !== this.attempt) return;
      clearTimeout(this.playTimer);
      this.inFlight = false;
      this.pending = true;
      if (this.demo) {
        this.autoplayBlocked = error instanceof DOMException && error.name === "NotAllowedError";
        if (error instanceof DOMException && error.name === "AbortError") {
          this.emit({ playing: !this.audio.paused, loading: false });
          return;
        }
      }
      this.emit({ error: error instanceof DOMException && error.name === "NotAllowedError"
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
    clearTimeout(this.playTimer);
    this.sequence++;
    if (!this.state.playing) { this.cancelRamp(); this.audio.pause(); this.emit({ playing: false, loading: false }); return; }
    this.emit({ loading: false });
    this.ramp(0, () => this.audio.pause());
  }

  stop() {
    this.intended = false;
    this.pending = false;
    this.autoplayBlocked = false;
    this.suspended = false;
    this.savedTime = 0;
    this.attempt++;
    this.inFlight = false;
    this.sequence++;
    clearTimeout(this.playTimer);
    this.cancelRamp();
    this.trackId = null;
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.audio.load();
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = null;
    this.emit({ playing: false, loading: false, error: "" });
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
    this.routeCleanup();
    this.coordination.release();
  }
}
