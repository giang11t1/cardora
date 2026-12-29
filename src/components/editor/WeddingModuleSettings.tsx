"use client";


import { T, useAppLocale } from "@/components/i18n/LocaleProvider";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, rectSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Columns3, Film, GalleryHorizontal, Grid2X2, GripVertical, Image as ImageIcon, Images, LayoutGrid, LockKeyhole, MapPin, Minus, Navigation, Play, Plus, RectangleHorizontal, Trash2 } from "lucide-react";
import { DEFAULT_TIMEZONE, calendarSettingsSchema, directionsUrl, eventSchema, galleryImageSchema, galleryLayouts, galleryLayoutLabels, isGoogleMapsUrl, reorderItems, weddingSections, type GalleryImage, type WeddingEvent } from "@/lib/wedding-modules";
import { localDateTime, zonedDateTimeToIso } from "@/lib/wedding-calendar";
import { IMAGE_ACCEPT } from "@/lib/wedding-images";
import { ImageUploadQueue, useImageUploads } from "./ImageUploadQueue";
import { templateAlbumLimit, type ResolvedWeddingDocument, type WeddingDocument } from "@/lib/wedding-document";
import type { TemplateSlug } from "@/lib/catalog";
import { ModulePhoto } from "../wedding/modules/ModulePhoto";
import { EffectEntitlementLabel } from "../PlanEntitlementLabel";
import { effectMinimumPlan } from "@/lib/entitlement-labels";
import { templateAnimationProfiles } from "@/config/template-animation-profiles";
import { publishingPackages } from "@/config/publishing-packages";
import type { SectionNavigator } from "../atelier/section-navigation";
import { localizeDefaultEvent, localizeDefaultPhoto } from "@/lib/i18n/default-wedding";
import { extractGoogleMapsUrl, mapMessages } from "@/lib/google-maps";

const errorMessage = (failure: unknown) => failure instanceof Error ? failure.message : "Không lưu được thay đổi.";
export function WeddingInformationSettings({ value, onChange, contentLocale = "vi" }: { value: ResolvedWeddingDocument; onChange: (value: WeddingDocument, preservePreviewScroll?: boolean) => boolean; contentLocale?: "vi" | "en" }) {
  const { t } = useAppLocale();
  const locale = contentLocale;
  const [error, setError] = useState("");
  const [mapNotice, setMapNotice] = useState<{ id: string; message: string } | null>(null);
  const [date, setDate] = useState(localDateTime(value.weddingDate, DEFAULT_TIMEZONE));
  const changeDate = () => {
    try {
      const changed = date !== localDateTime(value.weddingDate, DEFAULT_TIMEZONE);
      if (onChange({ ...value, weddingDate: changed ? zonedDateTimeToIso(date, DEFAULT_TIMEZONE) : value.weddingDate,
        calendarSettings: changed ? { ...value.calendarSettings, timezone: DEFAULT_TIMEZONE } : value.calendarSettings })) setError("");
    }
    catch (failure) { setError(errorMessage(failure)); }
  };
  const updateEvent = (event: WeddingEvent, preservePreviewScroll = false) => onChange({ ...value, weddingEvents: value.weddingEvents.map((item) => item.id === event.id ? event : item) }, preservePreviewScroll);
  return <div className="utilities-event-settings">
    <section className="utilities-group module-editor-fields">
    <h3><T text={"Ngày cưới"} /></h3>
    <label><T text={"Ngày giờ cưới chính"} /><input type="datetime-local" value={date} min="1900-01-01T00:00" max="2199-12-31T23:59" onChange={(event) => setDate(event.target.value)} /></label>
    <button className="button button-outline" onClick={changeDate}><T text={"Lưu ngày cưới"} /></button>
    {error && <p role="alert" className="form-error"><T text={error} /></p>}
    </section>
    <section className="utilities-group module-editor-fields"><h3><T text={"Sự kiện cưới"} /></h3><p className="form-hint"><T text={"Ngày và giờ nhập theo giờ Việt Nam (UTC+7). Lưu từng buổi lễ sau khi sửa. Tối đa 20 sự kiện."} /></p>
    {value.weddingEvents.map((event, index) => <div key={event.id} className="module-event-editor"><div className="utilities-event-header"><h4>{localizeDefaultEvent(event, locale).title}</h4><div className="module-editor-actions"><button type="button" aria-label={t("Lên")} title={t("Đưa sự kiện lên")} disabled={index === 0} onClick={() => onChange({ ...value, weddingEvents: reorderItems(value.weddingEvents, event.id, value.weddingEvents[index - 1].id) })}><ArrowUp size={16} aria-hidden="true" /></button><button type="button" aria-label={t("Xuống")} title={t("Đưa sự kiện xuống")} disabled={index === value.weddingEvents.length - 1} onClick={() => onChange({ ...value, weddingEvents: reorderItems(value.weddingEvents, event.id, value.weddingEvents[index + 1].id) })}><ArrowDown size={16} aria-hidden="true" /></button><button type="button" aria-label={t("Xóa sự kiện")} title={t("Xóa sự kiện")} disabled={value.weddingEvents.length === 1} onClick={() => onChange({ ...value, weddingEvents: value.weddingEvents.filter((item) => item.id !== event.id) })}><Trash2 size={16} aria-hidden="true" /></button></div></div><EventForm key={JSON.stringify(event)} locale={locale} event={event} save={updateEvent} mapNotice={mapNotice?.id === event.id ? mapNotice.message : ""} onMapNotice={(message) => setMapNotice(message ? { id: event.id, message } : null)} /></div>)}
    <button className="button button-outline" disabled={value.weddingEvents.length >= 20} onClick={() => onChange({ ...value, weddingEvents: [...value.weddingEvents, eventSchema.parse({ id: crypto.randomUUID(), title: "Buổi lễ mới", date: value.weddingDate, timezone: DEFAULT_TIMEZONE, family: "both", venue: "Địa điểm mới", address: "Cập nhật địa chỉ buổi lễ" })] })}><Plus size={16} aria-hidden="true" /> <T text={"Thêm sự kiện"} /></button>
    </section>
  </div>;
}

export function WeddingUtilitySettings({ value, onChange, onReplay }: { value: ResolvedWeddingDocument; onChange: (value: WeddingDocument) => boolean; onReplay: () => void }) {
  return <div className="utilities-event-settings">
    <section className="utilities-group module-editor-fields"><h3><T text={"Lịch & đếm ngược"} /></h3>
      <label className="checkbox-label"><input type="checkbox" checked={value.calendarSettings.lunar} onChange={(event) => onChange({ ...value, calendarSettings: { ...value.calendarSettings, lunar: event.target.checked } })} /><span><T text={"Hiện ngày âm lịch Việt Nam"} /></span></label>
      <label><T text={"Kiểu lịch"} /><select value={value.calendarSettings.style} onChange={(event) => onChange({ ...value, calendarSettings: calendarSettingsSchema.parse({ ...value.calendarSettings, style: event.target.value }) })}><option value="profile"><T text={"Theo thiết kế mẫu"} /></option><option value="classic"><T text={"Cổ điển"} /></option><option value="handwritten"><T text={"Viết tay"} /></option><option value="minimal"><T text={"Tối giản"} /></option></select></label>
      <button className="button button-outline" onClick={onReplay}><Play size={16} aria-hidden="true" /> <T text={"Chạy thử hiệu ứng lịch"} /></button>
    </section>
    <section className="utilities-group module-editor-fields"><h3><T text={"Bản đồ & địa điểm"} /></h3>
      <label className="checkbox-label"><input type="checkbox" checked={value.venueSettings.embed} onChange={(event) => onChange({ ...value, venueSettings: { ...value.venueSettings, embed: event.target.checked } })} /><span><T text={"Hiện bản đồ nhúng hoặc hướng dẫn chỉ đường"} /></span></label>
      <label className="checkbox-label"><input type="checkbox" checked={value.venueSettings.photos} onChange={(event) => onChange({ ...value, venueSettings: { ...value.venueSettings, photos: event.target.checked } })} /><span><T text={"Hiện ảnh địa điểm"} /></span></label>
    </section>
  </div>;
}

function EventForm({ event, save, mapNotice, onMapNotice, locale }: { event: WeddingEvent; save: (event: WeddingEvent, preservePreviewScroll?: boolean) => boolean; mapNotice: string; onMapNotice: (message: string) => void; locale: "vi" | "en" }) {
  const [draft, setDraft] = useState(event);
  const displayed = localizeDefaultEvent(draft, locale);
  const [date, setDate] = useState(localDateTime(event.date, DEFAULT_TIMEZONE));
  const eventDate = () => date === localDateTime(event.date, DEFAULT_TIMEZONE)
    ? { date: event.date, timezone: event.timezone }
    : { date: zonedDateTimeToIso(date, DEFAULT_TIMEZONE), timezone: DEFAULT_TIMEZONE };
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [mapPreview, setMapPreview] = useState(false);
  const [resolving, setResolving] = useState(false);
  const pendingMap = useRef<AbortController | null>(null);
  const mapsInput = useRef<HTMLInputElement>(null);
  const saveRef = useRef(save);
  useLayoutEffect(() => { saveRef.current = save; });
  useEffect(() => () => pendingMap.current?.abort(), []);
  const cancelMap = () => { pendingMap.current?.abort(); pendingMap.current = null; setResolving(false); onMapNotice(""); };
  const update = (patch: Partial<WeddingEvent>) => { cancelMap(); setDraft((current) => ({ ...current, ...patch })); setNotice(""); setMapPreview(false); };
  const resolveMap = async () => {
    cancelMap();
    setError("");
    let mapsUrl: string;
    try { mapsUrl = extractGoogleMapsUrl(mapsInput.current?.value ?? draft.mapsUrl); }
    catch { setError(mapMessages.invalid); return; }
    const controller = new AbortController();
    pendingMap.current = controller;
    setResolving(true);
    try {
      const response = await fetch("/api/maps/resolve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: mapsUrl }), signal: controller.signal });
      const result: unknown = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok || !result || typeof result !== "object" || !("embedUrl" in result) || typeof result.embedUrl !== "string" || !isGoogleMapsUrl(result.embedUrl, true)) {
        setError(mapMessages.failed); return;
      }
      if (draft.embedUrl && draft.mapEmbedSource !== "generated" && !window.confirm("Bản đồ hiện tại được nhập thủ công hoặc chưa rõ nguồn. Bạn có muốn thay thế bản đồ này?")) {
        setError("Địa điểm mới chưa được áp dụng. Bản đồ hiện tại được giữ nguyên.");
        return;
      }
      const parsed = eventSchema.parse({ ...draft, mapsUrl, embedUrl: result.embedUrl,
        resolvedMapsUrl: "resolvedMapsUrl" in result ? result.resolvedMapsUrl : mapsUrl,
        latitude: "latitude" in result ? result.latitude : null,
        longitude: "longitude" in result ? result.longitude : null,
        mapEmbedSource: "generated", ...eventDate() });
      if (saveRef.current(parsed, true)) {
        setError("");
        onMapNotice(mapMessages.success);
      } else setError("Không thể lưu bản đồ. Địa điểm mới chưa được áp dụng.");
    } catch {
      if (!controller.signal.aborted) setError(mapMessages.failed);
    } finally {
      if (!controller.signal.aborted) { pendingMap.current = null; setResolving(false); }
    }
  };
  return <form className="module-editor-fields" onSubmit={(submit) => { submit.preventDefault(); try {
    cancelMap();
    if (draft.embedUrl && draft.mapsUrl !== event.mapsUrl) {
      setError("Liên kết mới chưa được áp dụng. Hãy cập nhật bản đồ trước khi lưu.");
      return;
    }
    const parsed = eventSchema.parse({ ...draft, ...eventDate() });
    if (save(parsed)) { setError(""); setNotice("Đã lưu buổi lễ."); }
  } catch (failure) { setError(errorMessage(failure)); } }}>
    <label><T text={"Tên sự kiện"} /><input required maxLength={150} value={displayed.title} onChange={(e) => update({ title: e.target.value, customText: { ...draft.customText, title: true } })} /></label>
    <label><T text={"Loại sự kiện"} /><select value={draft.kind} onChange={(e) => update({ kind: eventSchema.shape.kind.parse(e.target.value) })}>{Object.entries({ engagement: "Lễ đính hôn", bride: "Lễ nhà gái", groom: "Lễ nhà trai", reception: "Tiệc cưới", custom: "Sự kiện riêng" }).map(([id, name]) => <option value={id} key={id}><T text={name} /></option>)}</select></label>
    <label><T text={"Gia đình"} /><select value={draft.family} onChange={(e) => update({ family: eventSchema.shape.family.parse(e.target.value) })}><option value="bride"><T text={"Nhà gái"} /></option><option value="groom"><T text={"Nhà trai"} /></option><option value="both"><T text={"Hai gia đình"} /></option></select></label>
    <label><T text={"Ngày giờ buổi lễ"} /><input type="datetime-local" required value={date} onChange={(e) => { cancelMap(); setDate(e.target.value); setNotice(""); }} /></label>
    <label><T text={"Tên địa điểm"} /><input required maxLength={150} value={displayed.venue} onChange={(e) => update({ venue: e.target.value, customText: { ...draft.customText, venue: true } })} /></label>
    <label><T text={"Địa chỉ đầy đủ"} /><textarea required maxLength={500} value={draft.address} onChange={(e) => update({ address: e.target.value })} /></label>
    <label><T text={"Liên kết Google Maps"} /><input ref={mapsInput} type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={draft.mapsUrl} onChange={(e) => update({ mapsUrl: e.target.value })} onPaste={(e) => {
      const text = e.clipboardData.getData("text");
      e.preventDefault();
      let mapsUrl = text;
      try { mapsUrl = extractGoogleMapsUrl(text); } catch { setError(mapMessages.invalid); }
      update({ mapsUrl });
    }} /></label>
    <button className="button button-outline" type="button" disabled={resolving} onClick={() => void resolveMap()}><T text={resolving ? mapMessages.loading : "Cập nhật bản đồ"} /></button>
    {resolving && <p role="status"><T text={mapMessages.loading} /></p>}
    {mapNotice && <p role="status"><T text={mapNotice} /></p>}
    <button className="button button-outline" type="button" aria-expanded={mapPreview} onClick={() => {
      const parsed = eventSchema.safeParse(draft); if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
      setError(""); setMapPreview(!mapPreview);
    }}><MapPin size={16} aria-hidden="true" /><T text="Xem bản đồ & chỉ đường" /></button>
    {mapPreview && <section className="editor-event-map-preview" aria-label={`Bản đồ ${draft.venue}`}>
      <strong>{displayed.venue}</strong><p>{draft.address}</p>
      {draft.embedUrl ? <iframe className="editor-map-preview" title={`Xem trước bản đồ ${draft.venue}`} src={draft.embedUrl} loading="lazy" referrerPolicy="no-referrer" /> : <p role="status"><T text={"Chưa có URL nhúng. Chỉ đường vẫn hoạt động."} /></p>}
      <a className="button button-outline" href={directionsUrl(draft)} target="_blank" rel="noopener noreferrer"><Navigation size={16} aria-hidden="true" /><T text={"Chỉ đường"} /></a>
    </section>}
    <button className="button" type="submit"><T text={"Lưu buổi lễ"} /></button>
    {error && <p role="alert" className="form-error"><T text={error} /></p>}{notice && <p role="status"><T text={notice} /></p>}
  </form>;
}

function SortablePhoto({ photo, index, length, update, move, remove, replace, select, locale }: { photo: GalleryImage; index: number; length: number; update: (patch: Partial<GalleryImage>) => void; move: (offset: number) => void; remove: () => void; replace: (file: File) => void; select: () => void; locale: "vi" | "en" }) {
  const { t } = useAppLocale();
  const displayed = localizeDefaultPhoto(photo, locale);
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: photo.id });
  return <details ref={setNodeRef} className="module-photo-editor" style={{ transform: CSS.Transform.toString(transform), transition }}>
    <summary onClick={select}><span className="gallery-settings-thumb"><ModulePhoto image={displayed} /></span><span className="gallery-settings-photo-text"><strong><T text={"Ảnh"} /> {index + 1}</strong><span>{photo.caption || displayed.alt}</span></span><ChevronDown size={16} aria-hidden="true" /></summary>
    <div className="gallery-settings-photo-fields"><div className="module-editor-actions"><button type="button" className="gallery-drag-handle" {...attributes} {...listeners} aria-label={`Kéo ảnh ${index + 1} để sắp xếp`} title={t("Kéo sắp xếp")}><GripVertical size={16} /></button><button type="button" aria-label={t("Lên")} title={t("Đưa ảnh lên")} disabled={index === 0} onClick={() => move(-1)}><ArrowUp size={16} /></button><button type="button" aria-label={t("Xuống")} title={t("Đưa ảnh xuống")} disabled={index === length - 1} onClick={() => move(1)}><ArrowDown size={16} /></button><button type="button" aria-label={t("Xóa ảnh")} title={t("Xóa ảnh")} onClick={remove}><Trash2 size={16} /></button></div>
    <label><T text={"Thay ảnh"} /><input type="file" accept={IMAGE_ACCEPT} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) replace(file); }} /></label>
    <label><T text={"Chú thích"} /><input maxLength={300} value={photo.caption} onChange={(e) => update({ caption: e.target.value })} /></label>
    <label><T text={"Văn bản thay thế"} /><input required maxLength={250} value={displayed.alt} onChange={(e) => update({ alt: e.target.value, customText: { ...photo.customText, alt: true } })} /></label>
    <label><T text={"Cách cắt ảnh"} /><select value={photo.crop} onChange={(e) => update({ crop: e.target.value === "cover" ? "cover" : "contain" })}><option value="cover"><T text={"Lấp đầy khung, cắt theo tiêu điểm"} /></option><option value="contain"><T text={"Giữ toàn bộ ảnh"} /></option></select></label>
    <label><T text={"Tiêu điểm ngang:"} /> {photo.focalX}%<input type="range" min={0} max={100} value={photo.focalX} onChange={(e) => update({ focalX: Number(e.target.value) })} /></label>
    <label><T text={"Tiêu điểm dọc:"} /> {photo.focalY}%<input type="range" min={0} max={100} value={photo.focalY} onChange={(e) => update({ focalY: Number(e.target.value) })} /></label>
    <label><T text={"Tỷ lệ ảnh:"} /> {photo.aspectRatio}<input type="range" min={0.4} max={2.5} step={0.05} value={photo.aspectRatio} onChange={(e) => update({ aspectRatio: Number(e.target.value) })} /></label>
    </div>
  </details>;
}

const galleryLayoutIcons = { grid: Grid2X2, masonry: LayoutGrid, carousel: GalleryHorizontal, polaroid: ImageIcon, filmstrip: Film, scrapbook: Images, editorial: Columns3, slideshow: RectangleHorizontal } satisfies Record<(typeof galleryLayouts)[number], typeof Grid2X2>;

export function GallerySettingsPanel({ value, onChange, slug, onSelectImage, contentLocale = "vi" }: { value: ResolvedWeddingDocument; onChange: (value: WeddingDocument) => boolean; slug: TemplateSlug; onSelectImage?: (id: string) => void; contentLocale?: "vi" | "en" }) {
  const { t } = useAppLocale();
  const [error, setError] = useState("");
  const uploads = useImageUploads();
  const advanced = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (window.matchMedia("(max-width: 767px)").matches && advanced.current) advanced.current.open = false; }, []);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const latest = useRef({ value, onChange });
  useLayoutEffect(() => { latest.current = { value, onChange }; }, [value, onChange]);
  const limit = value.galleryLimit;
  const defaultLimit = templateAlbumLimit(slug);
  const settings = value.gallerySettings;
  const images = value.galleryImages;
  const selectLimit = (next: typeof value.galleryLimit, source: "default" | "manual") => {
    if (images.length > next) { setError(`Album đang có ${images.length} ảnh, vượt giới hạn ${next} ảnh. Hãy xóa bớt ảnh trước khi đổi gói.`); return; }
    if (onChange({ ...value, galleryLimit: next, albumPlanSource: source })) setError("");
    else setError("Không lưu được giới hạn ảnh. Hãy thử lại.");
  };
  const upload = async (files: File[], replaceId?: string) => {
    if (uploads.busy || !files.length) return;
    setError("");
    if (!replaceId && images.length + files.length > limit) { setError(`Giới hạn hiện tại cho phép tối đa ${limit} ảnh. Không ảnh nào được thêm.`); return; }
    await uploads.upload(files, (file, src) => {
      const current = latest.current.value;
      if (!replaceId && current.galleryImages.length >= current.galleryLimit) throw new Error("Album đã đủ số ảnh theo giới hạn hiện tại.");
      if (replaceId && !current.galleryImages.some((photo) => photo.id === replaceId)) throw new Error("Ảnh cần thay đã bị xóa. Hãy thêm lại ảnh.");
      const photo = galleryImageSchema.parse({ id: replaceId ?? crypto.randomUUID(), src, alt: file.name.replace(/\.[^.]+$/, "").replaceAll(/[<>\u0000-\u001f]/g, "").slice(0, 250) || "Ảnh cưới" });
      const next = replaceId ? current.galleryImages.map((item) => item.id === replaceId ? { ...item, src } : item) : [...current.galleryImages, photo];
      const transforms = { ...current.imageTransforms };
      if (replaceId) delete transforms[`gallery:${replaceId}`];
      const updated = { ...current, galleryImages: next, imageTransforms: transforms };
      const saved = latest.current.onChange(updated);
      if (saved) latest.current.value = updated;
      return saved;
    });
  };
  const reorder = ({ active, over }: DragEndEvent) => { if (over && active.id !== over.id) onChange({ ...value, galleryImages: reorderItems(images, String(active.id), String(over.id)) }); };
  return <div className="module-editor-fields gallery-settings"><h3><T text={"Album ảnh cưới"} /> <span className="gallery-mobile-count">{images.length}/{limit} <T text={"ảnh"} /></span></h3>
    <p className="form-hint"><T text="JPEG, PNG, WebP, HEIC/HEIF có quyền sử dụng, tối đa 50 MB / ảnh. Ảnh lớn tự động tối ưu xuống cạnh dài tối đa 2560 pixel; không cắt ảnh gốc. Kéo ảnh vào vùng tải lên hoặc dùng nút chọn tệp." /></p>
    <label><T text={"Giới hạn ảnh theo gói"} /><select value={limit} onChange={(e) => {
      const selected = publishingPackages.find((plan) => plan.photoLimit === Number(e.target.value));
      if (!selected) { setError("Gói ảnh không hợp lệ."); return; }
      selectLimit(selected.photoLimit, "manual");
    }}>{publishingPackages.map((plan) => <option key={plan.id} value={plan.photoLimit}>{plan.name} · {plan.photoLimit} <T text={"ảnh"} /></option>)}</select></label>
    <p className="form-hint"><T text={"Giới hạn mặc định của mẫu:"} /> {defaultLimit} <T text={"ảnh."} /></p>
    <button type="button" onClick={() => selectLimit(defaultLimit, "default")}><T text={"Khôi phục giới hạn mặc định"} /></button>
    <ImageUploadQueue queue={uploads} />{error && <p role="alert" className="form-error"><T text={error} /></p>}
    <div className="gallery-settings-control"><span><T text={"Bố cục album"} /></span><div className="gallery-layout-options" role="group" aria-label={t("Bố cục album")}>{galleryLayouts.map((layout) => { const Icon = galleryLayoutIcons[layout]; return <button type="button" key={layout} aria-pressed={settings.layout === layout} onClick={() => onChange({ ...value, gallerySettings: { ...settings, layout } })}><Icon size={18} aria-hidden="true" /><span><T text={galleryLayoutLabels[layout]} /></span></button>; })}</div></div>
    <details ref={advanced} className="gallery-advanced-settings" open><summary><T text={"Cài đặt album nâng cao"} /></summary><div>
    <div className="gallery-settings-control"><span><T text={"Số cột trên máy tính"} /></span><div className="gallery-settings-segment" role="group" aria-label={t("Số cột trên máy tính")}>{[1, 2, 3, 4].map((columns) => <button type="button" key={columns} aria-pressed={settings.columns === columns} onClick={() => onChange({ ...value, gallerySettings: { ...settings, columns } })}>{columns}</button>)}</div></div>
    <label><T text={"Tỷ lệ chung"} /><select value={settings.aspectRatio ?? ""} onChange={(e) => onChange({ ...value, gallerySettings: { ...settings, aspectRatio: e.target.value ? Number(e.target.value) : null } })}><option value=""><T text={"Theo từng ảnh"} /></option><option value="0.75"><T text={"Dọc 3:4"} /></option><option value="1"><T text={"Vuông 1:1"} /></option><option value="1.5"><T text="Ngang 3:2" /></option><option value="1.7778"><T text={"Điện ảnh 16:9"} /></option></select></label>
    <label><span className="entitlement-control-heading"><T text={"Hiệu ứng ảnh"} /> {settings.animation === "profile" ? <EffectEntitlementLabel kind="animation" id={templateAnimationProfiles[slug].photo.preset} /> : <EffectEntitlementLabel kind="animation" id={settings.animation} />}</span><select value={settings.animation} onChange={(e) => onChange({ ...value, gallerySettings: { ...settings, animation: value.gallerySettings.animation === e.target.value ? settings.animation : (["profile", "fade-up", "rotate-in", "clip-reveal", "flower-bloom", "none"] as const).find((item) => item === e.target.value) ?? "profile" } })}>{Object.entries({ profile: "Theo mẫu", "fade-up": "Hiện nhẹ", "rotate-in": "Xoay ảnh", "clip-reveal": "Mở khung", "flower-bloom": "Hoa nở", none: "Không hiệu ứng" }).map(([id, label]) => {
      const preset = id === "profile" ? templateAnimationProfiles[slug].photo.preset : id;
      const plan = id === "none" ? null : effectMinimumPlan("animation", preset);
      return <option key={id} value={id}><T text={label} />{plan ? ` · ${plan.charAt(0).toUpperCase()}${plan.slice(1)}` : ""}</option>;
    })}</select></label>
    <section className="gallery-settings-section"><h4><T text={"Trình chiếu ảnh"} /></h4>
    <label className="gallery-settings-check"><input type="checkbox" checked={settings.slideshow} onChange={(e) => onChange({ ...value, gallerySettings: { ...settings, slideshow: e.target.checked } })} /><span><T text={"Cho phép khách bật trình chiếu (không tự chạy)"} /></span></label>
    <div className="gallery-settings-stepper"><span><T text={"Giây mỗi ảnh"} /></span><div><button type="button" aria-label={t("Giảm thời gian mỗi ảnh")} disabled={!settings.slideshow || settings.interval <= 3} onClick={() => onChange({ ...value, gallerySettings: { ...settings, interval: settings.interval - 1 } })}><Minus size={16} /></button><output aria-label={t("Giây mỗi ảnh")}>{settings.interval}</output><button type="button" aria-label={t("Tăng thời gian mỗi ảnh")} disabled={!settings.slideshow || settings.interval >= 20} onClick={() => onChange({ ...value, gallerySettings: { ...settings, interval: settings.interval + 1 } })}><Plus size={16} /></button></div></div>
    </section></div></details>
    <section className="gallery-settings-section"><h4><T text={"Ảnh trong album"} /> <span>{images.length}/{limit}</span></h4>
    <label className="gallery-upload-zone" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void upload(Array.from(e.dataTransfer.files)); }}><Plus size={16} aria-hidden="true" /> <T text={"Thêm ảnh vào album"} /><input aria-label={t("Thêm nhiều ảnh")} disabled={uploads.busy} type="file" multiple accept={IMAGE_ACCEPT} onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; void upload(files); }} /></label>
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={reorder} accessibility={{ screenReaderInstructions: { draggable: "Nhấn phím cách để chọn ảnh. Dùng phím mũi tên để sắp xếp, nhấn phím cách để thả hoặc Escape để hủy." }, announcements: {
      onDragStart: () => "Đã chọn ảnh để sắp xếp.", onDragOver: ({ over }) => over ? `Ảnh đang ở vị trí ${images.findIndex((photo) => photo.id === over.id) + 1} trong ${images.length} ảnh.` : "Ảnh đang ngoài vùng sắp xếp.", onDragEnd: () => "Đã thả ảnh.", onDragCancel: () => "Đã hủy sắp xếp ảnh.",
    } }}><SortableContext items={images.map((photo) => photo.id)} strategy={rectSortingStrategy}><div className="gallery-photo-list">{images.map((photo, index) => <SortablePhoto key={photo.id} locale={contentLocale} photo={photo} index={index} length={images.length} select={() => onSelectImage?.(photo.id)} update={(patch) => onChange({ ...value, galleryImages: images.map((item) => item.id === photo.id ? { ...photo, ...patch } : item) })} move={(offset) => onChange({ ...value, galleryImages: reorderItems(images, photo.id, images[index + offset].id) })} remove={() => onChange({ ...value, galleryImages: images.filter((item) => item.id !== photo.id) })} replace={(file) => void upload([file], photo.id)} />)}</div></SortableContext></DndContext>
    </section>
  </div>;
}
const sectionLabels = { hero: "Mở đầu", countdown: "Lịch & đếm ngược", couple: "Cô dâu & chú rể", story: "Chuyện tình", gallery: "Album", events: "Buổi lễ & bản đồ", rsvp: "Xác nhận", guestbook: "Lưu bút", gift: "Quà cưới", closing: "Cảm ơn" };
export function SectionOrderSettings({ value, onChange, onNavigate }: { value: ResolvedWeddingDocument; onChange: (value: WeddingDocument) => boolean; onNavigate: SectionNavigator }) {
  const order = value.sectionOrder ?? [...weddingSections];
  return <details className="section-order-settings"><summary><T text={"Thứ tự nội dung thiệp"} /></summary>
    <p className="form-hint"><T text={"Trang bìa luôn ở đầu. Bật / tắt nội dung trong phần thông tin thiệp."} /></p>
    <div className="section-order-list">
      <div className="section-order-row"><span className="section-order-number">1</span><button type="button" className="section-order-name" onClick={() => onNavigate("hero")}>{sectionLabels.hero}</button><span className="section-order-fixed"><LockKeyhole size={14} aria-hidden="true" /> <T text={"Cố định"} /></span></div>
      {order.filter((section) => section !== "hero").map((section, index, sections) => <div className="section-order-row" key={section}>
        <span className="section-order-number">{index + 2}</span>
        <button type="button" className="section-order-name" onClick={() => onNavigate(section)}><T text={sectionLabels[section]} /></button>
        <div className="section-order-controls">
          <button type="button" aria-label={`Đưa ${sectionLabels[section]} lên`} title={`Đưa ${sectionLabels[section]} lên`} disabled={index === 0} onClick={() => { const next = [...order]; const from = next.indexOf(section); const to = next.indexOf(sections[index - 1]); [next[from], next[to]] = [next[to], next[from]]; onChange({ ...value, sectionOrder: next }); }}><ChevronUp size={16} aria-hidden="true" /></button>
          <button type="button" aria-label={`Đưa ${sectionLabels[section]} xuống`} title={`Đưa ${sectionLabels[section]} xuống`} disabled={index === sections.length - 1} onClick={() => { const next = [...order]; const from = next.indexOf(section); const to = next.indexOf(sections[index + 1]); [next[from], next[to]] = [next[to], next[from]]; onChange({ ...value, sectionOrder: next }); }}><ChevronDown size={16} aria-hidden="true" /></button>
        </div>
      </div>)}
    </div>
  </details>;
}
