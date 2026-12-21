"use client";


import { T } from "@/components/i18n/LocaleProvider";
import { useState } from "react";
import { FeatureEntitlementLabel } from "@/components/PlanEntitlementLabel";
import { draftSchema, type WeddingDraft } from "@/lib/wedding-draft-schema";
import { weddingPresentationSchema, type ResolvedWeddingDocument, type WeddingDocument } from "@/lib/wedding-document";
import type { WeddingSection } from "@/lib/wedding";
import type { SectionNavigator } from "../atelier/section-navigation";

const sectionLabels: Record<WeddingSection, string> = { hero: "Lời mời mở đầu", countdown: "Đếm ngược", couple: "Hai chúng mình", story: "Chuyện tình yêu", gallery: "Album ảnh", events: "Lịch trình lễ cưới", rsvp: "Xác nhận tham dự", guestbook: "Sổ lưu bút", gift: "Quà mừng cưới", closing: "Lời cảm ơn" };

export function ContentVisibilitySettings({ draft, lastSaved, save, presentation, resolved, defaultRsvpEnabled, defaultCeremonySelectionEnabled, savePresentation, onDraftChange, onNavigate }: {
  draft: WeddingDraft; lastSaved: WeddingDraft; save: (data: WeddingDraft) => boolean;
  presentation: WeddingDocument; resolved: ResolvedWeddingDocument; defaultRsvpEnabled: boolean; defaultCeremonySelectionEnabled: boolean;
  savePresentation: (data: WeddingDocument) => boolean; onDraftChange?: (draft: WeddingDraft) => void; onNavigate: SectionNavigator;
}) {
  const [error, setError] = useState("");
  function updateSection(section: WeddingSection, enabled: boolean) {
    const change = (old: WeddingDraft): WeddingDraft => ({
      ...old,
      visibleSections: enabled ? [...old.visibleSections.filter((item) => item !== section), section] : old.visibleSections.filter((item) => item !== section),
      ...(section === "rsvp" ? { rsvpEnabled: enabled } : {}),
    });
    const nextSaved = change(lastSaved);
    const nextPresentation = section === "countdown" ? { ...presentation, calendarSettings: { ...resolved.calendarSettings, countdown: enabled } }
      : section === "gift" ? { ...presentation, giftSettings: { ...resolved.giftSettings, enabled } }
      : section === "guestbook" ? { ...presentation, liveWishes: { ...resolved.liveWishes, guestbookEnabled: enabled } }
      : null;
    if (nextPresentation && !savePresentation(nextPresentation)) { setError("Không lưu được thiết lập hiển thị. Hãy kiểm tra bộ nhớ trình duyệt."); return; }
    if (!save(nextSaved)) { setError("Không lưu được thay đổi hiển thị. Hãy kiểm tra bộ nhớ trình duyệt."); return; }
    onDraftChange?.(change(draft));
    setError("");
    onNavigate(section === "countdown" && !enabled ? "events" : section, { after: { draft: JSON.stringify(draftSchema.parse(nextSaved)), ...(nextPresentation ? { presentation: JSON.stringify(weddingPresentationSchema.parse(nextPresentation)) } : {}) }, ...(enabled ? { fallback: [] } : {}), ...(section === "hero" && enabled ? { selector: '.wedding-hero [data-text-id="hero.headline"], .saved-artwork-hero [data-text-binding="headline"]' } : {}) });
  }
  return <fieldset className="utilities-group content-visibility-settings"><legend><T text={"Nội dung hiển thị"} /></legend>
    <div className="section-checkboxes">{(Object.keys(sectionLabels) as WeddingSection[]).map((section) => <label className="checkbox-label" key={section}><input type="checkbox" checked={draft.visibleSections.includes(section) && (section !== "countdown" || resolved.calendarSettings.countdown) && (section !== "gift" || resolved.giftSettings.enabled) && (section !== "guestbook" || resolved.liveWishes.guestbookEnabled) && (section !== "rsvp" || (draft.rsvpEnabled ?? defaultRsvpEnabled))} onChange={(event) => updateSection(section, event.target.checked)} /><span className="information-section-name"><T text={sectionLabels[section]} /></span>{section === "rsvp" && <FeatureEntitlementLabel feature="rsvp" decorative />}{section === "gift" && <FeatureEntitlementLabel feature="weddingGiftQr" decorative />}</label>)}</div>
    <label className="checkbox-label"><input type="checkbox" checked={presentation.rsvpCeremonySelectionEnabled ?? defaultCeremonySelectionEnabled} onChange={(event) => {
      const next = { ...presentation, rsvpCeremonySelectionEnabled: event.target.checked };
      if (!savePresentation(next)) { setError("Không lưu được thiết lập hiển thị. Hãy kiểm tra bộ nhớ trình duyệt."); return; }
      setError("");
      onNavigate("rsvp", { after: { presentation: JSON.stringify(weddingPresentationSchema.parse(next)) } });
    }} /><span className="information-section-name"><T text="Cho khách chọn buổi lễ tham dự" /></span></label>
    {error && <p className="form-error" role="alert"><T text={error} /></p>}
  </fieldset>;
}
