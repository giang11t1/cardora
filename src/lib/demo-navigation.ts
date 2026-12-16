import type { TemplateSlug } from "./catalog";

export function demoUrl(slug: TemplateSlug, { draftId, returnTo, readOnly = false, autoPreview = false }: {
  draftId?: string; returnTo?: string; readOnly?: boolean; autoPreview?: boolean;
} = {}) {
  const search = new URLSearchParams();
  if (draftId) search.set("draft", draftId);
  if (readOnly) search.set("readOnly", "true");
  if (autoPreview) search.set("autoPreview", "true");
  if (returnTo) search.set("returnTo", returnTo);
  return `/demo/${slug}${search.size ? `?${search}` : ""}`;
}

export function demoReturnUrl(value: string | null | undefined, slug: TemplateSlug, draftId?: string) {
  const fallback = `/templates/${slug}`;
  if (!value || !value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u0020]/.test(value)) return fallback;
  try {
    const url = new URL(value, "https://cardora.invalid");
    const editor = `/editor/${draftId ?? slug}`;
    if (url.origin !== "https://cardora.invalid" || ![fallback, editor].includes(url.pathname)) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
