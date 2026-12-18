"use client";

import { createContext, useContext, useEffect, useState, type RefObject } from "react";
import { useSearchParams } from "next/navigation";
import { z } from "zod";
import { RotateCcw } from "lucide-react";
import type { TemplateInfo, TemplateSlug } from "@/lib/catalog";
import { currency } from "@/lib/catalog";
import { resolveThemeVariant, themeVariants } from "@/lib/template-themes";
import type { resolveInvitationTheme } from "@/lib/invitation-palette";
import "@/app/template-themes.css";
import { useAppLocale } from "../i18n/LocaleProvider";

const themeMessage = z.object({
  channel: z.literal("hy-theme/v1"), slug: z.string().max(40), session: z.string().min(1).max(100),
  type: z.enum(["ready", "select"]), variant: z.string().max(40),
}).strict();

export function useInvitationVariant(slug: TemplateSlug, initial?: string | null) {
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    if (window.parent === window) return;
    const session = new URLSearchParams(location.search).get("previewSession");
    if (!session) return;
    const receive = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== window.parent) return;
      const result = themeMessage.safeParse(event.data);
      if (result.success && result.data.type === "select" && result.data.slug === slug && result.data.session === session)
        setSelected(resolveThemeVariant(slug, result.data.variant).id);
    };
    window.addEventListener("message", receive);
    window.parent.postMessage({ channel: "hy-theme/v1", type: "ready", slug, session, variant: "original" }, location.origin);
    return () => window.removeEventListener("message", receive);
  }, [slug]);
  return resolveThemeVariant(slug, selected ?? initial).id;
}

export function useVariantFrame(frame: RefObject<HTMLIFrameElement | null>, slug: TemplateSlug, variant: string, session: string) {
  useEffect(() => {
    const send = () => frame.current?.contentWindow?.postMessage({
      channel: "hy-theme/v1", type: "select", slug, session, variant: resolveThemeVariant(slug, variant).id,
    }, location.origin);
    const receive = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow) return;
      const parsed = themeMessage.safeParse(event.data);
      if (parsed.success && parsed.data.type === "ready" && parsed.data.slug === slug && parsed.data.session === session) send();
    };
    window.addEventListener("message", receive);
    send();
    return () => window.removeEventListener("message", receive);
  }, [frame, slug, variant, session]);
}

const ThemeContext = createContext("original");
export function DetailThemeProvider({ template, children }: { template: TemplateInfo; children: React.ReactNode }) {
  const search = useSearchParams();
  return <ThemeContext.Provider value={resolveThemeVariant(template.slug, search.get("theme")).id}>{children}</ThemeContext.Provider>;
}
export const useDetailVariant = () => useContext(ThemeContext);

export function DetailPrice({ price }: { price: number }) {
  const { locale } = useAppLocale();
  return <>{currency(price, locale)}</>;
}

export function ThemeSwatches({ template, value, onChange, detail = false, resolved, onColorChange }: {
  template: TemplateInfo; value: string; onChange: (value: string) => void; detail?: boolean;
  resolved?: ReturnType<typeof resolveInvitationTheme>; onColorChange?: (color: string) => void;
}) {
  const { t } = useAppLocale();
  const variants = themeVariants(template);
  const swatches = <div className={detail ? "detail-palette" : "color-swatches"} role="group" aria-label={`${t("Màu thiệp")} ${template.name}`}>
    {variants.map((variant) => <button key={variant.id} type="button" className="theme-swatch" title={t(variant.name)}
      aria-label={t(variant.name)} aria-pressed={!resolved?.custom && variant.id === value} onClick={(event) => {
        event.preventDefault(); event.stopPropagation(); onChange(variant.id);
      }}><span style={{ backgroundColor: variant.swatch }} /></button>)}
    {detail && !resolved && <span className="theme-variant-name" aria-live="polite">{t(resolveThemeVariant(template.slug, value).name)}</span>}
  </div>;
  if (!resolved) return swatches;
  return <EditorThemePalette resolved={resolved} onColorChange={onColorChange} onReset={() => onChange("original")}>{swatches}</EditorThemePalette>;
}

function EditorThemePalette({ resolved, onColorChange, onReset, children }: {
  resolved: ReturnType<typeof resolveInvitationTheme>; onColorChange?: (color: string) => void; onReset: () => void; children: React.ReactNode;
}) {
  const { t } = useAppLocale();
  const [hex, setHex] = useState(resolved.tokens.primary.toUpperCase());
  const [lastPrimary, setLastPrimary] = useState(resolved.tokens.primary);
  const [invalid, setInvalid] = useState(false);
  if (lastPrimary !== resolved.tokens.primary) {
    setLastPrimary(resolved.tokens.primary);
    setHex(resolved.tokens.primary.toUpperCase());
    setInvalid(false);
  }
  return <section className="editor-theme-palette" aria-labelledby="editor-theme-heading">
    <h3 id="editor-theme-heading">{t("Màu chủ đạo của thiệp")}</h3>
    <div className="editor-palette-row">
      {children}
      <span className="resolved-palette-name" aria-live="polite">{t(resolved.name)}</span>
    </div>
    <div className="editor-custom-color">
      <label htmlFor="editor-theme-color">{t("Màu tùy chỉnh")}</label>
      <div className="editor-custom-color-inputs">
        <input id="editor-theme-color" type="color" aria-label={t("Chọn màu tùy chỉnh")} value={resolved.tokens.primary} onChange={(event) => onColorChange?.(event.target.value)} />
        <input type="text" aria-label={t("Mã màu HEX")} aria-invalid={invalid} aria-describedby={invalid ? "editor-theme-hex-error" : undefined} value={hex} maxLength={7} spellCheck={false} onChange={(event) => {
          const value = event.target.value.toUpperCase();
          setHex(value); setInvalid(false);
          if (/^#[0-9A-F]{6}$/.test(value)) onColorChange?.(value.toLowerCase());
        }} onBlur={() => {
          if (!/^#[0-9A-F]{6}$/.test(hex)) setInvalid(true);
        }} />
      </div>
      {invalid && <span id="editor-theme-hex-error" className="form-error" role="alert">{t("Nhập mã màu gồm # và 6 ký tự HEX.")}</span>}
    </div>
    <button type="button" className="editor-theme-reset" onClick={() => {
      if (!resolved.custom && resolved.variant === "original") setHex(resolved.tokens.primary.toUpperCase());
      setInvalid(false);
      onReset();
    }}><RotateCcw size={15} aria-hidden="true" /> {t("Khôi phục màu ban đầu")}</button>
  </section>;
}
export function DetailThemeSwatches({ template }: { template: TemplateInfo }) {
  const value = useDetailVariant();
  return <ThemeSwatches template={template} value={value} detail onChange={(variant) => {
    const url = new URL(location.href);
    if (variant === "original") url.searchParams.delete("theme");
    else url.searchParams.set("theme", variant);
    window.history.pushState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }} />;
}
