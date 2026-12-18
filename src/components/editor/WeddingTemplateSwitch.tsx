"use client";


import { T } from "@/components/i18n/LocaleProvider";
import { useState } from "react";
import { getTemplate, templates } from "@/lib/catalog";
import { useDemoStorage } from "@/lib/demo-store";
import { draftRecordKey, nullableWeddingDraftSchema } from "@/lib/wedding-drafts";
import { presentationKey, weddingPresentationSchema, type ResolvedWeddingDocument } from "@/lib/wedding-document";

export function TemplateSwitch({ storageId, document }: { storageId: string; document: ResolvedWeddingDocument }) {
  const record = useDemoStorage(draftRecordKey(storageId), nullableWeddingDraftSchema, null);
  const presentation = useDemoStorage(presentationKey(storageId), weddingPresentationSchema, document);
  const [error, setError] = useState("");
  return <div className="module-editor-fields"><label><T text={"Chuyển thiết kế, giữ thông tin"} /><select value={record.value?.templateSlug ?? ""} onChange={(event) => {
    const next = getTemplate(event.target.value);
    const current = record.value;
    if (!next || !current) { setError("Không đọc được bản nháp để chuyển mẫu."); return; }
    // Materialize the legacy fallback before changing the template's visual defaults.
    if (!presentation.save(document)) { setError("Không lưu được nội dung trước khi chuyển mẫu."); return; }
    if (!record.save({ ...current, templateSlug: next.slug, wedding: { ...current.wedding, theme: next.theme } })) setError("Không lưu được mẫu mới. Nội dung cũ vẫn được giữ.");
    else setError("");
  }}>{templates.map((template) => <option value={template.slug} key={template.slug}>{template.name}</option>)}</select></label><p className="form-hint"><T text={"Giữ ngày, sự kiện, ảnh, nhạc và thiết lập đã lưu. Không thay đổi bản nháp khác."} /></p>{(error || record.error || presentation.error) && <p role="alert" className="form-error">{error || record.error || presentation.error}</p>}</div>;
}
