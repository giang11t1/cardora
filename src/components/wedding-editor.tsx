"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, Settings2 } from "lucide-react";
import { draftSchema, useDemoStorage, type WeddingDraft } from "@/lib/demo-store";
import { createInitialDraft } from "@/lib/draft";
import type { TemplateInfo } from "@/lib/catalog";
import { weddingForTemplate, type WeddingData } from "@/lib/wedding";
import { demoUrl } from "@/lib/demo-navigation";
import { defaultPresentation, presentationKey, resolveWeddingDocument, weddingPresentationSchema, type WeddingDocument } from "@/lib/wedding-document";
import type { SectionNavigator } from "./atelier/section-navigation";
import { WeddingInformationSettings } from "./editor/WeddingModuleSettings";

export function WeddingEditor({ template, initialWedding, storageId, liveDraft, onDraftChange, onNavigate, active = true }: { template: TemplateInfo; initialWedding?: WeddingData; storageId?: string; liveDraft: WeddingDraft; onDraftChange: (draft: WeddingDraft) => void; onNavigate?: SectionNavigator; active?: boolean }) {
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!active) return;
    const section = root.current;
    const app = section?.closest<HTMLElement>(".editor-app");
    const panel = section?.closest<HTMLElement>(".editor-panel-content");
    if (!section || !app || !panel) return;
    let frame = 0;
    const revealInput = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!window.matchMedia("(max-width: 767px)").matches) return;
        app.style.setProperty("--information-viewport-height", `${window.visualViewport?.height ?? window.innerHeight}px`);
        const input = document.activeElement;
        if (!(input instanceof HTMLElement) || !section.contains(input) || !input.matches("input, textarea, select")) return;
        const bounds = input.getBoundingClientRect();
        const viewport = panel.getBoundingClientRect();
        if (bounds.bottom > viewport.bottom - 16) panel.scrollTop += bounds.bottom - viewport.bottom + 16;
        else if (bounds.top < viewport.top + 16) panel.scrollTop -= viewport.top + 16 - bounds.top;
      });
    };
    section.addEventListener("focusin", revealInput);
    window.visualViewport?.addEventListener("resize", revealInput);
    return () => {
      cancelAnimationFrame(frame);
      section.removeEventListener("focusin", revealInput);
      window.visualViewport?.removeEventListener("resize", revealInput);
      app.style.removeProperty("--information-viewport-height");
    };
  }, [active]);
  const initial = useMemo(() => createInitialDraft(initialWedding ?? weddingForTemplate(template)), [template, initialWedding]);
  const storage = useDemoStorage(`hy:draft:${storageId ?? template.slug}`, draftSchema, initial);
  const presentation = useDemoStorage(presentationKey(storageId ?? template.slug), weddingPresentationSchema, useMemo(() => defaultPresentation(template.slug), [template.slug]));
  const wedding = initialWedding ?? weddingForTemplate(template);
  const resolved = resolveWeddingDocument(wedding, presentation.value, template.slug);
  const saveEvents = (next: WeddingDocument) => {
    if (!presentation.save(next)) return false;
    const eventsChanged = JSON.stringify(next.weddingEvents) !== JSON.stringify(resolved.weddingEvents);
    const event = next.weddingEvents?.find((item) => JSON.stringify(item) !== JSON.stringify(resolved.weddingEvents.find((old) => old.id === item.id)));
    onNavigate?.(eventsChanged ? "events" : "countdown", {
      after: { presentation: JSON.stringify(weddingPresentationSchema.parse(next)) },
      ...(eventsChanged ? { eventId: event?.id } : { selector: "#wedding-calendar" }),
    });
    return true;
  };
  return <section ref={root} className="editor-section" id="customize"><div className="editor-heading"><Settings2 size={22} /><div><h2>Viết lời mời của riêng bạn</h2><p>Chỉnh sửa miễn phí. Chỉ lưu trên trình duyệt, chưa xuất bản.</p></div></div>
    {storage.error && <div className="form-error" role="alert">{storage.error}<button onClick={storage.reset}>Xóa bản lưu</button></div>}
    <EditorForm template={template} draft={liveDraft} lastSaved={storage.value} save={storage.save} storageId={storageId} onDraftChange={onDraftChange} />
    {active && <div className="utilities-settings"><WeddingInformationSettings key={`${template.slug}:${resolved.weddingDate}:${resolved.calendarSettings.timezone}`} value={resolved} onChange={saveEvents} /></div>}
    {presentation.error && <p className="form-error" role="alert">{presentation.error}</p>}
  </section>;
}

function EditorForm({ template, draft, lastSaved, save, storageId, onDraftChange }: { template: TemplateInfo; draft: WeddingDraft; lastSaved: WeddingDraft; save: (data: WeddingDraft) => boolean; storageId?: string; onDraftChange: (draft: WeddingDraft) => void }) {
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
    <fieldset className="information-group"><legend>Thông tin chung</legend><div className="form-grid">
      <label>Tên cô dâu<input required maxLength={60} autoComplete="off" value={draft.brideName} onChange={(event) => update("brideName", event.target.value)} /></label>
      <label>Tên chú rể<input required maxLength={60} autoComplete="off" value={draft.groomName} onChange={(event) => update("groomName", event.target.value)} /></label>
      <label>Lời mở đầu<input required maxLength={160} value={draft.headline} onChange={(event) => update("headline", event.target.value)} /></label>
    </div></fieldset>
    {error && <p className="form-error" role="alert">{error}</p>}
    {saved && <div className="editor-buttons"><Link className="button button-outline" href={demoUrl(template.slug, { draftId: storageId, returnTo: `/editor/${storageId ?? template.slug}#customize` })}><Eye size={16} /> Xem thiệp của bạn</Link></div>}
  </form>;
}
