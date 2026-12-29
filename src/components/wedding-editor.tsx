"use client";


import { T } from "@/components/i18n/LocaleProvider";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Eye, Settings2 } from "lucide-react";
import { draftSchema, useDemoStorage, type WeddingDraft } from "@/lib/demo-store";
import { createInitialDraft } from "@/lib/draft";
import type { TemplateInfo } from "@/lib/catalog";
import { weddingForTemplate, type WeddingData } from "@/lib/wedding";
import { demoUrl } from "@/lib/demo-navigation";
import { defaultPresentation, presentationKey, resolveWeddingDocument, weddingPresentationSchema, type WeddingDocument } from "@/lib/wedding-document";
import type { SectionNavigator } from "./atelier/section-navigation";
import { WeddingInformationSettings } from "./editor/WeddingModuleSettings";
import { localizeDefaultHeadline } from "@/lib/i18n/default-wedding";

export function WeddingEditor({ template, initialWedding, storageId, liveDraft, onDraftChange, onNavigate, active = true, contentLocale = "vi" }: { template: TemplateInfo; initialWedding?: WeddingData; storageId?: string; liveDraft: WeddingDraft; onDraftChange: (draft: WeddingDraft) => void; onNavigate?: SectionNavigator; active?: boolean; contentLocale?: "vi" | "en" }) {
  const initial = useMemo(() => createInitialDraft(initialWedding ?? weddingForTemplate(template)), [template, initialWedding]);
  const storage = useDemoStorage(`hy:draft:${storageId ?? template.slug}`, draftSchema, initial);
  const presentation = useDemoStorage(presentationKey(storageId ?? template.slug), weddingPresentationSchema, useMemo(() => defaultPresentation(template.slug), [template.slug]));
  const wedding = initialWedding ?? weddingForTemplate(template);
  const resolved = resolveWeddingDocument(wedding, presentation.value, template.slug);
  const saveEvents = (next: WeddingDocument, preservePreviewScroll = false) => {
    if (!presentation.save(next)) return false;
    const eventsChanged = JSON.stringify(next.weddingEvents) !== JSON.stringify(resolved.weddingEvents);
    const event = next.weddingEvents?.find((item) => JSON.stringify(item) !== JSON.stringify(resolved.weddingEvents.find((old) => old.id === item.id)));
    onNavigate?.(eventsChanged ? "events" : "countdown", {
      scroll: !preservePreviewScroll,
      after: { presentation: JSON.stringify(weddingPresentationSchema.parse(next)) },
      ...(eventsChanged ? { eventId: event?.id } : { selector: "#wedding-calendar" }),
    });
    return true;
  };
  return <section className="editor-section" id="customize"><div className="editor-heading"><Settings2 size={22} /><div><h2><T text={"Viết lời mời của riêng bạn"} /></h2><p><T text={"Chỉnh sửa miễn phí. Chỉ lưu trên trình duyệt, chưa xuất bản."} /></p></div></div>
    {storage.error && <div className="form-error" role="alert">{storage.error}<button onClick={storage.reset}><T text={"Xóa bản lưu"} /></button></div>}
    <EditorForm template={template} draft={liveDraft} lastSaved={storage.value} save={storage.save} storageId={storageId} onDraftChange={onDraftChange} contentLocale={contentLocale} />
    {active && <div className="utilities-settings"><WeddingInformationSettings key={`${template.slug}:${resolved.weddingDate}:${resolved.calendarSettings.timezone}`} value={resolved} onChange={saveEvents} contentLocale={contentLocale} /></div>}
    {presentation.error && <p className="form-error" role="alert">{presentation.error}</p>}
  </section>;
}

function EditorForm({ template, draft, lastSaved, save, storageId, onDraftChange, contentLocale }: { template: TemplateInfo; draft: WeddingDraft; lastSaved: WeddingDraft; save: (data: WeddingDraft) => boolean; storageId?: string; onDraftChange: (draft: WeddingDraft) => void; contentLocale: "vi" | "en" }) {
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (JSON.stringify(draft) !== JSON.stringify(lastSaved)) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [draft, lastSaved]);
  function update<K extends keyof WeddingDraft>(key: K, value: WeddingDraft[K]) {
    onDraftChange({ ...draft, [key]: value });
    setSaved(false);
  }
  return <form className="editor-form" data-dirty={JSON.stringify(draft) !== JSON.stringify(lastSaved)} onSubmit={(event) => {
    event.preventDefault();
    event.currentTarget.dataset.saveResult = "failed";
    if (!draftSchema.safeParse(draft).success) { setError("Kiểm tra tên, ngày cưới và thông tin địa điểm. Không để trống các trường bắt buộc."); return; }
    if (save(draft)) {
      event.currentTarget.dataset.saveResult = "saved";
      setSaved(true); setError("");
    }
  }}>
    <fieldset className="information-group"><legend><T text={"Thông tin chung"} /></legend><div className="form-grid">
      <label><T text={"Tên cô dâu"} /><input required maxLength={60} autoComplete="off" value={draft.brideName} onChange={(event) => update("brideName", event.target.value)} /></label>
      <label><T text={"Tên chú rể"} /><input required maxLength={60} autoComplete="off" value={draft.groomName} onChange={(event) => update("groomName", event.target.value)} /></label>
      <label><T text={"Lời mở đầu"} /><input required maxLength={160} value={localizeDefaultHeadline(draft.headline, contentLocale, draft.customHeadline)} onChange={(event) => { setSaved(false); onDraftChange({ ...draft, headline: event.target.value, customHeadline: true }); }} /></label>
    </div></fieldset>
    {error && <p className="form-error" role="alert"><T text={error} /></p>}
    {saved && <div className="editor-buttons"><Link className="button button-outline" href={demoUrl(template.slug, { draftId: storageId, returnTo: `/editor/${storageId ?? template.slug}#customize` })}><Eye size={16} /> <T text={"Xem thiệp của bạn"} /></Link></div>}
  </form>;
}
