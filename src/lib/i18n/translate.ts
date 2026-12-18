export type Locale = "vi" | "en";
export const localeLanguage = (locale: Locale) => locale === "en" ? "en-US" : "vi-VN";
export function translateText(source: string, locale: Locale, dictionary: Readonly<Record<string, string>>) {
  if (locale === "vi") return source;
  const text = source.trim();
  const translated = dictionary[text];
  return translated === undefined ? source : source.replace(text, translated);
}
export function isLocale(value: unknown): value is Locale { return value === "vi" || value === "en"; }
