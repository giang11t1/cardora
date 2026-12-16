"use client";

import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { TemplateInfo } from "@/lib/catalog";
import type { WeddingData } from "@/lib/wedding";
import { useDemoStorage } from "@/lib/demo-store";
import { defaultPresentation, presentationKey, weddingPresentationSchema } from "@/lib/wedding-document";
import { resolveThemeVariant } from "@/lib/template-themes";

function subscribe(callback: () => void) {
  window.addEventListener("hy-studio-storage", callback);
  window.addEventListener("storage", callback);
  return () => { window.removeEventListener("hy-studio-storage", callback); window.removeEventListener("storage", callback); };
}
const serverSnapshot = () => "pending";
export function useVariantPresentation(template: TemplateInfo, wedding: WeddingData, id: string, seed: boolean) {
  const initial = useMemo(() => wedding.presentation ?? defaultPresentation(template.slug), [wedding.presentation, template.slug]);
  const storage = useDemoStorage(presentationKey(id), weddingPresentationSchema, initial);
  const attempted = useRef(false);
  const { save } = storage;
  const snapshot = useCallback(() => {
    try {
      return [presentationKey(id), `hy:draft:${id}`, `hy:artwork:${id}:v1`, `hy:wedding-draft:${id}:v1`,
        `hy:invitation-images:${id}:v1`, `hy:project-name:${id}:v1`].some((key) => localStorage.getItem(key) !== null) ? "existing" : "new";
    } catch { return "unavailable"; }
  }, [id]);
  const eligibility = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  useEffect(() => {
    if (!seed || eligibility !== "new" || wedding.presentation || attempted.current) return;
    attempted.current = true;
    const variant = resolveThemeVariant(template.slug, new URLSearchParams(location.search).get("theme"));
    if (variant.id === "original") return;
    // A catalog choice initializes a new draft, never an existing personalized one.
    save({ ...initial, themeVariant: variant.id });
  }, [seed, template.slug, eligibility, wedding.presentation, initial, save]);
  return { ...storage, initial, error: storage.error || (eligibility === "unavailable" ? "Không đọc được bản nháp. Hãy bật lưu trữ trước khi chọn màu." : "") };
}
