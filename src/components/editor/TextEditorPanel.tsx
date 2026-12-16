"use client";

import { textFonts, type TextElement, type TextSelection, type TextStyle } from "@/lib/invitation-text";
import type { AnimationSettings } from "@/config/animation-presets";
import { defaultAnimation } from "@/config/animation-presets";
import { EffectEntitlementLabel } from "@/components/PlanEntitlementLabel";
import { effectMinimumPlan } from "@/lib/entitlement-labels";

type Props = {
  selection: TextSelection; override: TextElement; error: string;
  onContent: (value: string) => void; onStyle: (styles: Partial<TextStyle>, group: string) => void;
  onAnimation: (value: AnimationSettings) => void; onReset: (content: boolean) => void;
  onUndo: () => void; onRedo: () => void; canUndo: boolean; canRedo: boolean;
};
export function TextEditorPanel({ selection, override, error, onContent, onStyle, onAnimation, onReset, onUndo, onRedo, canUndo, canRedo }: Props) {
  const styles = { ...selection.styles, ...override.styles };
  const number = (label: string, property: keyof TextStyle, min: number, max: number, step = 1, fallback = 0) => <label>{label}<input type="number" min={min} max={max} step={step} value={Number(styles[property] ?? fallback)} onChange={(event) => { if (event.target.value !== "") onStyle({ [property]: Number(event.target.value) }, property); }} /></label>;
  const color = (label: string, property: "color" | "backgroundColor" | "borderColor" | "shadowColor") => <label>{label}<div className="text-color-input"><input aria-label={`${label} bộ chọn`} type="color" value={styles[property] === "transparent" ? "#ffffff" : styles[property] ?? "#000000"} onChange={(event) => onStyle({ [property]: event.target.value }, property)} /><input aria-label={`${label} HEX`} key={`${selection.id}:${styles[property]}`} defaultValue={styles[property] ?? "#000000"} maxLength={7} onBlur={(event) => onStyle({ [property]: event.target.value }, property)} /></div></label>;
  const length = (label: string, property: "width" | "maxWidth" | "margin" | "padding") => <label>{label}<input key={`${selection.id}:${styles[property]}`} defaultValue={styles[property] ?? (property === "maxWidth" ? "none" : "auto")} placeholder="px, %, em, rem" onBlur={(event) => onStyle({ [property]: event.target.value }, property)} /></label>;
  const toggle = (label: string, pressed: boolean, change: () => void, appearance?: React.CSSProperties) => <button type="button" aria-label={{ B: "Đậm", I: "Nghiêng", U: "Gạch chân", S: "Gạch ngang" }[label]} aria-pressed={pressed} onClick={change} style={appearance}>{label}</button>;
  const decoration = styles.textDecoration ?? "none";
  const decorate = (value: "underline" | "line-through") => {
    const items = new Set(decoration === "none" ? [] : decoration.split(" "));
    if (items.has(value)) items.delete(value); else items.add(value);
    onStyle({ textDecoration: (["underline", "line-through"].filter((item) => items.has(item)).join(" ") || "none") as TextStyle["textDecoration"] }, "decoration");
  };
  const animation = override.animation ?? { ...defaultAnimation, enabled: false };
  return <div className="text-editor-panel" aria-label="Trình chỉnh sửa văn bản">
    <p className="editor-inspector-intro">Đang chỉnh sửa</p><h2>Văn bản</h2>
    <p className="text-element-label">{selection.id}</p>
    <div className="text-history"><button type="button" onClick={onUndo} disabled={!canUndo}>Hoàn tác</button><button type="button" onClick={onRedo} disabled={!canRedo}>Làm lại</button></div>
    <details open><summary>Nội dung văn bản</summary>
      {selection.generated ? <><p className="form-hint">Giá trị được tính từ dữ liệu buổi lễ. Nhập ngày giờ ISO để cập nhật lịch và đếm ngược.</p><input aria-label="Ngày giờ nguồn" value={selection.value} onChange={(event) => onContent(event.target.value)} placeholder="2027-12-18T17:00:00+07:00" /></> :
        selection.binding?.endsWith(":family") ? <label>Gia đình<select value={selection.value} onChange={(event) => onContent(event.target.value)}><option value="bride">Nhà gái</option><option value="groom">Nhà trai</option><option value="both">Hai gia đình</option></select></label> :
        <textarea aria-label="Nội dung văn bản" rows={4} value={selection.value} onChange={(event) => onContent(event.target.value)} />}
      <p className="form-hint">Nhấp đúp để viết ngay trên thiệp. Ctrl/⌘ + Enter để lưu; Escape để hủy.</p>
    </details>
    <details open><summary>Kiểu chữ</summary>
      <div className="text-format-buttons">
        {toggle("B", (styles.fontWeight ?? 400) >= 600, () => onStyle({ fontWeight: (styles.fontWeight ?? 400) >= 600 ? 400 : 700 }, "weight"), { fontWeight: 700 })}
        {toggle("I", styles.fontStyle === "italic", () => onStyle({ fontStyle: styles.fontStyle === "italic" ? "normal" : "italic" }, "fontStyle"), { fontStyle: "italic" })}
        {toggle("U", decoration.includes("underline"), () => decorate("underline"), { textDecoration: "underline" })}
        {toggle("S", decoration.includes("line-through"), () => decorate("line-through"), { textDecoration: "line-through" })}
      </div>
      <label>Chuyển đổi chữ<select value={styles.textTransform ?? "none"} onChange={(event) => onStyle({ textTransform: event.target.value as TextStyle["textTransform"] }, "transform")}><option value="none">Nguyên bản</option><option value="uppercase">CHỮ HOA</option><option value="lowercase">chữ thường</option><option value="capitalize">Viết Hoa Đầu Từ</option></select></label>
      <label>Phông chữ<select value={styles.fontFamily ?? "original"} onChange={(event) => onStyle({ fontFamily: event.target.value as TextStyle["fontFamily"] }, "font")}>{Object.entries(textFonts).map(([key, font]) => <option key={key} value={key} style={{ fontFamily: font.css }}>{font.label}</option>)}</select></label>
      <p className="text-font-preview" style={{ fontFamily: textFonts[styles.fontFamily ?? "original"].css || selection.fontFamilyCss }}>Ngày mình chung đôi · Ánh yêu thương</p>
      <label>Cỡ chữ<div className="text-size-input"><button aria-label="Giảm cỡ chữ" type="button" onClick={() => onStyle({ fontSize: Math.max(6, (styles.fontSize ?? 16) - 1) }, "size")}>−</button><input type="number" aria-label="Cỡ chữ" min={6} max={200} step={1} value={styles.fontSize ?? 16} onChange={(event) => { if (event.target.value) onStyle({ fontSize: Number(event.target.value) }, "size"); }} /><button aria-label="Tăng cỡ chữ" type="button" onClick={() => onStyle({ fontSize: Math.min(200, (styles.fontSize ?? 16) + 1) }, "size")}>+</button></div></label>
      <label>Căn chữ<select value={styles.textAlign ?? "left"} onChange={(event) => onStyle({ textAlign: event.target.value as TextStyle["textAlign"] }, "align")}><option value="left">Trái</option><option value="center">Giữa</option><option value="right">Phải</option><option value="justify">Đều</option></select></label>
      {color("Màu chữ", "color")}{color("Màu nền", "backgroundColor")}
      <button type="button" className="text-link" onClick={() => onStyle({ backgroundColor: "transparent" }, "background")}>Nền trong suốt</button>
      <label>Độ trong suốt {Math.round((styles.opacity ?? 1) * 100)}%<input type="range" min={0} max={1} step={0.01} value={styles.opacity ?? 1} onChange={(event) => onStyle({ opacity: Number(event.target.value) }, "opacity")} /></label>
      <div className="text-panel-grid">{number("Giãn chữ (px)", "letterSpacing", -10, 40, 0.1)}{number("Chiều cao dòng", "lineHeight", 0.5, 5, 0.05, 1.25)}</div>
    </details>
    <details><summary>Vị trí và kích thước</summary>
      <div className="text-panel-grid">{length("Chiều rộng", "width")}{length("Rộng tối đa", "maxWidth")}</div>
      <label>Căn ngang<select value={styles.horizontalAlign ?? "left"} onChange={(event) => onStyle({ horizontalAlign: event.target.value as TextStyle["horizontalAlign"] }, "horizontalAlign")}><option value="left">Trái</option><option value="center">Giữa</option><option value="right">Phải</option></select></label>
      {length("Lề ngoài", "margin")}{length("Lề trong", "padding")}{number("Xoay (độ)", "rotation", -180, 180)}
      <p className="form-hint">Giữ bố cục theo dòng. Dùng px, %, em hoặc rem; lề có thể có 1–4 giá trị.</p>
    </details>
    <details><summary>Đường viền</summary>
      {number("Độ dày viền (px)", "borderWidth", 0, 30)}{color("Màu viền", "borderColor")}
      <label>Kiểu viền<select value={styles.borderStyle ?? "none"} onChange={(event) => onStyle({ borderStyle: event.target.value as TextStyle["borderStyle"] }, "borderStyle")}><option value="none">Không viền</option><option value="solid">Liền</option><option value="dashed">Nét đứt</option><option value="dotted">Chấm</option><option value="double">Đôi</option></select></label>
      {number("Bo góc (px)", "borderRadius", 0, 200)}
    </details>
    <details><summary>Đổ bóng</summary>
      {color("Màu bóng", "shadowColor")}<div className="text-panel-grid">{number("Ngang (px)", "shadowX", -50, 50)}{number("Dọc (px)", "shadowY", -50, 50)}</div>
      {number("Độ nhòe (px)", "shadowBlur", 0, 100)}
      <label>Độ đậm bóng<input type="range" min={0} max={1} step={0.01} value={styles.shadowOpacity ?? 0.3} onChange={(event) => onStyle({ shadowOpacity: Number(event.target.value) }, "shadowOpacity")} /></label>
    </details>
    <details><summary>Hiệu ứng chuyển động</summary>
      <label><span className="entitlement-control-heading">Hiệu ứng {animation.enabled && <EffectEntitlementLabel kind="animation" id={animation.preset} />}</span><select value={animation.enabled ? animation.preset : "none"} onChange={(event) => onAnimation({ ...animation, enabled: event.target.value !== "none", preset: event.target.value === "none" ? "fade-in" : event.target.value as AnimationSettings["preset"] })}>{[["none", "Không"], ["fade-in", "Hiện dần"], ["fade-up", "Trượt lên"], ["slide-left", "Trượt trái"], ["slide-right", "Trượt phải"], ["zoom-in", "Phóng vào"], ["typewriter", "Máy đánh chữ"]].map(([value, label]) => {
        const plan = value === "none" ? null : effectMinimumPlan("animation", value);
        return <option key={value} value={value}>{label}{plan ? ` · ${plan.charAt(0).toUpperCase()}${plan.slice(1)}` : ""}</option>;
      })}</select></label>
      <label>Thời lượng (giây)<input type="number" min={0.1} max={12} step={0.1} value={animation.duration} onChange={(event) => { if (event.target.value) onAnimation({ ...animation, duration: Number(event.target.value) }); }} /></label>
      <label>Độ trễ (giây)<input type="number" min={0} max={5} step={0.1} value={animation.delay} onChange={(event) => { if (event.target.value) onAnimation({ ...animation, delay: Number(event.target.value) }); }} /></label>
    </details>
    <details><summary>Khôi phục mặc định</summary><button type="button" className="button button-outline" onClick={() => onReset(false)}>Khôi phục kiểu của mẫu</button><button type="button" className="text-link" onClick={() => onReset(true)}>Khôi phục cả nội dung gốc</button><p className="form-hint">Khôi phục kiểu không thay đổi nội dung đã cá nhân hóa.</p></details>
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
