"use client";


import { T, useAppLocale } from "@/components/i18n/LocaleProvider";
import { useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import type { HeroBackground } from "@/lib/hero-background";
import type { InvitationImage } from "@/lib/invitation-images";
import { ModulePhoto } from "../wedding/modules/ModulePhoto";

export function HeroBackgroundSettings({ value, image, themeColor, onChange, onUpload, onRestore, onUndo, onRedo, canUndo, canRedo }: {
  value: HeroBackground; image: InvitationImage | null; themeColor: string; onChange: (value: HeroBackground) => void; onUpload: () => void;
  onRestore: () => void; onUndo: () => void; onRedo: () => void; canUndo: boolean; canRedo: boolean;
}) {
  const { t } = useAppLocale();
  const patch = (change: Partial<HeroBackground>) => onChange({ ...value, ...change });
  const color = value.overlayMode === "auto" ? themeColor : value.overlayColor;
  const [hex, setHex] = useState(color.toUpperCase());
  const [lastColor, setLastColor] = useState(color);
  const [invalid, setInvalid] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const hasBackgroundImage = image !== null;
  if (lastColor !== color) { setLastColor(color); setHex(color.toUpperCase()); setInvalid(false); }
  const setColor = (overlayColor: string) => patch({ overlayMode: "custom", overlayColor });
  return <section className="hero-settings" aria-label={t("Ảnh nền trang bìa")}>
    <h3><T text={"Ảnh nền trang bìa"} /></h3>
    <div className="hero-image-row">
      {image ? <ModulePhoto key={image.src} image={image} /> : <div className="hero-image-empty"><T text={"Chưa có ảnh nền"} /></div>}
      <button type="button" className="hero-image-upload" onClick={onUpload}><T text={"Thay ảnh nền"} /></button>
      <button type="button" className="hero-image-delete" aria-label={t("Xóa ảnh nền")} disabled={!hasBackgroundImage} onClick={() => { setAdvancedOpen(false); patch({ visible: false }); }}><Trash2 size={16} aria-hidden="true" /></button>
    </div>
    {!hasBackgroundImage && <p className="hero-image-hint"><T text={"Thêm ảnh nền để sử dụng các công cụ điều chỉnh ảnh."} /></p>}
    <fieldset disabled={!hasBackgroundImage}><legend><T text={"Điều chỉnh ảnh"} /></legend>
      <label className="hero-slider"><span><T text={"Vị trí ngang"} /> <output>{value.positionX}%</output></span><input aria-label={t("Vị trí ngang")} type="range" min="0" max="100" value={value.positionX} onChange={(event) => patch({ positionX: Number(event.target.value) })} /></label>
      <label className="hero-slider"><span><T text={"Vị trí dọc"} /> <output>{value.positionY}%</output></span><input aria-label={t("Vị trí dọc")} type="range" min="0" max="100" value={value.positionY} onChange={(event) => patch({ positionY: Number(event.target.value) })} /></label>
      <label className="hero-slider"><span><T text={"Thu phóng"} /> <output>{Math.round(value.zoom * 100)}%</output></span><input aria-label={t("Thu phóng")} type="range" min="1" max="2" step="0.05" value={value.zoom} onChange={(event) => patch({ zoom: Number(event.target.value) })} /></label>
      <div className="hero-fit" role="group" aria-label={t("Kiểu hiển thị")}>{(["cover", "contain"] as const).map((fit) => <button key={fit} type="button" aria-pressed={value.fit === fit} onClick={() => patch({ fit })}>{t(fit === "cover" ? "Phủ khung" : "Vừa ảnh")}</button>)}</div>
    </fieldset>
    <fieldset disabled={!hasBackgroundImage}><legend><T text={"Lớp phủ màu"} /></legend>
      <div className="hero-overlay-swatches" role="group" aria-label={t("Màu lớp phủ")}>
        <button type="button" className="hero-auto-color" aria-pressed={value.overlayMode === "auto"} onClick={() => patch({ overlayMode: "auto" })}><T text={"Tự động"} /></button>
        {["#ffffff", "#151a16", "#792e3d"].map((swatch) => <button key={swatch} type="button" className="hero-color-swatch" aria-label={`${t("Màu lớp phủ")} ${swatch}`} aria-pressed={value.overlayMode !== "auto" && color.toLowerCase() === swatch} style={{ backgroundColor: swatch }} onClick={() => setColor(swatch)} />)}
      </div>
      <div className="hero-color-inputs"><input type="color" aria-label={t("Chọn màu lớp phủ")} value={color} onChange={(event) => setColor(event.target.value)} /><input type="text" aria-label={t("Mã HEX lớp phủ")} aria-invalid={invalid} value={hex} maxLength={7} onChange={(event) => { const next = event.target.value.toUpperCase(); setHex(next); setInvalid(false); if (/^#[0-9A-F]{6}$/.test(next)) setColor(next.toLowerCase()); }} onBlur={() => setInvalid(!/^#[0-9A-F]{6}$/.test(hex))} /></div>
      {invalid && <span className="form-error" role="alert"><T text={"Nhập mã màu gồm # và 6 ký tự HEX."} /></span>}
      <label className="hero-slider"><span><T text={"Độ đậm lớp phủ"} /> <output>{Math.round(value.overlayOpacity * 100)}%</output></span><input aria-label={t("Độ đậm lớp phủ")} type="range" min="0" max="0.9" step="0.05" value={value.overlayOpacity} onChange={(event) => patch({ overlayOpacity: Number(event.target.value) })} /></label>
    </fieldset>
    <details className="hero-advanced" open={hasBackgroundImage && advancedOpen} onToggle={(event) => setAdvancedOpen(hasBackgroundImage && event.currentTarget.open)}><summary aria-disabled={!hasBackgroundImage} tabIndex={hasBackgroundImage ? 0 : -1} onClick={(event) => { if (!hasBackgroundImage) event.preventDefault(); }}><T text={"Thiết lập nâng cao"} /></summary>
      <fieldset disabled={!hasBackgroundImage}>
      <label><T text={"Hiệu ứng ảnh nền"} /><select value={value.animation} onChange={(event) => { const animation = event.target.value; if (animation === "none" || animation === "fade" || animation === "zoom") patch({ animation }); }}><option value="none"><T text={"Không có"} /></option><option value="fade"><T text={"Hiện dần"} /></option><option value="zoom"><T text={"Phóng nhẹ"} /></option></select></label>
      <label><T text={"Vị trí nội dung theo chiều dọc"} /><select value={value.vertical} onChange={(event) => { const vertical = event.target.value; if (vertical === "top" || vertical === "center" || vertical === "bottom") patch({ vertical }); }}><option value="top"><T text={"Trên"} /></option><option value="center"><T text={"Giữa"} /></option><option value="bottom"><T text={"Dưới"} /></option></select></label>
      <label><T text={"Vị trí nội dung theo chiều ngang"} /><select value={value.horizontal} onChange={(event) => { const horizontal = event.target.value; if (horizontal === "left" || horizontal === "center" || horizontal === "right") patch({ horizontal }); }}><option value="left"><T text={"Trái"} /></option><option value="center"><T text={"Giữa"} /></option><option value="right"><T text={"Phải"} /></option></select></label>
      </fieldset>
    </details>
    <div className="hero-history"><button type="button" disabled={!canUndo} onClick={onUndo}><T text={"Hoàn tác"} /></button><button type="button" disabled={!canRedo} onClick={onRedo}><T text={"Làm lại"} /></button></div>
    <button type="button" className="hero-reset" onClick={onRestore}><RotateCcw size={15} aria-hidden="true" /> <T text={"Khôi phục mặc định"} /></button>
  </section>;
}
