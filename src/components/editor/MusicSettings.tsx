"use client";


import { T, useAppLocale } from "@/components/i18n/LocaleProvider";
import { useEffect, useId, useRef, useState } from "react";
import { Check, Info, Music2, Pause, Play, Search, Trash2, Upload, RefreshCw } from "lucide-react";
import { bundledMusicTracks, musicCategories, musicLibrary, type MusicTrack } from "../../config/music-library.ts";
import {
  loadPublicMusicLibrary, localMusicRepository, musicError, subscribeMusicLibrary, type WeddingMusicSettings,
} from "../../lib/wedding-audio.ts";
import { MusicPlayback, type PlaybackState } from "../wedding/music/playback.ts";
import "../wedding/music/music.css";

export interface MusicSettingsProps {
  value: WeddingMusicSettings;
  onChange: (value: WeddingMusicSettings) => void;
}

export function MusicSettings({ value, onChange }: MusicSettingsProps) {
  const { t } = useAppLocale();
  const [uploads, setUploads] = useState<MusicTrack[]>([]);
  const [availableTracks, setAvailableTracks] = useState<MusicTrack[]>([]);
  const [search, setSearch] = useState("");
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [preview, setPreview] = useState<PlaybackState>({ playing: false, loading: false, error: "", track: null });
  const [previewId, setPreviewId] = useState<string | null>(null);
  const player = useRef<MusicPlayback | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const replacement = useRef<string | undefined>(undefined);
  const mounted = useRef(false);
  const pendingPreview = useRef<string | null>(null);
  const radioGroup = useId();

  useEffect(() => {
    mounted.current = true;
    const playback = new MusicPlayback((next) => {
      if (mounted.current) setPreview(next);
    });
    player.current = playback;
    const stop = () => { playback.stop(); pendingPreview.current = null; };
    const hidden = () => { if (document.visibilityState === "hidden") stop(); };
    const changed = () => { stop(); setLoading(true); setRevision((previous) => previous + 1); };
    const unsubscribe = subscribeMusicLibrary(changed);
    window.addEventListener("pagehide", stop);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      mounted.current = false;
      unsubscribe();
      window.removeEventListener("pagehide", stop);
      document.removeEventListener("visibilitychange", hidden);
      playback.destroy();
      player.current = null;
    };
  }, []);

  useEffect(() => {
    let active = true;
    Promise.allSettled([localMusicRepository.list(), loadPublicMusicLibrary()]).then(([tracks, available]) => {
      if (!active) return;
      if (tracks.status === "fulfilled") setUploads(tracks.value);
      if (available.status === "fulfilled") setAvailableTracks(available.value);
      else setAvailableTracks([]);
      const failures = [tracks, available].filter((result) => result.status === "rejected");
      setError(failures.map((result) => musicError(result.reason)).join(" "));
      setLoading(false);
    });
    return () => { active = false; };
  }, [revision]);

  useEffect(() => { player.current?.configure(value.volume, value.loop); }, [value.volume, value.loop]);

  const update = (patch: Partial<WeddingMusicSettings>) => onChange({ ...value, ...patch });
  const chooseFile = (id?: string) => {
    replacement.current = id;
    input.current?.click();
  };
  const upload = async (file: File) => {
    setBusy(true); setError(""); setNotice("");
    player.current?.stop();
    try {
      const track = await localMusicRepository.upload(file, rights, replacement.current);
      if (!mounted.current) return;
      setUploads((previous) => [...previous.filter((item) => item.id !== replacement.current), track]);
      update({ trackId: track.id, enabled: true });
      setRights(false);
      setNotice("Đã lưu nhạc trên thiết bị này. Nhạc sẽ được tải lên khi bạn xuất bản thiệp.");
    } catch (failure) {
      if (mounted.current) setError(musicError(failure));
    } finally {
      if (mounted.current) setBusy(false);
      replacement.current = undefined;
      if (input.current) input.current.value = "";
    }
  };
  const remove = async (track: MusicTrack) => {
    setBusy(true); setError(""); setNotice("");
    player.current?.stop();
    try {
      await localMusicRepository.remove(track.id);
      if (!mounted.current) return;
      if (value.trackId === track.id) update({ trackId: null });
      setNotice(`Đã xóa “${track.title}” khỏi thiết bị.`);
    } catch (failure) {
      if (mounted.current) setError(musicError(failure));
    } finally { if (mounted.current) setBusy(false); }
  };
  const audition = (track: MusicTrack) => {
    if (pendingPreview.current === track.id && (preview.playing || preview.loading)) {
      player.current?.pause();
      pendingPreview.current = null;
      setPreviewId(null);
    } else {
      pendingPreview.current = track.id;
      setPreviewId(track.id);
      void player.current?.play(track.id);
    }
  };
  const tracks = [...musicLibrary.map((track) => availableTracks.find((active) => active.id === track.id) ?? track),
    ...availableTracks.filter((track) => !musicLibrary.some((original) => original.id === track.id)), ...uploads];
  const normalizedSearch = search.trim().toLocaleLowerCase("vi");
  const filtered = tracks.filter((track) =>
    `${track.title} ${track.artist}`.toLocaleLowerCase("vi").includes(normalizedSearch));
  const selected = tracks.find((track) => track.id === value.trackId);
  const duration = (track: MusicTrack) => `${Math.floor(track.duration / 60)}:${String(Math.floor(track.duration % 60)).padStart(2, "0")}`;
  const isPlaying = (track: MusicTrack) => (preview.playing || preview.loading) && previewId === track.id;
  const unavailable = (track: MusicTrack) => !track.id.startsWith("local:") &&
    !bundledMusicTracks.some((bundled) => bundled.id === track.id) &&
    !availableTracks.some((active) => active.id === track.id) && (process.env.NODE_ENV === "production" || track.publication !== "demo-only");

  return <section className="hy-music-settings" aria-label={t("Cài đặt nhạc nền")} aria-busy={busy || loading}>
    <fieldset disabled={busy}>
      <legend className="hy-music-sr-only"><T text={"Tùy chỉnh nhạc nền"} /></legend>
      <label className="hy-music-check"><input type="checkbox" checked={value.enabled} onChange={(event) => update({ enabled: event.target.checked })} /><span><T text={"Bật nhạc nền cho thiệp"} /></span></label>
      {selected && <div className="hy-music-current">
        <span className="hy-music-current-label"><T text={"Đang chọn"} /> <Check size={14} aria-hidden="true" /></span>
        <div className="hy-music-current-track"><Music2 size={18} aria-hidden="true" /><span><strong>{selected.title}</strong><small>{duration(selected)}</small></span>
          <button type="button" className="hy-music-icon-button" disabled={unavailable(selected)} onClick={() => audition(selected)} aria-label={`${t(isPlaying(selected) ? "Dừng nghe thử" : "Nghe thử")}: ${selected.title}`} title={t(unavailable(selected) ? "Bản nhạc chưa có quyền phân phối" : isPlaying(selected) ? "Dừng nghe thử" : "Nghe thử")}>{isPlaying(selected) ? <Pause size={17} /> : <Play size={17} />}</button>
        </div>
      </div>}
      {selected && unavailable(selected) && <p className="hy-music-error" role="status"><T text={"Bản nhạc này chưa có quyền phân phối và sẽ không phát trên thiệp công khai. Hãy chọn nhạc được phép, tải nhạc có quyền sử dụng hoặc tắt nhạc."} /></p>}
      <h3><T text={"Thư viện âm nhạc"} /></h3>
      <label className="hy-music-search"><span className="hy-music-sr-only"><T text={"Tìm bản nhạc"} /></span><Search size={16} aria-hidden="true" /><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("Tên bài hoặc nghệ sĩ")} /></label>
      {loading ? <p role="status"><T text={"Đang mở thư viện nhạc…"} /></p> : filtered.length ? <ul className="hy-music-tracks" aria-label={t("Thư viện nhạc")}>
        {filtered.map((track) => <li key={track.id} className={value.trackId === track.id ? "is-selected" : ""}>
          <div className="hy-music-track-row">
          <label className="hy-music-track-choice">
            <input type="radio" name={radioGroup} aria-label={track.title} checked={value.trackId === track.id} onChange={() => { player.current?.stop(); update({ trackId: track.id }); }} />
            <Music2 size={17} aria-hidden="true" />
            <span><strong>{track.title}</strong><small>{t(musicCategories.find((item) => item.id === track.category)?.label ?? track.category)} · {duration(track)}</small>{track.publication === "demo-only" && <small><T text={"Chỉ dùng thử"} /></small>}</span>
          </label>
          {value.trackId === track.id && <Check size={16} className="hy-music-selected-check" aria-label={t("Đã chọn")} />}
          <div className="hy-music-track-actions">
            <button type="button" className="hy-music-icon-button" disabled={unavailable(track)} onClick={() => audition(track)} aria-label={`${t(isPlaying(track) ? "Dừng nghe thử" : "Nghe thử")}: ${track.title}`} title={t(unavailable(track) ? "Bản nhạc chưa có quyền phân phối" : isPlaying(track) ? "Dừng nghe thử" : "Nghe thử")}>{isPlaying(track) ? <Pause size={17} /> : <Play size={17} />}</button>
            {track.id.startsWith("local:") && <>
              <button type="button" className="hy-music-icon-button" disabled={!rights} onClick={() => chooseFile(track.id)} aria-label={`${t("Thay tệp")}: ${track.title}`} title={t("Thay tệp")}><RefreshCw size={15} /></button>
              <button type="button" className="hy-music-icon-button" onClick={() => void remove(track)} aria-label={`${t("Xóa")}: ${track.title}`} title={t("Xóa")}><Trash2 size={15} /></button>
            </>}
          </div>
          </div>
          <details className="hy-music-license"><summary><Info size={13} aria-hidden="true" /> <T text={"Quyền sử dụng"} /></summary><p>{track.license}. {track.attribution}</p></details>
        </li>)}
      </ul> : <p className="hy-music-empty">{t(tracks.length ? "Không tìm thấy bản nhạc phù hợp. Hãy đổi từ khóa." : "Thư viện chưa có bản nhạc được cấp phép phân phối. Bạn có thể thêm tệp có quyền sử dụng ở bên dưới.")}</p>}
      {value.trackId && !loading && !selected && <p className="hy-music-error" role="status"><T text={"Bản nhạc đã chọn không có trên thiết bị này. Hãy tải lại tệp hoặc chọn bản khác."} /></p>}
      {value.trackId && <button type="button" onClick={() => { player.current?.stop(); update({ trackId: null }); }}><T text={"Bỏ chọn nhạc"} /></button>}
      <div className="hy-music-upload">
        <h4><T text={"Nhạc của bạn"} /></h4>
        <p><T text={"MP3, WAV, OGG hoặc M4A, tối đa 15 MB."} /></p>
        <label className="hy-music-check"><input type="checkbox" checked={rights} onChange={(event) => setRights(event.target.checked)} /><span><T text={"Tôi sở hữu hoặc đã được cấp quyền sử dụng bản nhạc này trong thiệp cưới."} /></span></label>
        <input ref={input} className="hy-music-file" type="file" accept=".mp3,.wav,.ogg,.m4a,audio/mpeg,audio/wav,audio/ogg,audio/mp4" aria-label={t("Chọn tệp nhạc có quyền sử dụng")} onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void upload(file);
        }} disabled={!rights || busy} />
        <button type="button" className="hy-music-upload-button" disabled={!rights || busy} onClick={() => chooseFile()}><Upload size={15} aria-hidden="true" />{t(busy ? "Đang kiểm tra và lưu…" : "Thêm tệp nhạc")}</button>
        <p><T text={"Nhạc nháp lưu trên trình duyệt này và có thể mất khi xóa dữ liệu. Khi xuất bản, tệp có quyền sử dụng sẽ được tải lên để khách nghe."} /></p>
      </div>
      <label><T text={"Âm lượng ·"} /> {Math.round(value.volume * 100)}%<input type="range" min="0" max="1" step="0.05" value={value.volume} onChange={(event) => update({ volume: Number(event.target.value) })} /></label>
      <label className="hy-music-check"><input type="checkbox" checked={value.loop} onChange={(event) => update({ loop: event.target.checked })} /><span><T text={"Lặp lại bản nhạc"} /></span></label>
      <label><T text={"Bắt đầu phát"} /><select value={value.start} onChange={(event) => update({ start: event.target.value as WeddingMusicSettings["start"] })}>
        <option value="manual"><T text={"Chỉ khi khách bấm bật nhạc"} /></option>
        <option value="automatic"><T text={"Thử tự phát khi mở thiệp"} /></option>
        <option value="opening-consent"><T text={"Tương thích bản cũ · Thử phát khi mở thiệp"} /></option>
      </select></label>
      <p><T text={"Khách có thể bật nhạc bằng đĩa nhạc nếu trình duyệt chặn tự phát."} /></p>
    </fieldset>
    {(error || preview.error) && <p className="hy-music-error" role="alert"><T text={error || preview.error} /><button type="button" onClick={() => { setError(""); setRevision((previous) => previous + 1); }}><T text={"Thử đọc lại thư viện"} /></button></p>}
    {notice && <p role="status"><T text={notice} /></p>}
    {preview.playing && <p role="status"><T text={"Đang nghe thử:"} /> {preview.track?.title}<button type="button" onClick={() => player.current?.stop()}><T text={"Dừng nghe thử"} /></button></p>}
  </section>;
}

export default MusicSettings;
