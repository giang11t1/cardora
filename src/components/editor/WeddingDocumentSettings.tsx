"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { ChevronRight, MessageCircleHeart, Repeat2, RotateCcw, Sparkles, Stars } from "lucide-react";
import type { TemplateInfo } from "@/lib/catalog";
import { useDemoStorage } from "@/lib/demo-store";
import { defaultPresentation, presentationKey, resolveWeddingDocument, weddingPresentationSchema, type WeddingDocument } from "@/lib/wedding-document";
import { weddingForTemplate, type WeddingData } from "@/lib/wedding";
import { weddingSections } from "@/lib/wedding-modules";
import { templateAnimationProfiles } from "@/config/template-animation-profiles";
import { WeddingEffectsSettings } from "./WeddingEffectsSettings";
import { MusicSettings } from "./MusicSettings";
import { EventSettings, GallerySettingsPanel, SectionOrderSettings } from "./WeddingModuleSettings";
import { TemplateSwitch } from "./WeddingTemplateSwitch";
import { GiftSettings } from "./GiftSettings";
import { FallingEffectsSettings } from "./FallingEffectsSettings";
import { SectionEffectsSettings } from "./SectionEffectsSettings";
import { animationFrames, animationSchema, type AnimationSettings, type FallingEffects, type WeddingEffects } from "@/config/animation-presets";
import { previewWorkspace, scrollPreviewTarget } from "../atelier/continuous-preview";
import { useSectionNavigation, type SectionNavigator } from "../atelier/section-navigation";
import { LiveWishesSettings } from "./LiveWishesSettings";
import { createInitialDraft } from "@/lib/draft";
import { draftSchema } from "@/lib/wedding-draft-schema";
import { FeatureEntitlementLabel } from "@/components/PlanEntitlementLabel";

const subscribe = () => () => {};
export type DocumentTab = "animation" | "music" | "events" | "gallery" | "gift" | "wishes";
export function WeddingDocumentSettings({ template, storageId, initialWedding, activeTab, previewFrame, onReplay, canChangeRsvp, onNavigate, onSelectImage, active = true }: { template: TemplateInfo; storageId?: string; initialWedding?: WeddingData; activeTab?: DocumentTab; previewFrame?: RefObject<HTMLIFrameElement | null>; onReplay?: () => void; canChangeRsvp?: () => boolean; onNavigate?: SectionNavigator; onSelectImage?: (id: string) => void; active?: boolean }) {
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const id = storageId ?? template.slug;
  const defaults = useMemo(() => defaultPresentation(template.slug), [template.slug]);
  const document = useDemoStorage(presentationKey(id), weddingPresentationSchema, defaults);
  const draft = useDemoStorage(`hy:draft:${id}`, draftSchema, createInitialDraft(initialWedding ?? weddingForTemplate(template)));
  const [section, setSection] = useState("hero");
  const [internalTab, setTab] = useState<DocumentTab>("animation");
  const [effectCategory, setEffectCategory] = useState<"entrance" | "continuous" | "falling" | "wishes" | null>(null);
  const [selectedPreset, setSelectedPreset] = useState<number | null>(null);
  const [scope, setScope] = useState<"section" | "all">("section");
  const [effectHistory, setEffectHistory] = useState<{ undo: (FallingEffects | undefined)[]; redo: (FallingEffects | undefined)[] }>({ undo: [], redo: [] });
  const tab = activeTab ?? internalTab;
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const internalFrame = useRef<HTMLIFrameElement>(null);
  const frame = previewFrame ?? internalFrame;
  const localNavigation = useSectionNavigation(frame);
  const navigateSection = onNavigate ?? localNavigation;
  const settingsRoot = useRef<HTMLElement>(null);
  const previewAnimation = useRef<Animation | null>(null);
  useEffect(() => {
    const currentFrame = frame.current;
    return () => { currentFrame?.contentWindow?.dispatchEvent(new Event("hy-wishes-preview-stop")); };
  }, [frame, tab, effectCategory, active]);
  useEffect(() => {
    const showCategories = () => {
      setEffectCategory(null);
      settingsRoot.current?.closest<HTMLElement>(".editor-panel-content")?.scrollTo({ top: 0 });
    };
    window.addEventListener("hy-effects-navigation", showCategories);
    return () => { window.removeEventListener("hy-effects-navigation", showCategories); previewAnimation.current?.cancel(); };
  }, []);
  const navigateEffects = (category: typeof effectCategory) => {
    setEffectCategory(category);
    const root = settingsRoot.current;
    root?.closest<HTMLElement>(".editor-panel-content")?.scrollTo({ top: 0 });
    root?.querySelector<HTMLElement>(".document-settings-grid > aside")?.scrollTo({ top: 0 });
  };
  const animateEffect = (value: AnimationSettings, targetSection = section) => {
    previewAnimation.current?.cancel();
    const child = frame.current?.contentWindow;
    const target = child?.document.querySelector<HTMLElement>(`[data-effect-section="${targetSection}"] > .wedding-animated`);
    if (!target || !value.enabled || child?.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const { from, to } = animationFrames(value);
    const asFrame = (frame: Partial<typeof to>): Keyframe => ({
      opacity: frame.opacity, filter: frame.filter, clipPath: frame.clipPath,
      transform: `translate(${frame.x ?? 0}px, ${frame.y ?? 0}px) scale(${frame.scale ?? 1}) rotate(${frame.rotate ?? 0}deg) rotateY(${frame.rotateY ?? 0}deg)`,
    });
    previewAnimation.current = target.animate([asFrame(from), asFrame(to)], { duration: value.duration * 1000, delay: value.delay * 1000, easing: "ease-out" });
  };
  const previewEffect = (value: AnimationSettings) => {
    const changedContinuous = effectCategory === "continuous" && JSON.stringify(value) !== JSON.stringify(continuous);
    navigateSection(section, { ...(changedContinuous ? { after: afterPresentation() } : {}), onReady: () => animateEffect(value) });
  };
  const replay = () => { if (onReplay) onReplay(); else setRevision((value) => value + 1); };
  const previewWishes = () => {
    const child = frame.current?.contentWindow;
    if (!child) { setError("Bản xem trước chưa sẵn sàng."); return; }
    child.dispatchEvent(new Event("hy-wishes-preview-start"));
    setError("");
  };
  const resolved = resolveWeddingDocument(initialWedding ?? weddingForTemplate(template), document.value, template.slug);
  const effectiveCountdown = draft.value.visibleSections.includes("countdown") && resolved.calendarSettings.countdown;
  const effectiveGift = draft.value.visibleSections.includes("gift") && !((initialWedding ?? weddingForTemplate(template)).gift.demo && !document.value.giftSettings) && resolved.giftSettings.enabled;
  const effectiveGuestbook = draft.value.visibleSections.includes("guestbook") && resolved.liveWishes.guestbookEnabled;
  const save = (next: WeddingDocument) => {
    const parsed = weddingPresentationSchema.safeParse(next);
    if (!parsed.success) { setError(parsed.error.issues[0].message); return false; }
    if (parsed.data.galleryImages && parsed.data.galleryImages.length > parsed.data.galleryLimit) { setError("Số ảnh vượt giới hạn ảnh theo gói."); return false; }
    setError(""); return document.save(parsed.data);
  };
  const afterPresentation = () => ({ presentation: localStorage.getItem(presentationKey(id)) ?? "" });
  const afterDraft = () => ({ draft: localStorage.getItem(`hy:draft:${id}`) ?? JSON.stringify(draft.value) });
  const syncSection = (section: "countdown" | "gift" | "guestbook", enabled: boolean) => {
    if (draft.value.visibleSections.includes(section) === enabled) return true;
    const remaining = draft.value.visibleSections.filter((item) => item !== section);
    if (draft.save({ ...draft.value, visibleSections: enabled ? [...remaining, section] : remaining })) return true;
    setError("Không thể lưu thiết lập hiển thị. Hãy kiểm tra bộ nhớ và thử lại.");
    return false;
  };
  const saveEvents = (next: WeddingDocument) => {
    if (!save(next)) return false;
    const countdownChanged = next.calendarSettings.countdown !== effectiveCountdown;
    if (countdownChanged && !syncSection("countdown", next.calendarSettings.countdown)) return false;
    const after = { ...afterPresentation(), ...(countdownChanged ? afterDraft() : {}) };
    const event = next.weddingEvents?.find((item) => JSON.stringify(item) !== JSON.stringify(resolved.weddingEvents.find((old) => old.id === item.id)));
    if (JSON.stringify(next.weddingEvents) !== JSON.stringify(resolved.weddingEvents)) {
      navigateSection("events", { after, eventId: event?.id });
    } else if (JSON.stringify(next.venueSettings) !== JSON.stringify(resolved.venueSettings)) {
      navigateSection("events", { after, selector: next.venueSettings?.embed ? ".venue-map" : undefined });
    } else {
      navigateSection("countdown", { after, selector: next.calendarSettings?.countdown && countdownChanged ? ".wedding-countdown" : "#wedding-calendar" });
    }
    return true;
  };
  const saveGift = (giftSettings: typeof resolved.giftSettings) => {
    const displayedEnabled = effectiveGift;
    if (!save({ ...document.value, giftSettings })) return false;
    const visibilityChanged = giftSettings.enabled !== displayedEnabled;
    if (visibilityChanged && !syncSection("gift", giftSettings.enabled)) return false;
    if (giftSettings.enabled !== displayedEnabled || giftSettings.animation !== resolved.giftSettings.animation ||
      giftSettings.recipients.bride.enabled !== resolved.giftSettings.recipients.bride.enabled ||
      giftSettings.recipients.groom.enabled !== resolved.giftSettings.recipients.groom.enabled) {
      navigateSection("gift", { after: { ...afterPresentation(), ...(visibilityChanged ? afterDraft() : {}) }, fallback: ["guestbook", "rsvp", "closing", "events", "hero"] });
    }
    return true;
  };
  const saveRsvp = (enabled: boolean) => {
    if (canChangeRsvp && !canChangeRsvp()) {
      setError("Hãy lưu thông tin đang chỉnh sửa trước khi thay đổi xác nhận tham dự.");
      return;
    }
    const remaining = draft.value.visibleSections.filter((section) => section !== "rsvp");
    const visibleSections = enabled ? [...remaining, "rsvp" as const] : remaining;
    if (!draft.save({ ...draft.value, rsvpEnabled: enabled, visibleSections })) {
      setError("Không thể lưu thiết lập xác nhận tham dự. Hãy kiểm tra bộ nhớ và thử lại.");
      return;
    }
    setError("");
    navigateSection("rsvp", { after: afterDraft(), fallback: ["guestbook", "gift", "closing", "events", "hero"] });
  };
  const changeFalling = (effects: WeddingEffects) => {
    if (JSON.stringify(effects) === JSON.stringify(document.value.effects)) return;
    if (save({ ...document.value, effects })) {
      setEffectHistory((history) => ({ undo: [...history.undo.slice(-49), document.value.effects.falling], redo: [] }));
      navigateSection("hero");
    }
  };
  const moveFallingHistory = (direction: "undo" | "redo") => {
    if (!effectHistory[direction].length) return;
    const previous = effectHistory[direction].at(-1);
    if (!save({ ...document.value, effects: { ...document.value.effects, falling: previous } })) return;
    setEffectHistory((history) => direction === "undo" ? { undo: history.undo.slice(0, -1), redo: [...history.redo, document.value.effects.falling] } : { undo: [...history.undo, document.value.effects.falling], redo: history.redo.slice(0, -1) });
  };
  const replayCalendar = () => {
    const child = frame.current?.contentWindow;
    const calendar = child?.document.getElementById("wedding-calendar");
    if (!child || !calendar) { setError("Bản xem trước chưa sẵn sàng hoặc phần lịch đang ẩn. Hãy bật phần Lịch & đếm ngược rồi thử lại."); return; }
    child.dispatchEvent(new Event("hy-animation-restart"));
    if (frame.current && previewWorkspace(frame.current)) scrollPreviewTarget(frame.current, calendar);
    else {
      frame.current?.scrollIntoView({ block: "center" });
      calendar.scrollIntoView({ block: "start" });
    }
    setError("");
  };
  const demo = `/demo/${template.slug}?${storageId ? `draft=${storageId}&` : ""}editorPreview=true`;
  const sections = { hero: "Trang mở đầu", countdown: "Đếm ngược", couple: "Cô dâu và chú rể", story: "Chuyện tình", gallery: "Album", events: "Lễ cưới", rsvp: "Xác nhận tham dự", guestbook: "Sổ lưu bút", gift: "Quà cưới", closing: "Lời cảm ơn" };
  const currentAnimation = document.value.sections[section] ?? templateAnimationProfiles[template.slug].section;
  const continuous = document.value.continuousSections?.[section] ?? animationSchema.parse({ preset: "floating", trigger: "continuous", duration: 5, enabled: false });
  return <section ref={settingsRoot} id="wedding-modules" className="wedding-document-editor" aria-label="Hiệu ứng và nhạc cưới">
    {!activeTab && <><h2>Nhịp điệu của ngày chung đôi</h2><p className="form-hint">Thiết lập tự lưu trên thiết bị. Nhạc thử tự phát theo thiết lập và chính sách trình duyệt.</p>
    <div className="settings-tabs" role="group" aria-label="Thiết lập thiệp"><button aria-pressed={tab === "animation"} onClick={() => setTab("animation")}>Hiệu ứng toàn thiệp</button><button aria-pressed={tab === "events"} onClick={() => setTab("events")}>Sự kiện & bản đồ</button><button aria-pressed={tab === "gallery"} onClick={() => setTab("gallery")}>Album ảnh</button><button aria-pressed={tab === "music"} onClick={() => setTab("music")}>Âm nhạc</button><button aria-pressed={tab === "gift"} onClick={() => setTab("gift")}>Quà mừng cưới</button><button aria-pressed={tab === "wishes"} onClick={() => setTab("wishes")}>Lời chúc trực tiếp</button></div></>}
    <div className="document-settings-grid"><aside>
      {tab === "wishes" || (tab === "animation" && effectCategory === "wishes") ? <LiveWishesSettings value={{ ...resolved.liveWishes, guestbookEnabled: effectiveGuestbook }} onPreview={previewWishes} onBack={tab === "animation" ? () => navigateEffects(null) : undefined} onChange={(liveWishes) => {
        const visibilityChanged = liveWishes.guestbookEnabled !== effectiveGuestbook;
        if (save({ ...document.value, liveWishes, effects: { ...document.value.effects, guestbook: liveWishes.enabled } }) &&
          (!visibilityChanged || syncSection("guestbook", liveWishes.guestbookEnabled)) &&
          (liveWishes.enabled !== resolved.liveWishes.enabled || visibilityChanged || liveWishes.allowSubmissions !== resolved.liveWishes.allowSubmissions || liveWishes.hearts !== resolved.liveWishes.hearts)) {
          navigateSection("guestbook", { after: { ...afterPresentation(), ...(visibilityChanged ? afterDraft() : {}) }, fallback: ["rsvp", "gift", "closing", "events", "hero"] });
        }
      }} /> : tab === "animation" ? <>{effectCategory === null ? <div className="effect-categories" aria-label="Nhóm hiệu ứng">{([
        ["entrance", "Hiệu ứng xuất hiện", "Chuyển động khi nội dung hiện ra", Sparkles],
        ["continuous", "Hiệu ứng liên tục", "Chuyển động nhẹ khi xem thiệp", Repeat2],
        ["falling", "Hiệu ứng rơi", "Cánh hoa, trái tim và nhiều hơn", Stars],
        ["wishes", "Lời chúc", "Thiết lập lời chúc và xem thử", MessageCircleHeart],
      ] as const).map(([id, title, description, Icon]) => <button type="button" key={id} aria-label={title} onClick={() => navigateEffects(id)}><Icon size={20} aria-hidden="true" /><span><strong>{title}</strong><small>{description}</small></span><ChevronRight size={16} aria-hidden="true" /></button>)}</div> : effectCategory === "falling" ? <FallingEffectsSettings value={document.value.effects} onChange={changeFalling} onBack={() => navigateEffects(null)} onUndo={() => moveFallingHistory("undo")} onRedo={() => moveFallingHistory("redo")} canUndo={effectHistory.undo.length > 0} canRedo={effectHistory.redo.length > 0} /> : <>
        <SectionEffectsSettings category={effectCategory === "entrance" ? "entrance" : "continuous"} value={effectCategory === "entrance" ? currentAnimation : continuous} section={section} sections={sections} selected={selectedPreset} scope={scope} onSection={(next) => { setSection(next); setSelectedPreset(null); navigateSection(next); }} onSelect={setSelectedPreset} onScope={setScope} onBack={() => navigateEffects(null)} onPreview={previewEffect} onChange={(value) => {
          if (effectCategory === "entrance") {
            if (value.preset !== currentAnimation.preset || value.enabled !== currentAnimation.enabled) setSelectedPreset(null);
            if (save({ ...document.value, sections: { ...document.value.sections, [section]: value } })) navigateSection(section, { after: afterPresentation(), onReady: () => animateEffect(value) });
          } else if (save({ ...document.value, continuousSections: { ...document.value.continuousSections, [section]: value } })) navigateSection(section, { after: afterPresentation(), onReady: () => animateEffect(value) });
        }} onApply={(value, all) => {
          const next = all ? { ...document.value.sections, ...Object.fromEntries(weddingSections.map((id) => [id, value])) } : { ...document.value.sections, [section]: value };
          const changed = JSON.stringify(next) !== JSON.stringify(document.value.sections);
          if (save({ ...document.value, sections: next })) navigateSection(all ? "hero" : section, { ...(changed ? { after: afterPresentation() } : {}), onReady: () => animateEffect(value, all ? "hero" : section) });
        }} />
        {effectCategory === "entrance" && <details className="effects-global"><summary>Thiết lập toàn thiệp</summary><WeddingEffectsSettings value={document.value.effects} onChange={(effects) => { if (save({ ...document.value, effects })) navigateSection(effects.guestbook !== document.value.effects.guestbook || effects.hearts !== document.value.effects.hearts ? "guestbook" : "hero", { after: afterPresentation() }); }} /></details>}
      </>}</> : tab === "music" ? <MusicSettings value={document.value.music} onChange={(music) => { if (save({ ...document.value, music })) navigateSection("music", { after: afterPresentation(), fallback: [], scroll: false }); }} /> : tab === "gift" ? <GiftSettings value={{ ...resolved.giftSettings, enabled: effectiveGift }} demo={false} onChange={saveGift} /> : tab === "events" ? <div className="utilities-settings"><fieldset className="utilities-group"><legend>Thương hiệu <FeatureEntitlementLabel feature="brandingRemoval" /></legend><label className="checkbox-label"><input type="checkbox" checked={document.value.removeBranding} disabled={!!document.readError} onChange={(event) => { if (save({ ...document.value, removeBranding: event.target.checked })) navigateSection("footer", { after: afterPresentation(), fallback: ["closing", "events", "hero"] }); }} /> <span>Ẩn thương hiệu Cardora</span></label></fieldset><fieldset className="utilities-group"><legend>Xác nhận tham dự <FeatureEntitlementLabel feature="rsvp" /></legend><label className="checkbox-label"><input type="checkbox" checked={draft.value.visibleSections.includes("rsvp") && (draft.value.rsvpEnabled ?? (initialWedding ?? weddingForTemplate(template)).rsvp.enabled)} disabled={!!draft.readError} onChange={(event) => saveRsvp(event.target.checked)} /> <span>Bật xác nhận tham dự (RSVP)</span></label></fieldset><EventSettings key={`${template.slug}:${document.value.calendarSettings.timezone}`} value={{ ...resolved, calendarSettings: { ...resolved.calendarSettings, countdown: effectiveCountdown } }} onChange={saveEvents} onReplay={replayCalendar} /></div> : <GallerySettingsPanel value={resolved} onSelectImage={onSelectImage} onChange={(next) => { if (!save(next)) return false; if (JSON.stringify(next.gallerySettings) !== JSON.stringify(resolved.gallerySettings)) navigateSection("gallery", { after: afterPresentation() }); return true; }} slug={template.slug} />}
      {tab !== "animation" && <div className="section-layout-settings"><SectionOrderSettings value={resolved} onChange={save} onNavigate={navigateSection} />
      {storageId && <section className="section-layout-group"><h3>Chuyển thiết kế</h3><TemplateSwitch storageId={storageId} document={resolved} /></section>}
      <section className="section-layout-group"><button className="button button-outline section-layout-reset" type="button" onClick={() => { save({ ...document.value, sections: defaults.sections, continuousSections: defaults.continuousSections, elements: defaults.elements, effects: defaults.effects, music: defaults.music }); setEffectHistory({ undo: [], redo: [] }); replay(); }}><RotateCcw size={16} aria-hidden="true" /> Khôi phục hiệu ứng và nhạc mặc định</button></section></div>}
      {error && <p role="alert" className="form-error">{error}</p>}
      {tab === "events" && draft.error && <p role="alert" className="form-error">{draft.error}</p>}
      {document.error && <p role="alert" className="form-error">{document.error}</p>}
    </aside>{!activeTab && <div className="document-live-preview"><p>Xem trước trực tiếp · Nhấn mở thiệp để trải nghiệm</p>{hydrated ? <iframe key={revision} ref={frame} src={demo} allow="autoplay" loading="lazy" title="Xem trước hiệu ứng thiệp đang chỉnh sửa" /> : <p role="status">Đang chuẩn bị bản xem trước…</p>}<button className="button button-outline" onClick={replay}>Mở lại thiệp từ đầu</button></div>}</div>
  </section>;
}
