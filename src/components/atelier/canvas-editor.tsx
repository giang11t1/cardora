"use client";


import { T, useAppLocale } from "@/components/i18n/LocaleProvider";
import { useEffect, useId, useRef, useState } from "react";
import { useStore } from "zustand";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import Moveable from "react-moveable";
import { Eye, EyeOff, GripVertical, Plus, Redo2, Save, Undo2 } from "lucide-react";
import { createArtwork, createAtelierStore, artworkSchema, artworkText, type Artwork, type ArtworkLayer } from "@/lib/atelier";
import { formatWeddingDate, readableAccent, type WeddingData } from "@/lib/wedding";
import { ArtworkSurface, layerStyle } from "./artwork";
import { AnimationSettings } from "../editor/AnimationSettings";
import { defaultAnimation } from "@/config/animation-presets";
import { AnimationSurface } from "../wedding/animation/AnimatedElement";

type AtelierStore = ReturnType<typeof createAtelierStore>;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function CanvasEditor({ data, initial, onSave, compact = false, autosave = false }: { data: WeddingData; initial?: Artwork; onSave?: (document: Artwork) => boolean; compact?: boolean; autosave?: boolean }) {
  const { t, locale } = useAppLocale();
  const [store] = useState(() => createAtelierStore(initial ?? createArtwork()));
  const state = useStore(store);
  const [status, setStatus] = useState("");
  const [target, setTarget] = useState<HTMLButtonElement | null>(null);
  const [scale, setScale] = useState(1);
  const [propertyTab, setPropertyTab] = useState<"design" | "animation">("design");
  const [replay, setReplay] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const moveable = useRef<Moveable>(null);
  const elements = useRef(new Map<string, HTMLButtonElement>());
  const contextId = useId();
  const initialDocument = useRef(state.document);
  const changed = useRef(false);
  const dirty = useRef(false);
  const [editedText, setEditedText] = useState<Set<string>>(() => new Set());
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const selected = state.document.layers.find((layer) => layer.id === state.selected);
  const displayText = (layer: ArtworkLayer) => {
    if (compact && layer.binding === "date") return formatWeddingDate(data, { day: "numeric", month: "long" }, locale);
    if (compact && layer.binding === "headline") return t(artworkText(layer, data));
    if (compact && layer.binding === "none" && !editedText.has(layer.id)) return t(artworkText(layer, data));
    return artworkText(layer, data);
  };
  useEffect(() => {
    setTarget(state.selected ? elements.current.get(state.selected) ?? null : null);
    moveable.current?.updateRect();
  }, [state.selected, state.document, scale]);
  useEffect(() => {
    if (!stage.current) return;
    const observer = new ResizeObserver(([entry]) => setScale(Math.min(1, Math.max(0.3, (entry.contentRect.width - 28) / 360))));
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!autosave || !onSave) return;
    if (!changed.current && state.document === initialDocument.current) return;
    changed.current = true;
    dirty.current = true;
    const timer = window.setTimeout(() => {
      if (!artworkSchema.safeParse(state.document).success) { setStatus("Trang bìa chưa hợp lệ; hãy kiểm tra nội dung và vị trí các lớp."); return; }
      if (onSave(state.document)) {
        dirty.current = false;
        setStatus(`Đã lưu trang bìa lúc ${new Date().toLocaleTimeString("vi-VN")}.`);
      } else setStatus("Không lưu được trang bìa. Kiểm tra bộ nhớ trình duyệt.");
    }, 700);
    return () => window.clearTimeout(timer);
  }, [autosave, onSave, state.document]);
  useEffect(() => {
    if (!autosave) return;
    const warn = (event: BeforeUnloadEvent) => { if (dirty.current) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [autosave]);
  const update = (patch: Partial<ArtworkLayer>) => {
    if (selected) state.updateLayer(selected.id, patch);
    setStatus("");
  };
  return <div className={`atelier-editor ${compact ? "atelier-compact" : ""}`}>
    <div className="atelier-toolbar"><span><span className="live-dot" /> <T text={"Bàn thiết kế của bạn"} /></span><div><button onClick={() => { state.undo(); setStatus(""); }} disabled={!state.past.length} aria-label={t("Hoàn tác")}><Undo2 size={17} /></button><button onClick={() => { state.redo(); setStatus(""); }} disabled={!state.future.length} aria-label={t("Làm lại")}><Redo2 size={17} /></button><button className="atelier-save" onClick={() => {
      if (!artworkSchema.safeParse(state.document).success) { setStatus("Thiệp chưa hợp lệ. Kiểm tra vị trí và nội dung các lớp."); return; }
      if (onSave) { if (onSave(state.document)) setStatus("Đã lưu trang bìa demo trên thiết bị này."); }
      else setStatus("Đã giữ thiết kế trong phiên trải nghiệm này. Mở editor đầy đủ để lưu trên thiết bị.");
    }}><Save size={15} />{t(compact ? "Giữ thiết kế" : "Lưu trang bìa")}</button></div></div>
    <div className="atelier-body">
      <aside className="atelier-layers"><h3><T text={"Các lớp thiệp"} /></h3><p><T text={"Kéo tay nắm để đổi thứ tự. Lớp dưới nằm phía trước."} /></p>
        <DndContext id={contextId} sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => { if (over) state.reorder(String(active.id), String(over.id)); setStatus(""); }} accessibility={{ screenReaderInstructions: { draggable: t("Nhấn phím cách để chọn lớp. Dùng phím mũi tên để đổi thứ tự, phím cách để thả hoặc Escape để hủy.") }, announcements: {
          onDragStart: () => t("Đang sắp xếp lớp thiệp."),
          onDragOver: () => t("Dùng phím mũi tên hoặc kéo để đổi thứ tự."),
          onDragEnd: () => t("Đã kết thúc sắp xếp lớp thiệp."),
          onDragCancel: () => t("Đã hủy sắp xếp."),
        } }}>
          <SortableContext items={state.document.layers.map((layer) => layer.id)} strategy={verticalListSortingStrategy}>{state.document.layers.map((layer) => <LayerRow key={layer.id} layer={layer} store={store} selected={state.selected === layer.id} />)}</SortableContext>
        </DndContext>
        <button className="atelier-add" disabled={state.document.layers.length >= 20} onClick={() => { state.addText(); setStatus(""); }}><Plus size={16} /> <T text={"Thêm lời nhắn"} /></button>
      </aside>
      <div className="atelier-stage" ref={stage}>
        <div className="artwork-scaled" style={{ width: 360 * scale, height: 580 * scale }}><div style={{ transform: `scale(${scale})`, transformOrigin: "top left", width: 360, height: 580 }}>
          <ArtworkSurface document={state.document}>{state.document.layers.filter((layer) => !layer.hidden).map((layer, index) => <button key={layer.id} ref={(node) => { if (node) elements.current.set(layer.id, node); else elements.current.delete(layer.id); }} className={`artwork-layer ${state.selected === layer.id ? "layer-selected" : ""}`} style={{ ...layerStyle(layer), zIndex: index + 1 }} aria-label={`${t("Chọn lớp")} ${t(layer.label)}`} onClick={() => state.select(layer.id)} onKeyDown={(event) => {
            const shifts: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
            const shift = shifts[event.key];
            if (shift) { event.preventDefault(); const step = event.shiftKey ? 10 : 1; state.updateLayer(layer.id, { x: clamp(layer.x + shift[0] * step, 0, 340), y: clamp(layer.y + shift[1] * step, 0, 540) }); }
          }}><AnimationSurface key={`${replay}:${JSON.stringify(layer.animation)}`} config={{ ...(layer.animation ?? { ...defaultAnimation, enabled: false }), trigger: layer.animation?.trigger === "on-click" ? "on-click" : "on-load" }}>{displayText(layer)}</AnimationSurface></button>)}</ArtworkSurface>
          <Moveable ref={moveable} target={selected?.hidden ? null : target} draggable resizable rotatable origin={false} throttleDrag={1} throttleResize={1} throttleRotate={1} zoom={1 / scale}
            onDragStart={({ set }) => set([0, 0])}
            onDrag={({ target: element, beforeTranslate }) => { if (selected) { element.style.left = `${clamp(selected.x + beforeTranslate[0], 0, 340)}px`; element.style.top = `${clamp(selected.y + beforeTranslate[1], 0, 540)}px`; } }}
            onDragEnd={({ lastEvent }) => { if (selected && lastEvent) update({ x: clamp(selected.x + lastEvent.beforeTranslate[0], 0, 340), y: clamp(selected.y + lastEvent.beforeTranslate[1], 0, 540) }); }}
            onResizeStart={({ dragStart }) => { if (dragStart) dragStart.set([0, 0]); }}
            onResize={({ target: element, width, drag }) => { element.style.width = `${clamp(width, 60, 340)}px`; if (selected) { element.style.left = `${clamp(selected.x + drag.beforeTranslate[0], 0, 340)}px`; element.style.top = `${clamp(selected.y + drag.beforeTranslate[1], 0, 540)}px`; } }}
            onResizeEnd={({ lastEvent }) => { if (selected && lastEvent) update({ width: clamp(lastEvent.width, 60, 340), x: clamp(selected.x + lastEvent.drag.beforeTranslate[0], 0, 340), y: clamp(selected.y + lastEvent.drag.beforeTranslate[1], 0, 540) }); }}
            onRotateStart={({ set }) => set(selected?.rotation ?? 0)}
            onRotate={({ target: element, beforeRotate }) => { element.style.transform = `rotate(${clamp(beforeRotate, -180, 180)}deg)`; }}
            onRotateEnd={({ lastEvent }) => { if (lastEvent) update({ rotation: clamp(lastEvent.beforeRotate, -180, 180) }); }}
          />
        </div></div><span className="atelier-stage-note"><T text={"Chạm vào chữ để sửa · Phím mũi tên để dịch chuyển"} /></span>
      </div>
      <aside className="atelier-properties"><h3><T text={"Chi tiết thiết kế"} /></h3>
        <div className="settings-tabs" role="group" aria-label={t("Thuộc tính lớp")}><button aria-pressed={propertyTab === "design"} onClick={() => setPropertyTab("design")}><T text={"Thiết kế"} /></button><button aria-pressed={propertyTab === "animation"} onClick={() => setPropertyTab("animation")}><T text={"Hiệu ứng"} /></button></div>
        {propertyTab === "animation" ? selected && <AnimationSettings value={selected.animation ?? defaultAnimation} onChange={(animation) => update({ animation })} onReplay={() => setReplay((value) => value + 1)} /> : <>{selected && <><label>{t(selected.label)}{selected.binding === "none" ? <textarea maxLength={160} rows={2} value={displayText(selected)} onChange={(event) => { setEditedText((current) => new Set(current).add(selected.id)); update({ text: event.target.value }); }} /> : <span className="bound-field">{displayText(selected)}</span>}</label>{selected.binding !== "none" && <p className="form-hint"><T text={"Nội dung tự lấy từ thông tin buổi lễ, không cần nhập lại."} /></p>}
          <label><T text={"Kiểu chữ"} /><select value={selected.font} onChange={(event) => update({ font: event.target.value as ArtworkLayer["font"] })}><option value="editorial"><T text={"Thanh lịch"} /></option><option value="handwritten"><T text={"Viết tay"} /></option><option value="interface"><T text={"Gọn gàng"} /></option></select></label>
          <label><T text={"Cỡ chữ:"} /> {selected.size}px<input type="range" min={12} max={64} value={selected.size} onChange={(event) => update({ size: Number(event.target.value) })} /></label>
          <label className="color-label"><T text={"Màu chữ"} /><input type="color" value={selected.color} onChange={(event) => update({ color: event.target.value })} /></label>
          <div className="coordinate-fields"><label><T text="Ngang" /><input type="number" min={0} max={340} value={selected.x} onChange={(event) => update({ x: clamp(Number(event.target.value), 0, 340) })} /></label><label><T text={"Dọc"} /><input type="number" min={0} max={540} value={selected.y} onChange={(event) => update({ y: clamp(Number(event.target.value), 0, 540) })} /></label><label><T text={"Độ rộng"} /><input type="number" min={60} max={340} value={selected.width} onChange={(event) => update({ width: clamp(Number(event.target.value), 60, 340) })} /></label><label><T text={"Góc xoay"} /><input type="number" min={-180} max={180} value={selected.rotation} onChange={(event) => update({ rotation: clamp(Number(event.target.value), -180, 180) })} /></label></div>
        </>}
        <label className="color-label"><T text={"Màu giấy"} /><input type="color" value={state.document.background} onChange={(event) => { state.setBackground(event.target.value); setStatus(""); }} /></label>
        <label><T text={"Ảnh trên thiệp"} /><select value={state.document.photo} onChange={(event) => { state.setPhoto(event.target.value as Artwork["photo"]); setStatus(""); }}><option value="/images/wedding-hero.jpg"><T text={"Khoảnh khắc yêu thương"} /></option><option value="/images/couple.jpg"><T text={"Ngày chung đôi"} /></option><option value="/images/flowers.jpg"><T text={"Hoa và lời hẹn"} /></option></select></label>
        {selected && readableAccent(selected.color).buttonText === "#161616" && <p className="atelier-warning"><T text={"Màu chữ sáng có thể khó đọc trên giấy sáng. Kiểm tra bản xem trước trước khi lưu."} /></p>}
        </>}
      </aside>
    </div>
    <div className="atelier-status" role="status">{t(status || "Bản trải nghiệm · Không xuất bản, không gửi dữ liệu đến máy chủ.")}</div>
  </div>;
}

function LayerRow({ layer, selected, store }: { layer: ArtworkLayer; selected: boolean; store: AtelierStore }) {
  const { t } = useAppLocale();
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: layer.id });
  return <div ref={setNodeRef} className={`atelier-layer-row ${selected ? "active" : ""}`} style={{ transform: CSS.Transform.toString(transform), transition }}>
    <button className="layer-handle" {...attributes} {...listeners} aria-label={`${t("Sắp xếp lớp")} ${t(layer.label)}`}><GripVertical size={16} /></button><button onClick={() => store.getState().select(layer.id)} aria-pressed={selected}>{t(layer.label)}</button><button onClick={() => store.getState().updateLayer(layer.id, { hidden: !layer.hidden })} aria-label={`${t(layer.hidden ? "Hiện lớp" : "Ẩn lớp")} ${t(layer.label)}`}>{layer.hidden ? <EyeOff size={15} /> : <Eye size={15} />}</button>
  </div>;
}
