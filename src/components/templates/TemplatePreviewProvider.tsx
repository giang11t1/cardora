"use client";

import { createContext, Suspense, useCallback, useContext, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { TemplateInfo } from "@/lib/catalog";
import { MusicRouteLifecycle } from "../wedding/music/WeddingMusicPlayer";
import { useAppLocale } from "../i18n/LocaleProvider";

const TemplatePreviewModal = dynamic(() => import("./TemplatePreviewModal").then((module) => module.TemplatePreviewModal));

const PreviewContext = createContext<((template: TemplateInfo, variant?: string) => void) | null>(null);

export function TemplatePreviewProvider({ children }: { children: React.ReactNode }) {
  const [template, setTemplate] = useState<TemplateInfo | null>(null);
  const [variant, setVariant] = useState("original");
  const trigger = useRef<HTMLElement | null>(null);
  const open = useCallback((selected: TemplateInfo, theme = "original") => {
    if (document.activeElement instanceof HTMLElement && !document.activeElement.closest(".live-preview-modal")) trigger.current = document.activeElement;
    setTemplate(selected);
    setVariant(theme);
  }, []);
  const close = useCallback(() => {
    setTemplate(null);
    requestAnimationFrame(() => { if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true }); });
  }, []);
  return <PreviewContext.Provider value={open}><Suspense fallback={null}><MusicRouteLifecycle /></Suspense>{children}{template && <TemplatePreviewModal key={template.slug} template={template} variant={variant} onClose={close} onSelect={open} />}</PreviewContext.Provider>;
}

export function useTemplatePreview() {
  const open = useContext(PreviewContext);
  if (!open) throw new Error("Template preview requires TemplatePreviewProvider.");
  return open;
}

export function TemplatePreviewTrigger({ template, children, className }: { template: TemplateInfo; children: React.ReactNode; className?: string }) {
  const open = useTemplatePreview();
  const { t } = useAppLocale();
  return <button className={className ?? "template-preview-thumbnail"} onClick={() => open(template)} aria-label={`${t("Xem trước mẫu")} ${template.name}`}>{children}</button>;
}
