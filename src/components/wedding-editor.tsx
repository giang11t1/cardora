"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ChevronRight, Eye, Settings2 } from "lucide-react";
import { draftSchema, useDemoStorage, type WeddingDraft } from "@/lib/demo-store";
import { createInitialDraft } from "@/lib/draft";
import type { TemplateInfo } from "@/lib/catalog";
import { weddingForTemplate, type WeddingSection, type WeddingData } from "@/lib/wedding";
import { demoUrl } from "@/lib/demo-navigation";
import { FeatureEntitlementLabel } from "@/components/PlanEntitlementLabel";
import { defaultPresentation, presentationKey, resolveWeddingDocument, weddingPresentationSchema, type WeddingDocument } from "@/lib/wedding-document";
import type { SectionNavigator } from "./atelier/section-navigation";

const sectionLabels: Record<WeddingSection, string> = { hero: "Lời mời mở đầu", countdown: "Đếm ngược", couple: "Hai chúng mình", story: "Chuyện tình yêu", gallery: "Album ảnh", events: "Lịch trình lễ cưới", rsvp: "Xác nhận tham dự", guestbook: "Sổ lưu bút", gift: "Quà mừng cưới", closing: "Lời cảm ơn" };

export function WeddingEditor({ template, initialWedding, storageId, onDraftChange, onNavigate, onOpenUtilities }: { template: TemplateInfo; initialWedding?: WeddingData; storageId?: string; onDraftChange?: (draft: WeddingDraft) => void; onNavigate?: SectionNavigator; onOpenUtilities: () => void }) {
  const initial = useMemo(() => createInitialDraft(initialWedding ?? weddingForTemplate(template)), [template, initialWedding]);
  const storage = useDemoStorage(`hy:draft:${storageId ?? template.slug}`, draftSchema, initial);
  const presentation = useDemoStorage(presentationKey(storageId ?? template.slug), weddingPresentationSchema, useMemo(() => defaultPresentation(template.slug), [template.slug]));
  const wedding = initialWedding ?? weddingForTemplate(template);
  const resolved = resolveWeddingDocument(wedding, presentation.value, template.slug);
  const visibleResolved = wedding.gift.demo && !presentation.value.giftSettings
    ? { ...resolved, giftSettings: { ...resolved.giftSettings, enabled: false } }
    : resolved;
  const [editing, setEditing] = useState(false);
  return <section className="editor-section" id="customize"><div className="editor-heading"><Settings2 size={22} /><div><h2>Viết lời mời của riêng bạn</h2><p>Chỉnh sửa miễn phí. Chỉ lưu trên trình duyệt, chưa xuất bản.</p></div></div>
    {storage.error && <div className="form-error" role="alert">{storage.error}<button onClick={storage.reset}>Xóa bản lưu</button></div>}
    {editing ? <EditorForm template={template} initial={storage.value} save={storage.save} presentation={presentation.value} resolved={visibleResolved} defaultRsvpEnabled={wedding.rsvp.enabled} savePresentation={presentation.save} storageId={storageId} onDraftChange={onDraftChange} onNavigate={onNavigate} onOpenUtilities={onOpenUtilities} /> : <div className="editor-start"><p>Thêm tên hai bạn, ngày cưới và thông tin buổi lễ. Các mẫu đều dùng chung dữ liệu, không cần viết mã.</p><button className="button" onClick={() => setEditing(true)}>Chọn mẫu & cá nhân hóa <Settings2 size={17} /></button></div>}
  </section>;
}

function EditorForm({ template, initial, save, presentation, resolved, defaultRsvpEnabled, savePresentation, storageId, onDraftChange, onNavigate, onOpenUtilities }: { template: TemplateInfo; initial: WeddingDraft; save: (data: WeddingDraft) => boolean; presentation: WeddingDocument; resolved: ReturnType<typeof resolveWeddingDocument>; defaultRsvpEnabled: boolean; savePresentation: (data: WeddingDocument) => boolean; storageId?: string; onDraftChange?: (draft: WeddingDraft) => void; onNavigate?: SectionNavigator; onOpenUtilities: () => void }) {
  const [draft, setDraft] = useState(initial);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [lastSaved, setLastSaved] = useState(initial);
  useEffect(() => { onDraftChange?.(draft); }, [draft, onDraftChange]);
  if (JSON.stringify(initial) !== JSON.stringify(lastSaved)) {
    setDraft(JSON.stringify(draft) === JSON.stringify(lastSaved) ? initial : { ...draft, accent: initial.accent, visibleSections: initial.visibleSections, rsvpEnabled: initial.rsvpEnabled });
    setLastSaved(initial);
  }
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (JSON.stringify(draft) !== JSON.stringify(lastSaved)) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [draft, lastSaved]);
  function update<K extends keyof WeddingDraft>(key: K, value: WeddingDraft[K]) {
    setDraft((old) => ({ ...old, [key]: value }));
    setSaved(false);
  }
  function updateSection(section: WeddingSection, enabled: boolean) {
    const change = (old: WeddingDraft): WeddingDraft => ({
      ...old,
      visibleSections: enabled ? [...old.visibleSections.filter((item) => item !== section), section] : old.visibleSections.filter((item) => item !== section),
      ...(section === "rsvp" ? { rsvpEnabled: enabled } : {}),
    });
    const nextSaved = change(initial);
    const nextPresentation = section === "countdown" ? { ...presentation, calendarSettings: { ...resolved.calendarSettings, countdown: enabled } }
      : section === "gift" ? { ...presentation, giftSettings: { ...resolved.giftSettings, enabled } }
      : section === "guestbook" ? { ...presentation, liveWishes: { ...resolved.liveWishes, guestbookEnabled: enabled } }
      : null;
    if (nextPresentation && !savePresentation(nextPresentation)) { setError("Không lưu được thiết lập hiển thị. Hãy kiểm tra bộ nhớ trình duyệt."); return; }
    if (!save(nextSaved)) { setError("Không lưu được thay đổi hiển thị. Hãy kiểm tra bộ nhớ trình duyệt."); return; }
    setDraft({ ...draft, visibleSections: nextSaved.visibleSections, rsvpEnabled: nextSaved.rsvpEnabled });
    setLastSaved(nextSaved);
    setError("");
    onNavigate?.(section === "countdown" && !enabled ? "events" : section, { after: { draft: JSON.stringify(draftSchema.parse(nextSaved)), ...(nextPresentation ? { presentation: JSON.stringify(weddingPresentationSchema.parse(nextPresentation)) } : {}) }, ...(enabled ? { fallback: [] } : {}), ...(section === "hero" && enabled ? { selector: '.wedding-hero [data-text-id="hero.headline"], .saved-artwork-hero [data-text-binding="headline"]' } : {}) });
    setSaved(false);
  }
  return <form className="editor-form" data-dirty={JSON.stringify(draft) !== JSON.stringify(lastSaved)} onSubmit={(event) => {
    event.preventDefault();
    event.currentTarget.dataset.saveResult = "failed";
    if (!draftSchema.safeParse(draft).success) { setError("Kiểm tra tên, ngày cưới và thông tin địa điểm. Không để trống các trường bắt buộc."); return; }
    if (save(draft)) {
      event.currentTarget.dataset.saveResult = "saved";
      setSaved(true); setLastSaved(draft); setError("");
    }
  }}>
    <fieldset className="information-group"><legend>Thông tin chung</legend><div className="form-grid">
      <label>Tên cô dâu<input required maxLength={60} autoComplete="off" value={draft.brideName} onChange={(event) => update("brideName", event.target.value)} /></label>
      <label>Tên chú rể<input required maxLength={60} autoComplete="off" value={draft.groomName} onChange={(event) => update("groomName", event.target.value)} /></label>
      <label>Lời mở đầu<input required maxLength={160} value={draft.headline} onChange={(event) => update("headline", event.target.value)} /></label>
    </div></fieldset>
    <button type="button" className="information-utilities-link" onClick={onOpenUtilities}><span><strong>Ngày cưới & sự kiện</strong><small>Chỉnh sửa trong tab Tiện ích</small></span><ChevronRight size={18} aria-hidden="true" /></button>
    <fieldset className="information-group"><legend>Nội dung hiển thị</legend><div className="section-checkboxes">{(Object.keys(sectionLabels) as WeddingSection[]).map((section) => <label className="checkbox-label" key={section}><input type="checkbox" checked={draft.visibleSections.includes(section) && (section !== "countdown" || resolved.calendarSettings.countdown) && (section !== "gift" || resolved.giftSettings.enabled) && (section !== "guestbook" || resolved.liveWishes.guestbookEnabled) && (section !== "rsvp" || (draft.rsvpEnabled ?? defaultRsvpEnabled))} onChange={(event) => updateSection(section, event.target.checked)} /><span className="information-section-name">{sectionLabels[section]}</span>{section === "rsvp" && <FeatureEntitlementLabel feature="rsvp" decorative />}{section === "gift" && <FeatureEntitlementLabel feature="weddingGiftQr" decorative />}</label>)}</div></fieldset>
    {error && <p className="form-error" role="alert">{error}</p>}
    {saved && <div className="editor-buttons"><Link className="button button-outline" href={demoUrl(template.slug, { draftId: storageId, returnTo: `/editor/${storageId ?? template.slug}#customize` })}><Eye size={16} /> Xem thiệp của bạn</Link></div>}
  </form>;
}
