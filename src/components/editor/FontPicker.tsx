"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";
import { useAppLocale } from "@/components/i18n/LocaleProvider";
import { textFontIds, textFonts, type TextFontCategory, type TextFontId } from "@/lib/text-fonts";
import "./font-picker.css";

const recentKey = "cardora:recent-text-fonts:v1";
const sample = "Hạnh phúc trăm năm";
const categories: { id: "all" | Exclude<TextFontCategory, "original">; label: string }[] = [
  { id: "all", label: "Tất cả" }, { id: "serif", label: "Serif" }, { id: "sans", label: "Sans Serif" },
  { id: "script", label: "Viết tay" }, { id: "display", label: "Trang trí" },
];
const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const validFont = (value: unknown): value is TextFontId => typeof value === "string" && Object.hasOwn(textFonts, value);

function FontSample({ id, text, originalCss }: { id: TextFontId; text: string; originalCss?: string }) {
  const { t } = useAppLocale();
  const ref = useRef<HTMLSpanElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">(id === "original" || !textFonts[id].selectable ? "ready" : "loading");
  useEffect(() => {
    const node = ref.current;
    if (!node || id === "original" || !textFonts[id].selectable) return;
    let active = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      document.fonts.load(`${textFonts[id].weights[0]} 16px ${textFonts[id].css}`, text).then((faces) => {
        if (!faces.length) throw new Error("Font face unavailable");
        if (active) setState("ready");
      }).catch(() => { if (active) setState("error"); });
    });
    observer.observe(node);
    return () => { active = false; observer.disconnect(); };
  }, [id, text]);
  return <span ref={ref} className="font-picker-sample" style={{ fontFamily: state === "ready" ? textFonts[id].css || originalCss : undefined }}>{state === "ready" ? text : t(state === "error" ? "Không tải được bản xem trước." : "Đang tải bản xem trước…")}</span>;
}

export function FontPicker({ value, text, originalCss, onChange }: { value: TextFontId; text: string; originalCss?: string; onChange: (value: TextFontId) => void }) {
  const { t } = useAppLocale();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<(typeof categories)[number]["id"]>("all");
  const [recent, setRecent] = useState<TextFontId[]>([]);
  const [active, setActive] = useState(0);
  const [error, setError] = useState("");
  const [position, setPosition] = useState({ top: 0, left: 0, width: 320, maxHeight: 450 });
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const request = useRef(0);
  const change = useRef(onChange);
  useEffect(() => { change.current = onChange; }, [onChange]);
  useEffect(() => () => { request.current++; }, []);
  const id = useId();
  const previewText = text.trim().replace(/\s+/g, " ").slice(0, 70) || sample;
  const options = textFontIds.filter((key) => textFonts[key].selectable && (key === "original" || category === "all" || textFonts[key].category === category) && (!query || normalize(textFonts[key].label).includes(normalize(query))));
  const recentOptions = recent.filter((key) => options.includes(key) && key !== "original");
  const original = options.filter((key) => key === "original");
  const visible = [...original, ...recentOptions, ...options.filter((key) => key !== "original" && !recentOptions.includes(key))];
  const reposition = useCallback(() => {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(380, window.innerWidth - 24);
    const below = Math.max(0, window.innerHeight - rect.bottom - 18);
    const above = Math.max(0, rect.top - 18);
    const placeBelow = below >= 260 || below >= above;
    const height = Math.min(480, window.innerHeight - 24, placeBelow ? below : above);
    const top = placeBelow ? rect.bottom + 6 : rect.top - height - 6;
    setPosition({ left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)), top: Math.max(12, Math.min(top, window.innerHeight - height - 12)), width, maxHeight: height });
  }, []);
  useLayoutEffect(() => {
    if (!open) return;
    reposition();
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => { window.removeEventListener("resize", reposition); window.removeEventListener("scroll", reposition, true); };
  }, [open, reposition]);
  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const dismiss = (event: PointerEvent) => {
      if (!popover.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) { request.current++; setOpen(false); }
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);
  const toggle = () => {
    if (!open) {
      try {
        const saved: unknown = JSON.parse(localStorage.getItem(recentKey) ?? "[]");
        if (Array.isArray(saved)) setRecent(saved.filter(validFont).filter((key) => textFonts[key].selectable).slice(0, 5));
      } catch { setError(t("Không đọc được phông chữ dùng gần đây.")); }
    } else request.current++;
    setOpen(!open); setQuery(""); setCategory("all"); setActive(0);
  };
  const choose = async (font: TextFontId) => {
    const serial = ++request.current;
    setError("");
    try {
      if (font !== "original" && textFonts[font].selectable) {
        const faces = await document.fonts.load(`${textFonts[font].weights[0]} 16px ${textFonts[font].css}`, previewText + sample);
        if (!faces.length) throw new Error("Font face unavailable");
      }
    } catch {
      if (serial === request.current) setError(t("Không tải được phông chữ. Hãy thử lại."));
      return;
    }
    if (serial !== request.current) return;
    change.current(font);
    if (font !== "original") {
      const next = [font, ...recent.filter((item) => item !== font)].slice(0, 5);
      setRecent(next);
      try { localStorage.setItem(recentKey, JSON.stringify(next)); }
      catch { setError(t("Không lưu được phông chữ dùng gần đây.")); }
    }
    setOpen(false);
    trigger.current?.focus();
  };
  const keyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") { event.preventDefault(); request.current++; setOpen(false); trigger.current?.focus(); }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = Math.max(0, Math.min(visible.length - 1, active + (event.key === "ArrowDown" ? 1 : -1)));
      setActive(next);
      document.getElementById(`${id}-option-${next}`)?.scrollIntoView({ block: "nearest" });
    }
    if (event.key === "Enter" && visible[active]) { event.preventDefault(); void choose(visible[active]); }
  };
  return <div className="font-picker">
    <span className="font-picker-label" id={`${id}-label`}>{t("Phông chữ")}</span>
    <button ref={trigger} type="button" className="font-picker-trigger" aria-labelledby={`${id}-label ${id}-value`} aria-expanded={open} aria-haspopup="dialog" onClick={toggle}>
      <span id={`${id}-value`}>{t(textFonts[value].label)}</span><ChevronDown size={16} aria-hidden="true" />
    </button>
    <p className="text-font-preview" style={{ fontFamily: textFonts[value].css || originalCss }}>{previewText}</p>
    {error && !open && <p className="form-error" role="alert">{error}</p>}
    {open && createPortal(<div ref={popover} className="font-picker-popover" role="dialog" aria-label={t("Chọn phông chữ")} style={position}>
      <div className="font-picker-search"><Search size={16} aria-hidden="true" /><input ref={search} role="combobox" aria-label={t("Tìm phông chữ")} aria-expanded="true" aria-controls={`${id}-list`} aria-activedescendant={visible[active] ? `${id}-option-${active}` : undefined} value={query} onChange={(event) => { setQuery(event.target.value); setActive(0); }} onKeyDown={keyDown} placeholder={t("Tìm phông chữ")} /></div>
      <div className="font-picker-categories" role="group" aria-label={t("Loại phông chữ")}>{categories.map((item) => <button key={item.id} type="button" aria-pressed={category === item.id} onClick={() => { setCategory(item.id); setActive(0); search.current?.focus(); }}>{t(item.label)}</button>)}</div>
      <div className="font-picker-list" role="listbox" id={`${id}-list`} aria-label={t("Danh sách phông chữ")}>
        {visible.map((key, index) => <div key={key}>
          {index === original.length && recentOptions.length > 0 && <div className="font-picker-group">{t("Dùng gần đây")}</div>}
          {index === original.length + recentOptions.length && recentOptions.length > 0 && <div className="font-picker-group">{t("Tất cả phông chữ")}</div>}
          <button type="button" role="option" id={`${id}-option-${index}`} aria-selected={value === key} className={index === active ? "is-active" : ""} onMouseMove={() => setActive(index)} onClick={() => void choose(key)}>
            <span className="font-picker-option-name">{t(textFonts[key].label)}{value === key && <Check size={15} aria-hidden="true" />}</span>
            <FontSample id={key} text={sample} originalCss={originalCss} />
          </button>
        </div>)}
        {!visible.length && <p className="font-picker-empty">{t("Không tìm thấy phông chữ.")}</p>}
      </div>
      <button type="button" className="font-picker-reset" onClick={() => void choose("original")}>{t("Khôi phục phông của mẫu")}</button>
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>, document.body)}
  </div>;
}
