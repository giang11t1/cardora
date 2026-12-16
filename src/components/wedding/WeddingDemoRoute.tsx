"use client";

import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import type { TemplateInfo } from "@/lib/catalog";
import type { WeddingData } from "@/lib/wedding";
import { useDemoStorage } from "@/lib/demo-store";
import { draftRecordKey, isDraftId, nullableWeddingDraftSchema } from "@/lib/wedding-drafts";
import { WeddingExperience } from "./experience";

const subscribe = () => () => {};
export function WeddingDemoRoute({ template, wedding }: { template: TemplateInfo; wedding: WeddingData }) {
  const search = useSearchParams();
  const embed = search.get("embed") === "true";
  const returnTo = search.get("returnTo");
  const editorPreview = search.get("editorPreview") === "true";
  const autoPreview = !embed && search.get("autoPreview") === "true";
  const draftId = embed ? null : search.get("draft");
  if (draftId) return <DraftDemo template={template} id={draftId} autoPreview={autoPreview} returnTo={returnTo} editorPreview={editorPreview} />;
  return <WeddingExperience key={`${template.slug}:${embed}:${autoPreview}:${editorPreview}`} template={template} wedding={wedding} themeVariant={search.get("theme")} embed={embed} detailPreview={embed && search.get("cinematic") === "true"} readOnly={search.get("readOnly") === "true"} autoPreview={autoPreview} returnTo={returnTo} editorPreview={editorPreview} freshEditor={(editorPreview || autoPreview) && search.get("freshEditor") === "true"} previewSession={search.get("previewSession")} />;
}

function DraftDemo({ template, id, autoPreview, returnTo, editorPreview }: { template: TemplateInfo; id: string; autoPreview: boolean; returnTo: string | null; editorPreview: boolean }) {
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const record = useDemoStorage(draftRecordKey(id), nullableWeddingDraftSchema, null);
  if (!hydrated) return <p role="status">Đang mở bản nháp trên thiết bị…</p>;
  if (!isDraftId(id) || record.error || !record.value || record.value.id !== id || record.value.templateSlug !== template.slug) return <main className="route-state"><h1>Không mở được bản nháp.</h1><p role="alert">{record.error || "Bản nháp không có trên thiết bị này hoặc không thuộc mẫu đã chọn."}</p><Link className="button" href="/templates">Về bộ sưu tập</Link></main>;
  return <WeddingExperience key={`${id}:${autoPreview}:${editorPreview}`} template={template} wedding={record.value.wedding} storageId={id} autoPreview={autoPreview} returnTo={returnTo} editorPreview={editorPreview} />;
}
