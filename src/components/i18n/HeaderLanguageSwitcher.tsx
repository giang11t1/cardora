"use client";

import { Check, ChevronDown, Globe2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAppLocale } from "./LocaleProvider";
import type { Locale } from "@/lib/i18n/translate";
import { LanguageFlag } from "./LanguageFlag";

const languages: { locale: Locale; label: string; flag: string }[] = [
  { locale: "vi", label: "Tiếng Việt", flag: "🇻🇳" },
  { locale: "en", label: "English", flag: "🇬🇧" },
];

export function HeaderLanguageSwitcher({ editor = false }: { editor?: boolean }) {
  const { locale, setLocale } = useAppLocale();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape, true);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape, true); };
  }, [open]);

  return <div ref={root} className={`header-language${editor ? " editor-language" : ""}`} role="group" aria-label="Application language">
    <button ref={trigger} type="button" className="header-language-trigger" aria-label={locale === "vi" ? "Ngôn ngữ: Tiếng Việt" : "Language: English"} aria-expanded={open} onClick={() => setOpen(!open)}>
      {editor ? <LanguageFlag locale={locale} /> : <Globe2 size={16} aria-hidden="true" />}<span aria-hidden="true">{locale.toUpperCase()}</span><ChevronDown size={14} aria-hidden="true" className="header-language-chevron" />
    </button>
    {open && <div className="header-language-panel">
      {languages.map((language) => <button key={language.locale} type="button" lang={language.locale} aria-pressed={locale === language.locale} onClick={() => { setLocale(language.locale); setOpen(false); trigger.current?.focus(); }}>
        {editor ? <LanguageFlag locale={language.locale} /> : <span aria-hidden="true" className="header-language-flag">{language.flag}</span>}<span>{language.label}</span>{locale === language.locale && <Check size={16} aria-hidden="true" />}
      </button>)}
    </div>}
  </div>;
}
