"use client";


import { T, useAppLocale } from "@/components/i18n/LocaleProvider";
import { textFonts, type TextElement, type TextSelection, type TextStyle } from "@/lib/invitation-text";
import type { AnimationSettings } from "@/config/animation-presets";
import { defaultAnimation } from "@/config/animation-presets";
import { EffectEntitlementLabel } from "@/components/PlanEntitlementLabel";
import { effectMinimumPlan } from "@/lib/entitlement-labels";
import { FontPicker } from "./FontPicker";

type Props = {
  selection: TextSelection; override: TextElement; error: string;
  onContent: (value: string) => void; onStyle: (styles: Partial<TextStyle>, group: string) => void;
  onAnimation: (value: AnimationSettings) => void; onReset: (content: boolean) => void;
  onUndo: () => void; onRedo: () => void; canUndo: boolean; canRedo: boolean;
};
export function TextEditorPanel({ selection, override, error, onContent, onStyle, onAnimation, onReset, onUndo, onRedo, canUndo, canRedo }: Props) {
  const { t } = useAppLocale();
  const styles = { ...selection.styles, ...override.styles };
  const number = (label: string, property: keyof TextStyle, min: number, max: number, step = 1, fallback = 0) => <label><T text={label} /><input type="number" min={min} max={max} step={step} value={Number(styles[property] ?? fallback)} onChange={(event) => { if (event.target.value !== "") onStyle({ [property]: Number(event.target.value) }, property); }} /></label>;
  const color = (label: string, property: "color" | "backgroundColor" | "borderColor" | "shadowColor") => <label><T text={label} /><div className="text-color-input"><input aria-label={`${t(label)} ${t("bộ chọn")}`} type="color" value={styles[property] === "transparent" ? "#ffffff" : styles[property] ?? "#000000"} onChange={(event) => onStyle({ [property]: event.target.value }, property)} /><input aria-label={`${t(label)} HEX`} key={`${selection.id}:${styles[property]}`} defaultValue={styles[property] ?? "#000000"} maxLength={7} onBlur={(event) => onStyle({ [property]: event.target.value }, property)} /></div></label>;
  const length = (label: string, property: "width" | "maxWidth" | "margin" | "padding") => <label><T text={label} /><input key={`${selection.id}:${styles[property]}`} defaultValue={styles[property] ?? (property === "maxWidth" ? "none" : "auto")} placeholder="px, %, em, rem" onBlur={(event) => onStyle({ [property]: event.target.value }, property)} /></label>;
  const toggle = (label: "B" | "I" | "U" | "S", pressed: boolean, change: () => void, appearance?: React.CSSProperties) => <button type="button" aria-label={t({ B: "Đậm", I: "Nghiêng", U: "Gạch chân", S: "Gạch ngang" }[label])} aria-pressed={pressed} onClick={change} style={appearance}>{label}</button>;
  const decoration = styles.textDecoration ?? "none";
  const decorate = (value: "underline" | "line-through") => {
    const items = new Set(decoration === "none" ? [] : decoration.split(" "));
    if (items.has(value)) items.delete(value); else items.add(value);
    onStyle({ textDecoration: (["underline", "line-through"].filter((item) => items.has(item)).join(" ") || "none") as TextStyle["textDecoration"] }, "decoration");
  };
  const animation = override.animation ?? { ...defaultAnimation, enabled: false };
  return <div className="text-editor-panel" aria-label={t("Trình chỉnh sửa văn bản")}>
    <p className="editor-inspector-intro"><T text={"Đang chỉnh sửa"} /></p><h2><T text={"Văn bản"} /></h2>
    <p className="text-element-label">{selection.id}</p>
    <div className="text-history"><button type="button" onClick={onUndo} disabled={!canUndo}><T text={"Hoàn tác"} /></button><button type="button" onClick={onRedo} disabled={!canRedo}><T text={"Làm lại"} /></button></div>
    <details open><summary><T text={"Nội dung văn bản"} /></summary>
      {selection.generated ? <><p className="form-hint"><T text={"Giá trị được tính từ dữ liệu buổi lễ. Nhập ngày giờ ISO để cập nhật lịch và đếm ngược."} /></p><input aria-label={t("Ngày giờ nguồn")} value={selection.value} onChange={(event) => onContent(event.target.value)} placeholder="2027-12-18T17:00:00+07:00" /></> :
        selection.binding?.endsWith(":family") ? <label><T text={"Gia đình"} /><select value={selection.value} onChange={(event) => onContent(event.target.value)}><option value="bride"><T text={"Nhà gái"} /></option><option value="groom"><T text={"Nhà trai"} /></option><option value="both"><T text={"Hai gia đình"} /></option></select></label> :
        <textarea aria-label={t("Nội dung văn bản")} rows={4} value={selection.value} onChange={(event) => onContent(event.target.value)} />}
      <p className="form-hint"><T text={"Nhấp đúp để viết ngay trên thiệp. Ctrl/⌘ + Enter để lưu; Escape để hủy."} /></p>
    </details>
    <details open><summary><T text={"Kiểu chữ"} /></summary>
      <div className="text-format-buttons">
        {toggle("B", (styles.fontWeight ?? 400) >= 600, () => onStyle({ fontWeight: (styles.fontWeight ?? 400) >= 600 ? 400 : 700 }, "weight"), { fontWeight: 700 })}
        {toggle("I", styles.fontStyle === "italic", () => onStyle({ fontStyle: styles.fontStyle === "italic" ? "normal" : "italic" }, "fontStyle"), { fontStyle: "italic" })}
        {toggle("U", decoration.includes("underline"), () => decorate("underline"), { textDecoration: "underline" })}
        {toggle("S", decoration.includes("line-through"), () => decorate("line-through"), { textDecoration: "line-through" })}
      </div>
      <label><T text={"Chuyển đổi chữ"} /><select value={styles.textTransform ?? "none"} onChange={(event) => onStyle({ textTransform: event.target.value as TextStyle["textTransform"] }, "transform")}><option value="none"><T text={"Nguyên bản"} /></option><option value="uppercase"><T text={"CHỮ HOA"} /></option><option value="lowercase"><T text={"chữ thường"} /></option><option value="capitalize"><T text={"Viết Hoa Đầu Từ"} /></option></select></label>
      <FontPicker key={selection.id} value={styles.fontFamily ?? "original"} text={selection.value} originalCss={selection.fontFamilyCss} onChange={(fontFamily) => onStyle({ fontFamily }, "font")} />
      <label><T text="Độ đậm chữ" /><select value={styles.fontWeight ?? 400} onChange={(event) => onStyle({ fontWeight: Number(event.target.value) }, "weight")}>{[...new Set([...textFonts[styles.fontFamily ?? "original"].weights, styles.fontWeight ?? 400])].sort((a, b) => a - b).map((weight) => <option key={weight} value={weight}>{weight}</option>)}</select></label>
      <label><T text={"Cỡ chữ"} /><div className="text-size-input"><button aria-label={t("Giảm cỡ chữ")} type="button" onClick={() => onStyle({ fontSize: Math.max(6, (styles.fontSize ?? 16) - 1) }, "size")}>−</button><input type="number" aria-label={t("Cỡ chữ")} min={6} max={200} step={1} value={styles.fontSize ?? 16} onChange={(event) => { if (event.target.value) onStyle({ fontSize: Number(event.target.value) }, "size"); }} /><button aria-label={t("Tăng cỡ chữ")} type="button" onClick={() => onStyle({ fontSize: Math.min(200, (styles.fontSize ?? 16) + 1) }, "size")}>+</button></div></label>
      <label><T text={"Căn chữ"} /><select value={styles.textAlign ?? "left"} onChange={(event) => onStyle({ textAlign: event.target.value as TextStyle["textAlign"] }, "align")}><option value="left"><T text={"Trái"} /></option><option value="center"><T text={"Giữa"} /></option><option value="right"><T text={"Phải"} /></option><option value="justify"><T text={"Đều"} /></option></select></label>
      {color("Màu chữ", "color")}{color("Màu nền", "backgroundColor")}
      <button type="button" className="text-link" onClick={() => onStyle({ backgroundColor: "transparent" }, "background")}><T text={"Nền trong suốt"} /></button>
      <label><T text={"Độ trong suốt"} /> {Math.round((styles.opacity ?? 1) * 100)}%<input type="range" min={0} max={1} step={0.01} value={styles.opacity ?? 1} onChange={(event) => onStyle({ opacity: Number(event.target.value) }, "opacity")} /></label>
      <div className="text-panel-grid">{number("Giãn chữ (px)", "letterSpacing", -10, 40, 0.1)}{number("Chiều cao dòng", "lineHeight", 0.5, 5, 0.05, 1.25)}</div>
    </details>
    <details><summary><T text={"Vị trí và kích thước"} /></summary>
      <div className="text-panel-grid">{length("Chiều rộng", "width")}{length("Rộng tối đa", "maxWidth")}</div>
      <label><T text={"Căn ngang"} /><select value={styles.horizontalAlign ?? "left"} onChange={(event) => onStyle({ horizontalAlign: event.target.value as TextStyle["horizontalAlign"] }, "horizontalAlign")}><option value="left"><T text={"Trái"} /></option><option value="center"><T text={"Giữa"} /></option><option value="right"><T text={"Phải"} /></option></select></label>
      {length("Lề ngoài", "margin")}{length("Lề trong", "padding")}{number("Xoay (độ)", "rotation", -180, 180)}
      <p className="form-hint"><T text={"Giữ bố cục theo dòng. Dùng px, %, em hoặc rem; lề có thể có 1–4 giá trị."} /></p>
    </details>
    <details><summary><T text={"Đường viền"} /></summary>
      {number("Độ dày viền (px)", "borderWidth", 0, 30)}{color("Màu viền", "borderColor")}
      <label><T text={"Kiểu viền"} /><select value={styles.borderStyle ?? "none"} onChange={(event) => onStyle({ borderStyle: event.target.value as TextStyle["borderStyle"] }, "borderStyle")}><option value="none"><T text={"Không viền"} /></option><option value="solid"><T text={"Liền"} /></option><option value="dashed"><T text={"Nét đứt"} /></option><option value="dotted"><T text={"Chấm"} /></option><option value="double"><T text={"Đôi"} /></option></select></label>
      {number("Bo góc (px)", "borderRadius", 0, 200)}
    </details>
    <details><summary><T text={"Đổ bóng"} /></summary>
      {color("Màu bóng", "shadowColor")}<div className="text-panel-grid">{number("Ngang (px)", "shadowX", -50, 50)}{number("Dọc (px)", "shadowY", -50, 50)}</div>
      {number("Độ nhòe (px)", "shadowBlur", 0, 100)}
      <label><T text={"Độ đậm bóng"} /><input type="range" min={0} max={1} step={0.01} value={styles.shadowOpacity ?? 0.3} onChange={(event) => onStyle({ shadowOpacity: Number(event.target.value) }, "shadowOpacity")} /></label>
    </details>
    <details><summary><T text={"Hiệu ứng chuyển động"} /></summary>
      <label><span className="entitlement-control-heading"><T text={"Hiệu ứng"} /> {animation.enabled && <EffectEntitlementLabel kind="animation" id={animation.preset} />}</span><select value={animation.enabled ? animation.preset : "none"} onChange={(event) => onAnimation({ ...animation, enabled: event.target.value !== "none", preset: event.target.value === "none" ? "fade-in" : event.target.value as AnimationSettings["preset"] })}>{[["none", "Không"], ["fade-in", "Hiện dần"], ["fade-up", "Trượt lên"], ["slide-left", "Trượt trái"], ["slide-right", "Trượt phải"], ["zoom-in", "Phóng vào"], ["typewriter", "Máy đánh chữ"]].map(([value, label]) => {
        const plan = value === "none" ? null : effectMinimumPlan("animation", value);
        return <option key={value} value={value}><T text={label} />{plan ? ` · ${plan.charAt(0).toUpperCase()}${plan.slice(1)}` : ""}</option>;
      })}</select></label>
      <label><T text={"Thời lượng (giây)"} /><input type="number" min={0.1} max={12} step={0.1} value={animation.duration} onChange={(event) => { if (event.target.value) onAnimation({ ...animation, duration: Number(event.target.value) }); }} /></label>
      <label><T text={"Độ trễ (giây)"} /><input type="number" min={0} max={5} step={0.1} value={animation.delay} onChange={(event) => { if (event.target.value) onAnimation({ ...animation, delay: Number(event.target.value) }); }} /></label>
    </details>
    <details><summary><T text={"Khôi phục mặc định"} /></summary><button type="button" className="button button-outline" onClick={() => onReset(false)}><T text={"Khôi phục kiểu của mẫu"} /></button><button type="button" className="text-link" onClick={() => onReset(true)}><T text={"Khôi phục cả nội dung gốc"} /></button><p className="form-hint"><T text={"Khôi phục kiểu không thay đổi nội dung đã cá nhân hóa."} /></p></details>
    {error && <p className="form-error" role="alert"><T text={error} /></p>}
  </div>;
}
