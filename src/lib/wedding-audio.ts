import { z } from "zod";
import { bundledMusicTracks, musicLibrary, type MusicTrack } from "../config/music-library.ts";
import { imageSourceSchema, isPublicInvitationAssetUrl } from "./wedding-modules.ts";

export type { MusicTrack } from "../config/music-library.ts";

export const musicSettingsSchema = z.object({
  enabled: z.boolean(),
  trackId: z.string().trim().min(1).max(200).nullable(),
  volume: z.number().finite().min(0).max(1),
  loop: z.boolean(),
  start: z.enum(["manual", "opening-consent", "automatic"]),
  showTitle: z.boolean(),
  appearance: z.enum(["vinyl", "compact"]).optional(),
});

export type WeddingMusicSettings = z.infer<typeof musicSettingsSchema>;

export const defaultMusicSettings: WeddingMusicSettings = {
  enabled: false, trackId: null, volume: 1, loop: true, start: "manual", showTitle: false,
};

export const MAX_AUDIO_BYTES = 15 * 1024 * 1024;
export const MUSIC_LIBRARY_EVENT = "hy-music-library-changed";
const publicTrackSchema = z.object({
  id: z.string().regex(/^(?:demo:[a-z0-9-]+|library:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/),
  title: z.string().min(1).max(120), artist: z.string().min(1).max(120),
  category: z.enum(["Vietnamese Wedding", "Romantic Piano", "Korean Romance", "Acoustic Love", "Cinematic", "Traditional Wedding", "Luxury Wedding", "Happy Wedding", "Romantic Jazz", "Soft Piano", "Romantic Instrumental", "Violin Instrumental"]),
  audioUrl: z.string(), duration: z.number().finite().nonnegative(), coverImage: z.null(),
  license: z.string(), attribution: z.string(), availablePlans: z.array(z.string()), publication: z.literal("allowed"),
}).refine((track) => track.audioUrl === `/api/music-library/audio?id=${encodeURIComponent(track.id)}`);

export async function loadPublicMusicLibrary(): Promise<MusicTrack[]> {
  const response = await fetch("/api/music-library", { cache: "no-store" });
  if (!response.ok) throw new Error("Không tải được thư viện nhạc. Hãy thử lại.");
  const parsed = z.array(publicTrackSchema).safeParse(await response.json());
  if (!parsed.success) throw new Error("Dữ liệu thư viện nhạc không hợp lệ.");
  return parsed.data;
}
let playbackLibrary: Promise<MusicTrack[]> | null = null;
let resolvedPlaybackLibrary: MusicTrack[] = [];
export function preloadMusicLibrary() {
  if (typeof window === "undefined") return loadPublicMusicLibrary();
  return playbackLibrary ??= loadPublicMusicLibrary().then((tracks) => {
    resolvedPlaybackLibrary = tracks;
    return tracks;
  }).catch((error: unknown) => {
    playbackLibrary = null;
    throw error;
  });
}
const DATABASE = "hy-wedding-audio";
const TIMEOUT = 15_000;
const formats: Record<string, { type: string; mimes: string[] }> = {
  mp3: { type: "audio/mpeg", mimes: ["audio/mpeg", "audio/mp3", "audio/x-mp3"] },
  wav: { type: "audio/wav", mimes: ["audio/wav", "audio/wave", "audio/x-wav", "audio/vnd.wave"] },
  ogg: { type: "audio/ogg", mimes: ["audio/ogg", "application/ogg"] },
  m4a: { type: "audio/mp4", mimes: ["audio/mp4", "audio/m4a", "audio/x-m4a"] },
};

export function musicError(error: unknown): string {
  return error instanceof Error ? error.message : "Không thể xử lý nhạc. Vui lòng thử lại.";
}

export function validateAudioFile(file: Pick<File, "size" | "name" | "type">, rightsConfirmed: boolean): string {
  if (rightsConfirmed !== true) throw new Error("Hãy xác nhận bạn có quyền sử dụng bản nhạc này.");
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > MAX_AUDIO_BYTES) throw new Error("Chọn tệp âm thanh từ 1 byte đến 15 MB.");
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const format = formats[extension];
  if (!format || (file.type && !format.mimes.includes(file.type.toLowerCase()))) {
    throw new Error("Chỉ nhận MP3, WAV, OGG hoặc M4A có loại tệp phù hợp.");
  }
  return format.type;
}

async function withTimeout<T>(work: Promise<T>, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(message)), TIMEOUT); }),
    ]);
  } finally { clearTimeout(timer); }
}

/** Decode the actual bytes, not just an extension or a claimed duration. */
export async function inspectAudioFile(file: File, rightsConfirmed: boolean): Promise<number> {
  const mime = validateAudioFile(file, rightsConfirmed);
  if (typeof Audio === "undefined" || typeof AudioContext === "undefined") {
    throw new Error("Trình duyệt này không hỗ trợ kiểm tra âm thanh. Hãy thử trình duyệt mới hơn.");
  }
  if (!new Audio().canPlayType(mime)) throw new Error("Trình duyệt không phát được định dạng này. Hãy chọn MP3 hoặc WAV.");
  const context = new AudioContext();
  try {
    const bytes = await withTimeout(file.arrayBuffer(), "Đọc tệp quá lâu. Hãy chọn tệp khác.");
    const decoded = await withTimeout(context.decodeAudioData(bytes), "Kiểm tra âm thanh quá lâu. Hãy chọn tệp khác.");
    if (!Number.isFinite(decoded.duration) || decoded.duration <= 0 || !decoded.length || !decoded.numberOfChannels) {
      throw new Error("Tệp không có nội dung âm thanh hợp lệ.");
    }
    return decoded.duration;
  } catch (error) {
    if (error instanceof Error && (error.message.includes("quá lâu") || error.message.includes("hợp lệ"))) throw error;
    throw new Error("Không đọc được âm thanh thực tế. Tệp có thể hỏng hoặc codec chưa được hỗ trợ.");
  } finally {
    await context.close().catch(() => undefined);
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("Trình duyệt không hỗ trợ lưu nhạc trên thiết bị (IndexedDB)."));
      return;
    }
    let settled = false;
    const request = indexedDB.open(DATABASE, 1);
    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(message));
    };
    const timer = setTimeout(() => fail("Mở kho nhạc quá lâu. Hãy đóng các tab cũ rồi thử lại."), TIMEOUT);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("tracks")) db.createObjectStore("tracks", { keyPath: "id" });
      if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
    };
    request.onerror = () => fail("Không mở được kho nhạc. Hãy kiểm tra quyền lưu trữ của trình duyệt.");
    request.onblocked = () => fail("Kho nhạc đang bị tab khác khóa. Hãy đóng tab đó rồi thử lại.");
    request.onsuccess = () => {
      if (settled) { request.result.close(); return; }
      settled = true;
      clearTimeout(timer);
      resolve(request.result);
    };
  });
}

async function databaseOperation<T>(
  mode: IDBTransactionMode,
  run: (transaction: IDBTransaction, result: (value: T) => void) => void,
): Promise<T> {
  const db = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    let transaction: IDBTransaction | undefined;
    let value: T;
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      db.onversionchange = null;
      db.onclose = null;
      db.close();
      if (error) reject(error); else resolve(value);
    };
    const abort = (message: string) => {
      try { transaction?.abort(); } catch { /* The transaction may already have completed. */ }
      finish(new Error(message));
    };
    const timer = setTimeout(() => abort("Lưu trữ phản hồi quá lâu. Hãy thử lại."), TIMEOUT);
    db.onversionchange = () => abort("Kho nhạc đã thay đổi ở tab khác. Hãy tải lại trang.");
    db.onclose = () => finish(new Error("Kết nối kho nhạc bị đóng. Hãy thử lại."));
    try {
      transaction = db.transaction(["tracks", "blobs"], mode);
      transaction.oncomplete = () => finish();
      transaction.onerror = () => finish(new Error(
        transaction?.error?.name === "QuotaExceededError"
          ? "Thiết bị hết dung lượng. Hãy xóa bớt bản nhạc rồi thử lại."
          : "Không thể đọc hoặc lưu nhạc. Hãy kiểm tra dung lượng và quyền lưu trữ.",
      ));
      transaction.onabort = () => finish(new Error("Lưu trữ nhạc bị gián đoạn. Hãy thử lại."));
      run(transaction, (next) => { value = next; });
    } catch { abort("Không thể truy cập kho nhạc. Hãy kiểm tra quyền lưu trữ."); }
  });
}

function announceLibraryChange(id: string) {
  playbackLibrary = null;
  resolvedPlaybackLibrary = [];
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(MUSIC_LIBRARY_EVENT, { detail: id }));
  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(MUSIC_LIBRARY_EVENT);
      channel.postMessage(id);
      channel.close();
    } catch { /* The same-window event still works when channels are blocked. */ }
  }
}

/** Replacements/deletions invalidate Blob URLs in same-origin preview frames too. */
export function subscribeMusicLibrary(listener: (id?: string) => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const changed = (event: Event | MessageEvent) => {
    playbackLibrary = null;
    resolvedPlaybackLibrary = [];
    const id: unknown = event instanceof CustomEvent ? event.detail : "data" in event ? event.data : undefined;
    listener(typeof id === "string" ? id : undefined);
  };
  window.addEventListener(MUSIC_LIBRARY_EVENT, changed);
  let channel: BroadcastChannel | undefined;
  try {
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(MUSIC_LIBRARY_EVENT);
      channel.onmessage = changed;
    }
  } catch { /* Storage remains usable without cross-frame notifications. */ }
  return () => {
    window.removeEventListener(MUSIC_LIBRARY_EVENT, changed);
    channel?.close();
  };
}

/** Metadata and Blobs are separate stores; listing never reads large audio Blobs. */
export const localMusicRepository = {
  list(): Promise<MusicTrack[]> {
    return databaseOperation("readonly", (tx, result) => {
      const request = tx.objectStore("tracks").getAll();
      request.onsuccess = () => result(request.result as MusicTrack[]);
    });
  },
  get(id: string): Promise<{ track: MusicTrack; blob: Blob } | null> {
    return databaseOperation("readonly", (tx, result) => {
      let track: MusicTrack | undefined;
      let blob: Blob | undefined;
      const metadata = tx.objectStore("tracks").get(id);
      const audio = tx.objectStore("blobs").get(id);
      const update = () => result(track && blob instanceof Blob ? { track, blob } : null);
      metadata.onsuccess = () => { track = metadata.result; update(); };
      audio.onsuccess = () => { blob = audio.result; update(); };
    });
  },
  async remove(id: string): Promise<void> {
    await databaseOperation<void>("readwrite", (tx, result) => {
      tx.objectStore("tracks").delete(id);
      tx.objectStore("blobs").delete(id);
      result(undefined);
    });
    announceLibraryChange(id);
  },
  async upload(file: File, rightsConfirmed: boolean, replaceId?: string): Promise<MusicTrack> {
    const duration = await inspectAudioFile(file, rightsConfirmed);
    if (replaceId && !replaceId.startsWith("local:")) throw new Error("Chỉ có thể thay thế nhạc tải lên của bạn.");
    const track: MusicTrack = {
      id: `local:${crypto.randomUUID()}`,
      title: file.name.replace(/\.[^.]+$/, "").slice(0, 120) || "Nhạc của bạn",
      artist: "Tệp âm thanh của bạn",
      category: "Vietnamese Wedding",
      audioUrl: null,
      duration,
      coverImage: null,
      license: "Người tải lên xác nhận có quyền sử dụng",
      attribution: "Chỉ lưu trên trình duyệt này; không cấp lại quyền sử dụng cho người khác.",
      availablePlans: [],
      publication: "user-authorized",
      rightsConfirmed: true,
    };
    await databaseOperation<void>("readwrite", (tx, result) => {
      tx.objectStore("tracks").put(track);
      tx.objectStore("blobs").put(file, track.id);
      result(undefined);
    });
    announceLibraryChange(track.id);
    return track;
  },
};

export function resolveImmediateMusicTrack(id: string, published = false): { track: MusicTrack; blob?: Blob } | null {
  const managed = resolvedPlaybackLibrary.find((track) => track.id === id);
  if (managed) return { track: managed };
  const bundled = bundledMusicTracks.find((track) => track.id === id);
  if (bundled) return { track: bundled };
  const publicAsset = isPublicInvitationAssetUrl(id) && /\.(?:mp3|wav|ogg|m4a)$/.test(id);
  const signedUrl = !published && /^https:\/\//.test(id) && imageSourceSchema.safeParse(id).success ? new URL(id) : null;
  const signedAsset = signedUrl && !signedUrl.username && !signedUrl.password && !signedUrl.hash &&
    /\.(?:mp3|wav|ogg|m4a)$/.test(signedUrl.pathname);
  if (publicAsset || signedAsset) return { track: { id, title: "Nhạc thiệp cưới", artist: "", category: "Romantic Piano", availablePlans: [], audioUrl: id, duration: 0, coverImage: null, license: "", attribution: "", publication: "user-authorized" } };
  return null;
}

export async function resolveMusicTrack(id: string, published = false): Promise<{ track: MusicTrack; blob?: Blob }> {
  const immediate = resolveImmediateMusicTrack(id, published);
  if (immediate) return immediate;
  if (/^(?:demo:[a-z0-9-]+|library:[0-9a-f-]{36})$/.test(id)) {
    const active = (await preloadMusicLibrary()).find((track) => track.id === id);
    if (active) return { track: active };
    const curated = musicLibrary.find((track) => track.id === id);
    if (!published && process.env.NODE_ENV === "development" && curated?.publication === "demo-only") return { track: curated };
    throw new Error("Bản nhạc này hiện không khả dụng. Hãy chọn bản nhạc khác.");
  }
  if (published) throw new Error("Bản nhạc không có tệp công khai được phép phát.");
  if (!id.startsWith("local:")) throw new Error("Bản nhạc không còn trong thư viện. Hãy chọn lại nhạc.");
  const local = await localMusicRepository.get(id);
  if (!local) throw new Error("Không tìm thấy tệp trên thiết bị này. Hãy tải lại bản nhạc trong phần chỉnh sửa.");
  return local;
}
