"use client";

import { useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import type { HeroBackground } from "@/lib/hero-background";
import type { InvitationImage } from "@/lib/invitation-images";
import { ModulePhoto } from "../wedding/modules/ModulePhoto";

export function HeroBackgroundSettings({ value, image, themeColor, onChange, onUpload, onRestore, onUndo, onRedo, canUndo, canRedo }: {
  value: HeroBackground; image: InvitationImage | null; themeColor: string; onChange: (value: HeroBackground) => void; onUpload: () => void;
  onRestore: () => void; onUndo: () => void; onRedo: () => void; canUndo: boolean; canRedo: boolean;
}) {
  const patch = (change: Partial<HeroBackground>) => onChange({ ...value, ...change });
  const color = value.overlayMode === "auto" ? themeColor : value.overlayColor;
  const [hex, setHex] = useState(color.toUpperCase());
  const [lastColor, setLastColor] = useState(color);
  const [invalid, setInvalid] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const hasBackgroundImage = image !== null;
  if (lastColor !== color) { setLastColor(color); setHex(color.toUpperCase()); setInvalid(false); }
  const setColor = (overlayColor: string) => patch({ overlayMode: "custom", overlayColor });
  return <section className="hero-settings" aria-label="Ảnh nền trang bìa">
    <h3>Ảnh nền trang bìa</h3>
    <div className="hero-image-row">
      {image ? <ModulePhoto key={image.src} image={image} /> : <div className="hero-image-empty">Chưa có ảnh nền</div>}
      <button type="button" className="hero-image-upload" onClick={onUpload}>Thay ảnh nền</button>
      <button type="button" className="hero-image-delete" aria-label="Xóa ảnh nền" disabled={!hasBackgroundImage} onClick={() => { setAdvancedOpen(false); patch({ visible: false }); }}><Trash2 size={16} aria-hidden="true" /></button>
    </div>
    {!hasBackgroundImage && <p className="hero-image-hint">Thêm ảnh nền để sử dụng các công cụ điều chỉnh ảnh.</p>}
    <fieldset disabled={!hasBackgroundImage}><legend>Điều chỉnh ảnh</legend>
      <label className="hero-slider"><span>Vị trí ngang <output>{value.positionX}%</output></span><input aria-label="Vị trí ngang" type="range" min="0" max="100" value={value.positionX} onChange={(event) => patch({ positionX: Number(event.target.value) })} /></label>
      <label className="hero-slider"><span>Vị trí dọc <output>{value.positionY}%</output></span><input aria-label="Vị trí dọc" type="range" min="0" max="100" value={value.positionY} onChange={(event) => patch({ positionY: Number(event.target.value) })} /></label>
      <label className="hero-slider"><span>Thu phóng <output>{Math.round(value.zoom * 100)}%</output></span><input aria-label="Thu phóng" type="range" min="1" max="2" step="0.05" value={value.zoom} onChange={(event) => patch({ zoom: Number(event.target.value) })} /></label>
      <div className="hero-fit" role="group" aria-label="Kiểu hiển thị">{(["cover", "contain"] as const).map((fit) => <button key={fit} type="button" aria-pressed={value.fit === fit} onClick={() => patch({ fit })}>{fit === "cover" ? "Phủ khung" : "Vừa ảnh"}</button>)}</div>
    </fieldset>
    <fieldset disabled={!hasBackgroundImage}><legend>Lớp phủ màu</legend>
      <div className="hero-overlay-swatches" role="group" aria-label="Màu lớp phủ">
        <button type="button" className="hero-auto-color" aria-pressed={value.overlayMode === "auto"} onClick={() => patch({ overlayMode: "auto" })}>Tự động</button>
        {["#ffffff", "#151a16", "#792e3d"].map((swatch) => <button key={swatch} type="button" className="hero-color-swatch" aria-label={`Màu lớp phủ ${swatch}`} aria-pressed={value.overlayMode !== "auto" && color.toLowerCase() === swatch} style={{ backgroundColor: swatch }} onClick={() => setColor(swatch)} />)}
      </div>
      <div className="hero-color-inputs"><input type="color" aria-label="Chọn màu lớp phủ" value={color} onChange={(event) => setColor(event.target.value)} /><input type="text" aria-label="Mã HEX lớp phủ" aria-invalid={invalid} value={hex} maxLength={7} onChange={(event) => { const next = event.target.value.toUpperCase(); setHex(next); setInvalid(false); if (/^#[0-9A-F]{6}$/.test(next)) setColor(next.toLowerCase()); }} onBlur={() => setInvalid(!/^#[0-9A-F]{6}$/.test(hex))} /></div>
      {invalid && <span className="form-error" role="alert">Nhập mã màu gồm # và 6 ký tự HEX.</span>}
      <label className="hero-slider"><span>Độ đậm lớp phủ <output>{Math.round(value.overlayOpacity * 100)}%</output></span><input aria-label="Độ đậm lớp phủ" type="range" min="0" max="0.9" step="0.05" value={value.overlayOpacity} onChange={(event) => patch({ overlayOpacity: Number(event.target.value) })} /></label>
    </fieldset>
    <details className="hero-advanced" open={hasBackgroundImage && advancedOpen} onToggle={(event) => setAdvancedOpen(hasBackgroundImage && event.currentTarget.open)}><summary aria-disabled={!hasBackgroundImage} tabIndex={hasBackgroundImage ? 0 : -1} onClick={(event) => { if (!hasBackgroundImage) event.preventDefault(); }}>Thiết lập nâng cao</summary>
      <fieldset disabled={!hasBackgroundImage}>
      <label>Hiệu ứng ảnh nền<select value={value.animation} onChange={(event) => { const animation = event.target.value; if (animation === "none" || animation === "fade" || animation === "zoom") patch({ animation }); }}><option value="none">Không có</option><option value="fade">Hiện dần</option><option value="zoom">Phóng nhẹ</option></select></label>
      <label>Vị trí nội dung theo chiều dọc<select value={value.vertical} onChange={(event) => { const vertical = event.target.value; if (vertical === "top" || vertical === "center" || vertical === "bottom") patch({ vertical }); }}><option value="top">Trên</option><option value="center">Giữa</option><option value="bottom">Dưới</option></select></label>
      <label>Vị trí nội dung theo chiều ngang<select value={value.horizontal} onChange={(event) => { const horizontal = event.target.value; if (horizontal === "left" || horizontal === "center" || horizontal === "right") patch({ horizontal }); }}><option value="left">Trái</option><option value="center">Giữa</option><option value="right">Phải</option></select></label>
      </fieldset>
    </details>
    <div className="hero-history"><button type="button" disabled={!canUndo} onClick={onUndo}>Hoàn tác</button><button type="button" disabled={!canRedo} onClick={onRedo}>Làm lại</button></div>
    <button type="button" className="hero-reset" onClick={onRestore}><RotateCcw size={15} aria-hidden="true" /> Khôi phục mặc định</button>
  </section>;
}
