import type { Locale } from "@/lib/i18n/translate";

export function LanguageFlag({ locale }: { locale: Locale }) {
  return locale === "vi"
    ? <svg className="language-flag" viewBox="0 0 30 20" aria-hidden="true" focusable="false">
        <path fill="#da251d" d="M0 0h30v20H0z" />
        <path fill="#ff0" d="m15 4 1.35 4.15h4.36l-3.53 2.56 1.35 4.15L15 12.3l-3.53 2.56 1.35-4.15-3.53-2.56h4.36z" />
      </svg>
    : <svg className="language-flag" viewBox="0 0 60 30" aria-hidden="true" focusable="false">
        <path fill="#012169" d="M0 0h60v30H0z" />
        <path stroke="#fff" strokeWidth="6" d="M0 0l60 30M60 0 0 30" />
        <path fill="#c8102e" d="M0 0 26 13h4L4 0zM60 0 34 13v2L60 2zM0 30l26-13v-2L0 28zM60 30 34 17h-4l26 13z" />
        <path fill="#fff" d="M25 0h10v30H25zM0 10h60v10H0z" />
        <path fill="#c8102e" d="M27 0h6v30h-6zM0 12h60v6H0z" />
      </svg>;
}
