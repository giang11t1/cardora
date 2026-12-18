"use client";


import { T } from "@/components/i18n/LocaleProvider";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { getTemplate } from "@/lib/catalog";
import { useDemoStorage } from "@/lib/demo-store";
import { draftRecordKey, nullableWeddingDraftSchema } from "@/lib/wedding-drafts";
import { EditorWorkspace } from "./workspace";

const subscribe = () => () => {};
export function DraftEditorLoader({ id }: { id: string }) {
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const record = useDemoStorage(draftRecordKey(id), nullableWeddingDraftSchema, null);
  if (!hydrated) return <main className="route-state"><p role="status"><T text={"Đang mở bản nháp trên thiết bị…"} /></p></main>;
  const template = record.value && getTemplate(record.value.templateSlug);
  if (record.error || !record.value || record.value.id !== id || !template) return <main id="main-content" className="route-state"><h1><T text={"Không mở được bản nháp."} /></h1><p role="alert">{record.error || "Bản nháp không có trên thiết bị này. Bản nháp chỉ lưu trong trình duyệt đã tạo."}</p><Link className="button" href="/templates"><T text={"Chọn mẫu để tạo bản nháp mới"} /></Link></main>;
  return <EditorWorkspace key={id} template={template} initialWedding={record.value.wedding} storageId={id} />;
}
