"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight, Disc3, MoreHorizontal, Music2, Pause, Play, Plus, Search, Upload, Volume2, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { musicCategories } from "@/config/music-library";
import { inspectAudioFile, validateAudioFile } from "@/lib/wedding-audio";

type Track = {
  id: string; title: string; artist: string; category: string; duration: number;
  object_path: string | null; builtin_path: string | null; active: boolean;
  rights_confirmed_at: string | null; rights_notes: string; updated_at: string;
};

const pageSize = 10;
const time = (value: number) => Number.isFinite(value) && value >= 0 ? `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, "0")}` : "—";
const genre = (value: string) => musicCategories.find((item) => item.id === value)?.label ?? value;
const hasFile = (track: Track) => !!(track.object_path || track.builtin_path);
const fileName = (track: Track) => track.object_path ?? track.builtin_path ?? "Chưa có tệp âm thanh";
const previewUrl = (track: Track) => `/api/admin/music/preview?id=${encodeURIComponent(track.id)}`;

function submitTrack(track: Track, file: File | null, confirmed: boolean, progress: (value: number) => void, request: React.RefObject<XMLHttpRequest | null>) {
  const form = new FormData();
  form.set("data", JSON.stringify({ id: track.id, title: track.title, artist: track.artist, category: track.category,
    duration: track.duration, active: track.active, confirmRights: confirmed, rightsNotes: track.rights_notes }));
  if (file) form.set("file", file);
  return new Promise<Track>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    request.current = xhr;
    xhr.open("POST", "/api/admin/music");
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) progress(Math.round(event.loaded / event.total * 100)); };
    xhr.onerror = () => reject(new Error("Không kết nối được với dịch vụ nhạc. Hãy thử lại."));
    xhr.onabort = () => reject(new Error("Đã hủy tải lên."));
    xhr.onload = () => {
      try {
        const result = JSON.parse(xhr.responseText);
        if (xhr.status < 200 || xhr.status >= 300) reject(new Error(typeof result.error === "string" ? result.error : "Không lưu được bản nhạc."));
        else resolve(result as Track);
      } catch { reject(new Error("Không xác nhận được kết quả lưu. Hãy tải lại trang.")); }
    };
    xhr.send(form);
  });
}

export function AdminMusic() {
  const pathname = usePathname();
  const [tracks, setTracks] = useState<Track[]>([]);
  const [selected, setSelected] = useState<Track | null>(null);
  const [initial, setInitial] = useState<Track | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [progress, setProgress] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState("title");
  const [page, setPage] = useState(1);
  const [playingTrack, setPlayingTrack] = useState<Track | null>(null);
  const [previewingFile, setPreviewingFile] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [dragging, setDragging] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const request = useRef<XMLHttpRequest | null>(null);
  const busyRef = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  const fileUrl = useRef<string | null>(null);
  const playingSource = useRef("");
  const dirty = !!selected && !!initial && (JSON.stringify(selected) !== JSON.stringify(initial) || !!file || confirmed);

  useEffect(() => {
    const abort = new AbortController();
    fetch("/api/admin/music", { cache: "no-store", signal: abort.signal }).then(async (response) => {
      if (!response.ok) throw new Error("Không tải được thư viện nhạc. Hãy kiểm tra cấu hình và thử lại.");
      const data: Track[] = await response.json();
      if (!abort.signal.aborted) { setTracks(data); setError(""); }
    }).catch((failure) => { if (!abort.signal.aborted) setError(failure instanceof Error ? failure.message : "Không tải được thư viện nhạc."); })
      .finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [revision]);

  useEffect(() => {
    const element = dialog.current;
    if (selected && element && !element.open) element.showModal();
  }, [selected]);
  useEffect(() => {
    const element = audio.current;
    return () => { request.current?.abort(); if (element) { element.pause(); element.removeAttribute("src"); element.load(); } if (fileUrl.current) URL.revokeObjectURL(fileUrl.current); };
  }, []);
  useEffect(() => {
    if (pathname !== "/admin/nhac" && audio.current) {
      audio.current.pause(); audio.current.removeAttribute("src"); audio.current.load(); playingSource.current = "";
    }
  }, [pathname]);
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("vi");
    return tracks.filter((track) => `${track.title} ${track.artist}`.toLocaleLowerCase("vi").includes(needle)
      && (status === "all" || track.active === (status === "active")) && (category === "all" || track.category === category))
      .sort((a, b) => sort === "recent" ? Date.parse(b.updated_at) - Date.parse(a.updated_at)
        : sort === "artist" ? a.artist.localeCompare(b.artist, "vi") : a.title.localeCompare(b.title, "vi"));
  }, [tracks, query, status, category, sort]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pages);
  const activeCount = tracks.filter((track) => track.active).length;

  const select = (track: Track, replace = false) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSelected({ ...track }); setInitial({ ...track }); setFile(null); setConfirmed(false); setDialogError(""); setNotice("");
    if (replace) window.setTimeout(() => input.current?.focus(), 0);
  };
  const create = () => select({ id: `library:${crypto.randomUUID()}`, title: "", artist: "", category: "Romantic Piano", duration: 0,
    object_path: null, builtin_path: null, active: false, rights_confirmed_at: null, rights_notes: "", updated_at: "" });
  const close = (force = false) => {
    if (busyRef.current || (!force && dirty && !window.confirm("Bạn có thay đổi chưa lưu. Bỏ thay đổi và đóng?"))) return;
    if (fileUrl.current) {
      if (playingSource.current === fileUrl.current) { audio.current?.pause(); setPlayingTrack(null); playingSource.current = ""; }
      URL.revokeObjectURL(fileUrl.current); fileUrl.current = null;
    }
    dialog.current?.close(); setSelected(null); setInitial(null); setFile(null); setDialogError("");
    window.setTimeout(() => opener.current?.focus(), 0);
  };
  const chooseFile = (next: File | undefined) => {
    if (!next) return;
    try {
      validateAudioFile(next, true);
      if (fileUrl.current) { if (playingSource.current === fileUrl.current) { audio.current?.pause(); setPlayingTrack(null); playingSource.current = ""; } URL.revokeObjectURL(fileUrl.current); }
      fileUrl.current = URL.createObjectURL(next);
      setFile(next); setConfirmed(false); setDialogError("");
    }
    catch (failure) { setDialogError(failure instanceof Error ? failure.message : "Tệp không hợp lệ."); }
    if (input.current) input.current.value = "";
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || busyRef.current) return;
    busyRef.current = true; setBusy(true); setDialogError(""); setProgress(file ? 0 : null);
    try {
      const actualDuration = file ? await inspectAudioFile(file, true) : selected.duration;
      const result = await submitTrack({ ...selected, duration: actualDuration }, file, confirmed, setProgress, request);
      setTracks((previous) => [...previous.filter((track) => track.id !== result.id), result]);
      if (playingTrack?.id === result.id && file) { audio.current?.pause(); setPlayingTrack(null); }
      setNotice("Đã lưu bản nhạc."); busyRef.current = false; setBusy(false); close(true);
    } catch (failure) { setDialogError(failure instanceof Error ? failure.message : "Không lưu được bản nhạc."); }
    finally { request.current = null; busyRef.current = false; setBusy(false); setProgress(null); }
  };
  const toggleStatus = async (track: Track) => {
    if (busyRef.current) return;
    if (!track.active && (!track.rights_confirmed_at || !hasFile(track))) { select({ ...track, active: true }); setDialogError("Cần tệp nhạc và xác nhận quyền phân phối trước khi kích hoạt."); return; }
    busyRef.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const result = await submitTrack({ ...track, active: !track.active }, null, false, () => {}, request);
      setTracks((previous) => previous.map((item) => item.id === result.id ? result : item));
      setNotice(result.active ? "Đã kích hoạt bản nhạc." : "Đã ngừng hoạt động bản nhạc.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Không cập nhật được bản nhạc."); }
    finally { request.current = null; busyRef.current = false; setBusy(false); }
  };
  const play = async (track: Track, source = previewUrl(track)) => {
    const element = audio.current;
    if (!element || (!hasFile(track) && source === previewUrl(track))) return;
    try {
      if (playingSource.current === source) {
        if (element.paused) await element.play(); else element.pause();
      } else {
        element.pause(); element.src = source; element.volume = volume; playingSource.current = source;
        setPlayingTrack(track); setPreviewingFile(source.startsWith("blob:")); setPosition(0); setDuration(track.duration);
        await element.play();
      }
    } catch { setError("Không phát được bản nhạc. Hãy kiểm tra tệp và thử lại."); }
  };

  return <div className="admin-music">
    <header className="music-page-header"><div><h1>Quản lý nhạc</h1><p>Quản lý thư viện nhạc nền cho thiệp cưới Cardora.</p></div><button type="button" className="music-primary" onClick={create}><Plus size={17} /> Thêm bản nhạc</button></header>
    {error && <div role="alert" className="music-feedback music-feedback-error">{error} <button type="button" onClick={() => { setLoading(true); setRevision((value) => value + 1); }}>Thử lại</button></div>}
    {notice && <p role="status" className="music-feedback music-feedback-success"><CheckCircle2 size={17} /> {notice}</p>}
    <section className="music-stats" aria-label="Thống kê thư viện">
      {[["Tổng bản nhạc", tracks.length], ["Đang hoạt động", activeCount], ["Chưa hoạt động", tracks.length - activeCount]].map(([label, count]) => <div key={label}><span>{label}</span><strong>{loading ? "—" : count}</strong></div>)}
    </section>
    <section className="music-library" aria-labelledby="music-library-heading">
      <div className="music-library-heading"><div><h2 id="music-library-heading">Thư viện nhạc</h2><p>Danh sách bản nhạc và trạng thái phát công khai.</p></div><span>{filtered.length} bản nhạc</span></div>
      <div className="music-filters">
        <label className="music-search"><Search size={17} /><span className="music-sr">Tìm bản nhạc hoặc nghệ sĩ</span><input type="search" placeholder="Tìm bản nhạc hoặc nghệ sĩ" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} /></label>
        <label><span className="music-sr">Lọc trạng thái</span><select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}><option value="all">Tất cả trạng thái</option><option value="active">Đang hoạt động</option><option value="inactive">Chưa hoạt động</option></select></label>
        <label><span className="music-sr">Lọc thể loại</span><select value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }}><option value="all">Tất cả thể loại</option>{musicCategories.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
        <label><span className="music-sr">Sắp xếp</span><select value={sort} onChange={(event) => { setSort(event.target.value); setPage(1); }}><option value="title">Tên A–Z</option><option value="artist">Nghệ sĩ A–Z</option><option value="recent">Cập nhật mới nhất</option></select></label>
      </div>
      <div className="music-table-scroll"><table className="music-table"><thead><tr><th>Bản nhạc</th><th>Nghệ sĩ</th><th>Thể loại</th><th>Thời lượng</th><th>Trạng thái</th><th>Cập nhật</th><th><span className="music-sr">Thao tác</span></th></tr></thead><tbody>
        {loading ? Array.from({ length: 4 }, (_, index) => <tr key={index}><td colSpan={7}><div className="music-skeleton" /></td></tr>) : filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize).map((track) => <tr key={track.id}>
          <td><div className="music-track-name"><span className="music-disc"><Music2 size={18} /></span><strong>{track.title}</strong></div></td><td>{track.artist}</td><td>{genre(track.category)}</td><td>{track.duration > 0 ? time(track.duration) : "—"}</td><td><span className={`music-status ${track.active ? "is-active" : ""}`}>{track.active ? "Đang hoạt động" : "Chưa hoạt động"}</span></td><td>{track.updated_at && Number.isFinite(Date.parse(track.updated_at)) ? new Date(track.updated_at).toLocaleDateString("vi-VN") : "—"}</td>
          <td><div className="music-row-actions"><button type="button" className="music-icon-button" disabled={!hasFile(track)} aria-label={`${playingTrack?.id === track.id && playing ? "Tạm dừng" : "Nghe thử"} ${track.title}`} onClick={() => void play(track)}>{playingTrack?.id === track.id && playing ? <Pause size={17} /> : <Play size={17} />}</button><details className="music-menu"><summary aria-label={`Thao tác ${track.title}`}><MoreHorizontal size={19} /></summary><div><button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); select(track); }}>Chỉnh sửa</button><button type="button" disabled={busy} onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); void toggleStatus(track); }}>{track.active ? "Ngừng hoạt động" : "Kích hoạt"}</button><button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); select(track, true); }}>Thay tệp âm thanh</button></div></details></div></td>
        </tr>)}</tbody></table></div>
      {!loading && !filtered.length && <div className="music-empty"><Disc3 size={28} /><strong>{tracks.length ? "Không tìm thấy bản nhạc" : "Chưa có bản nhạc nào"}</strong><p>{tracks.length ? "Thử đổi từ khóa hoặc bộ lọc." : "Thêm bản nhạc đầu tiên vào thư viện."}</p></div>}
      <div className="music-pagination"><span>{filtered.length ? `${(currentPage - 1) * pageSize + 1}–${Math.min(currentPage * pageSize, filtered.length)} / ${filtered.length}` : "0 bản nhạc"}</span><div><button type="button" aria-label="Trang trước" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={17} /></button><span>Trang {currentPage} / {pages}</span><button type="button" aria-label="Trang sau" disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}><ChevronRight size={17} /></button></div></div>
    </section>
    <audio ref={audio} preload="metadata" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onTimeUpdate={(event) => setPosition(event.currentTarget.currentTime)} onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)} onError={() => setError("Không tải được tệp nhạc để nghe thử.")} />
    {playingTrack && <section className="music-player" aria-label="Trình nghe thử"><span className="music-disc"><Disc3 size={19} /></span><div className="music-player-track"><strong>{playingTrack.title}</strong><span>{playingTrack.artist}</span></div><button type="button" className="music-icon-button" aria-label={playing ? "Tạm dừng nhạc" : "Phát nhạc"} onClick={() => void play(playingTrack, playingSource.current)}>{playing ? <Pause size={18} /> : <Play size={18} />}</button><span>{time(position)}</span><input type="range" aria-label="Vị trí phát" min="0" max={Number.isFinite(duration) && duration > 0 ? duration : 0} step="0.1" value={Math.min(position, Number.isFinite(duration) ? duration : 0)} onChange={(event) => { if (audio.current) audio.current.currentTime = Number(event.target.value); }} /><span>{time(duration)}</span><Volume2 size={17} /><input className="music-volume" type="range" aria-label="Âm lượng" min="0" max="1" step="0.05" value={volume} onChange={(event) => { const next = Number(event.target.value); setVolume(next); if (audio.current) audio.current.volume = next; }} /><button type="button" className="music-icon-button" aria-label="Đóng trình nghe thử" onClick={() => { audio.current?.pause(); setPlayingTrack(null); playingSource.current = ""; }}><X size={18} /></button></section>}
    <dialog ref={dialog} className="music-dialog" aria-labelledby="music-dialog-title" onCancel={(event) => { event.preventDefault(); close(); }} onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      {selected && <form onSubmit={(event) => void save(event)}><header><div><h2 id="music-dialog-title">{initial?.updated_at ? "Chỉnh sửa bản nhạc" : "Thêm bản nhạc"}</h2><p>Thông tin này hiển thị trong thư viện nhạc.</p></div><button type="button" className="music-icon-button" aria-label="Đóng" onClick={() => close()}><X size={20} /></button></header>
        <div className="music-dialog-body">{dialogError && <p role="alert" className="music-feedback music-feedback-error">{dialogError}</p>}
          <div className="music-form-grid"><label>Tên bản nhạc<input required maxLength={120} value={selected.title} onChange={(event) => setSelected({ ...selected, title: event.target.value })} /></label><label>Nghệ sĩ<input required maxLength={120} value={selected.artist} onChange={(event) => setSelected({ ...selected, artist: event.target.value })} /></label><label>Thể loại<select value={selected.category} onChange={(event) => setSelected({ ...selected, category: event.target.value })}>{musicCategories.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label></div>
          <div className="music-current-file"><span><strong>Tệp hiện tại</strong><small>{fileName(selected)}</small></span>{hasFile(selected) && <button type="button" onClick={() => void play(selected)}>{playingTrack?.id === selected.id && playing && !previewingFile ? "Tạm dừng" : "Nghe thử"}</button>}</div>
          <div className={`music-dropzone ${dragging ? "is-dragging" : ""}`} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); chooseFile(event.dataTransfer.files[0]); }}><Upload size={20} /><strong>{file ? file.name : "Kéo thả tệp âm thanh vào đây"}</strong><span>MP3, WAV, OGG hoặc M4A · Tối đa 15 MB</span><label className="music-file-label">{hasFile(selected) ? "Thay tệp nhạc" : "Chọn tệp nhạc"}<input ref={input} type="file" accept=".mp3,.wav,.ogg,.m4a,audio/*" onChange={(event) => chooseFile(event.target.files?.[0])} /></label>{file && <button type="button" className="music-file-preview" onClick={() => { if (fileUrl.current) void play(selected, fileUrl.current); }}>{previewingFile && playing ? "Tạm dừng tệp mới" : "Nghe tệp mới"}</button>}</div>
          {progress !== null && <label className="music-upload-progress">Đang tải tệp lên · {progress}%<progress max={100} value={progress} /></label>}
          <div className="music-rights"><label>Thông tin xác nhận quyền<textarea maxLength={2000} value={selected.rights_notes} onChange={(event) => setSelected({ ...selected, rights_notes: event.target.value })} /></label><label className="music-check"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />Tôi xác nhận Cardora có quyền phân phối bản ghi này.</label><small>{selected.rights_confirmed_at && !file ? `Đã xác nhận quyền: ${new Date(selected.rights_confirmed_at).toLocaleDateString("vi-VN")}` : "Cần xác nhận quyền trước khi phát công khai."}</small></div>
          <label className="music-public-toggle"><span><strong>Cho phép phát công khai</strong><small>Khách có thể nghe bản nhạc trên thiệp.</small></span><input type="checkbox" checked={selected.active} onChange={(event) => setSelected({ ...selected, active: event.target.checked })} /></label>
        </div><footer><button type="button" disabled={busy} onClick={() => close()}>Hủy</button><button className="music-primary" disabled={busy}>{busy ? "Đang lưu…" : "Lưu thay đổi"}</button></footer>
      </form>}
    </dialog>
  </div>;
}
