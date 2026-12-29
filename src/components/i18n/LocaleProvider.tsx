"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { applicationDictionary } from "@/lib/i18n/application-dictionary";
import { editorDictionary } from "@/lib/i18n/editor-dictionary";
import { invitationDictionary } from "@/lib/i18n/invitation-dictionary";
import { invitationStatusDictionary } from "@/lib/i18n/invitation-status-dictionary";
import { homepageDictionary } from "@/lib/i18n/homepage-dictionary";
import { partnerDictionary } from "@/lib/i18n/partner-dictionary";
import { isLocale, translateText, type Locale } from "@/lib/i18n/translate";
import { LanguageFlag } from "./LanguageFlag";
import "./locale.css";

type LocaleValue = { locale: Locale; setLocale: (locale: Locale) => void; t: (source: string) => string };
const applicationTranslations = { ...applicationDictionary, ...editorDictionary, ...invitationStatusDictionary, ...homepageDictionary, ...partnerDictionary };
const viewingTranslations = { ...invitationDictionary, ...invitationStatusDictionary };
const defaultValue: LocaleValue = { locale: "vi", setLocale: () => {}, t: (source) => source };
const ApplicationLocale = createContext<LocaleValue>(defaultValue);
const ViewingLocale = createContext<LocaleValue | null>(null);
const storageKey = "cardora:application-locale";
const eventName = "cardora-app-locale";
const serverSnapshot = (): Locale => "vi";
function applicationSnapshot(): Locale {
  try {
    const stored = localStorage.getItem(storageKey);
    if (isLocale(stored)) return stored;
    const cookie = document.cookie.split("; ").find((entry) => entry.startsWith("cardora_locale="))?.split("=")[1];
    return isLocale(cookie) ? cookie : "vi";
  } catch { return "vi"; }
}
function subscribeApplication(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(eventName, callback);
  return () => { window.removeEventListener("storage", callback); window.removeEventListener(eventName, callback); };
}

export function ApplicationLocaleProvider({ children }: { children: ReactNode }) {
  const locale = useSyncExternalStore(subscribeApplication, applicationSnapshot, serverSnapshot);
  const [error, setError] = useState("");
  const setLocale = useCallback((next: Locale) => {
    try {
      localStorage.setItem(storageKey, next);
      document.cookie = `cardora_locale=${next}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
      setError("");
      window.dispatchEvent(new Event(eventName));
    } catch {
      setError(next === "en" ? "Your language preference could not be saved. Check browser storage permissions." : "Không lưu được ngôn ngữ. Hãy kiểm tra quyền lưu trữ của trình duyệt.");
    }
  }, []);
  const value = useMemo<LocaleValue>(() => ({ locale, setLocale, t: (source) => translateText(source, locale, applicationTranslations) }), [locale, setLocale]);
  useEffect(() => {
    document.documentElement.lang = locale;
    const synchronize = (frame: HTMLIFrameElement) => {
      const source = frame.getAttribute("src");
      if (source && new URL(source, window.location.href).origin !== window.location.origin) return;
      if (frame.hasAttribute("sandbox") && !frame.sandbox.contains("allow-same-origin")) return;
      if (frame.contentDocument) frame.contentWindow?.dispatchEvent(new Event(eventName));
    };
    document.querySelectorAll("iframe").forEach(synchronize);
    const loaded = (event: Event) => { if (event.target instanceof HTMLIFrameElement) synchronize(event.target); };
    document.addEventListener("load", loaded, true);
    return () => document.removeEventListener("load", loaded, true);
  }, [locale]);
  return <ApplicationLocale.Provider value={value}>{children}{error && <p className="locale-error" role="alert">{error}</p>}</ApplicationLocale.Provider>;
}

const subscribeHydration = () => () => {};
const clientHydrated = () => true;
const serverHydrated = () => false;
export function useAppLocale() {
  const value = useContext(ApplicationLocale);
  const hydrated = useSyncExternalStore(subscribeHydration, clientHydrated, serverHydrated);
  return hydrated ? value : defaultValue;
}
export function useLocale() {
  const viewing = useContext(ViewingLocale), app = useAppLocale();
  return viewing ?? app;
}
export function useInvitationLocale() {
  const viewing = useContext(ViewingLocale);
  const app = useAppLocale();
  return viewing ?? app;
}

export function InvitationLocaleProvider({ children, editor = false, bilingual = false, previewLocale, initialFromApplication = false }: { children: ReactNode; editor?: boolean; bilingual?: boolean; previewLocale?: Locale; initialFromApplication?: boolean }) {
  const app = useAppLocale();
  const [selected, setSelected] = useState<Locale>(() => initialFromApplication ? app.locale : "vi");
  const locale = !bilingual ? "vi" : previewLocale ?? (editor ? app.locale : selected);
  const value = useMemo<LocaleValue>(() => ({
    locale, setLocale: setSelected, t: (source) => translateText(source, locale, viewingTranslations),
  }), [locale]);
  return <ViewingLocale.Provider value={value}>{children}</ViewingLocale.Provider>;
}

export function T({ text }: { text: string }) { const { t } = useLocale(); return <>{t(text)}</>; }
export function InvitationLanguageSwitcher() {
  const { locale, setLocale } = useInvitationLocale();
  return <div className="locale-switcher invitation-locale-switcher" role="group" aria-label="Invitation language">
    <button type="button" lang="vi" aria-label="Vietnamese" aria-pressed={locale === "vi"} onClick={() => setLocale("vi")}><LanguageFlag locale="vi" /><span>VI</span></button>
    <button type="button" lang="en" aria-label="English" aria-pressed={locale === "en"} onClick={() => setLocale("en")}><LanguageFlag locale="en" /><span>EN</span></button>
  </div>;
}
