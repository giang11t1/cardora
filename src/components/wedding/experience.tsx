"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { draftSchema, useDemoStorage } from "@/lib/demo-store";
import { applyDraft, createInitialDraft } from "@/lib/draft";
import { templateRegistry } from "@/lib/template-registry";
import type { TemplateInfo } from "@/lib/catalog";
import { readableAccent, type WeddingData } from "@/lib/wedding";
import { savedArtworkSchema } from "@/lib/atelier";
import { InvitationArtwork } from "../atelier/artwork";
import { PersonalizedGreeting } from "./personalized-greeting";
import { DemoPlaybackController } from "./DemoPlaybackController";
import { demoInteractionKey } from "@/lib/preview-message-types";
import { projectWeddingData, resolveWeddingDocument } from "@/lib/wedding-document";
import { AnimationProvider } from "./animation/AnimationProvider";
import { AnimatedSection } from "./animation/AnimatedSection";
import { OpeningAnimation } from "./animation/OpeningAnimation";
import { AmbientEffects } from "./effects/AmbientEffects";
import { FloatingGuestbook } from "./effects/FloatingGuestbook";
import { useRsvpVisible } from "./effects/use-rsvp-visible";
import { WeddingGuestbookProvider } from "./effects/WeddingGuestbookProvider";
import { WeddingMusicPlayer } from "./music/WeddingMusicPlayer";
import { invitationImageKey, invitationImageOverridesSchema } from "@/lib/invitation-images";
import { InvitationImageProvider } from "./InvitationPhoto";
import { ImageTransformProvider } from "./image-transforms";
import { DemoHeader } from "./DemoHeader";
import { InvitationTextProvider, InvitationText } from "./InvitationText";
import { useInvitationVariant } from "../templates/template-theme";
import { useVariantPresentation } from "../templates/use-variant-presentation";
import { themeVariables } from "@/lib/template-themes";
import { freshInvitationWedding } from "@/lib/wedding-drafts";
import { CardoraBranding } from "./CardoraBranding";
import { GiftPreviewContext } from "./gifts/GiftPreviewContext";
import { liveDraftSchema, type WeddingDraft } from "@/lib/wedding-draft-schema";
import "@/app/template-themes.css";
import "./template-typography.css";
import { InvitationLocaleProvider, InvitationLanguageSwitcher, useInvitationLocale, T } from "../i18n/LocaleProvider";
import { localizeSampleWedding } from "@/lib/i18n/sample-wedding";
import { localizeDefaultDocument, localizeDefaultWedding } from "@/lib/i18n/default-wedding";
import { PublicationGuestIdentityProvider } from "./PublicationGuestIdentity";

export function WeddingExperience(props: React.ComponentProps<typeof WeddingExperienceContent>) {
  const bilingual = !!props.bilingual;
  return <InvitationLocaleProvider bilingual={bilingual} editor={props.editorPreview || props.embed} initialFromApplication={!props.published && !props.editorPreview && !props.embed}><WeddingExperienceContent {...props} bilingual={bilingual} /></InvitationLocaleProvider>;
}

function WeddingExperienceContent({ template, wedding, embed = false, themeVariant, readOnly = false, autoPreview = false, previewSession = null, storageId, returnTo, editorPreview = false, freshEditor = false, published = false, legacyPublication = false, publicationId, publicationSlug, legacyBranding = false, bilingual = false }: { template: TemplateInfo; wedding: WeddingData; embed?: boolean; detailPreview?: boolean; themeVariant?: string | null; readOnly?: boolean; autoPreview?: boolean; previewSession?: string | null; storageId?: string; returnTo?: string | null; editorPreview?: boolean; freshEditor?: boolean; published?: boolean; legacyPublication?: boolean; publicationId?: string; publicationSlug?: string; legacyBranding?: boolean; bilingual?: boolean }) {
  const { locale } = useInvitationLocale();
  const [opened, setOpened] = useState(embed || editorPreview);
  const [liveDraft, setLiveDraft] = useState<WeddingDraft | null>(null);
  useEffect(() => {
    if (!editorPreview) return;
    const update = (event: Event) => {
      const parsed = liveDraftSchema.safeParse((event as CustomEvent<unknown>).detail);
      if (parsed.success) setLiveDraft(parsed.data);
    };
    window.addEventListener("hy-editor-live-draft", update);
    return () => window.removeEventListener("hy-editor-live-draft", update);
  }, [editorPreview]);
  useEffect(() => {
    if (!editorPreview) return;
    const previewRoot = document.querySelector<HTMLElement>('.invitation-theme[data-continuous-editor="true"]');
    if (!previewRoot) return;
    previewRoot.dataset.editorPreviewHydrated = "true";
    window.dispatchEvent(new Event("hy-editor-preview-hydrated"));
    return () => { delete previewRoot.dataset.editorPreviewHydrated; };
  }, [editorPreview]);
  const rsvpVisible = useRsvpVisible(true);
  const showcase = embed || readOnly;
  const baseWedding = useMemo(() => freshEditor && !storageId && !showcase && !published ? freshInvitationWedding(template) : wedding, [freshEditor, storageId, showcase, published, template, wedding]);
  const initial = useMemo(() => {
    return createInitialDraft(baseWedding);
  }, [baseWedding]);
  const storage = useDemoStorage(embed ? `hy:preview-settings:${template.slug}` : `hy:draft:${storageId ?? template.slug}`, draftSchema, initial);
  const artwork = useDemoStorage(embed ? `hy:preview-artwork:${template.slug}` : `hy:artwork:${storageId ?? template.slug}:v1`, savedArtworkSchema, null);
  const presentation = useVariantPresentation(template, baseWedding, embed ? `preview:${template.slug}` : storageId ?? template.slug, !showcase);
  useEffect(() => {
    if (editorPreview) window.dispatchEvent(new CustomEvent("hy-editor-preview-committed", {
      detail: { draft: JSON.stringify(storage.value), presentation: JSON.stringify(presentation.value) },
    }));
  }, [editorPreview, storage.value, presentation.value]);
  const presentationDefault = presentation.initial;
  const previewVariant = useInvitationVariant(template.slug, themeVariant);
  const imageOverrides = useDemoStorage(invitationImageKey(storageId ?? template.slug), invitationImageOverridesSchema, {});
  const draftData = embed ? localizeSampleWedding(wedding, locale) : showcase ? wedding : applyDraft(baseWedding, editorPreview ? liveDraft ?? storage.value : storage.value);
  const legacyData = !showcase && !published && (editorPreview || autoPreview || !!storageId || returnTo?.startsWith("/editor/")) && draftData.gift.demo
    ? { ...draftData, gift: { ...draftData.gift, demo: false } }
    : draftData;
  const rawSettings = resolveWeddingDocument(legacyData, showcase ? { ...presentationDefault, themeVariant: previewVariant } : presentation.value, template.slug);
  const settings = localizeDefaultDocument(rawSettings, locale);
  const data = localizeDefaultWedding(projectWeddingData(legacyData, settings), rawSettings, locale, (editorPreview ? liveDraft ?? storage.value : storage.value).customHeadline);
  const cover = showcase || settings.useTemplateHero ? null : artwork.value;
  const accent = readableAccent(data.theme.accent);
  const customPalette = settings.invitationTheme.custom ? settings.themeTokens : null;
  const Template = templateRegistry[template.slug];
  if (!Template) throw new Error("Wedding renderer cannot render this template category.");
  return <GiftPreviewContext.Provider value={!published && !showcase && (editorPreview || autoPreview)}><PublicationGuestIdentityProvider publicationId={publicationId} independentPublication={published && !!publicationId && !legacyPublication}><WeddingGuestbookProvider key={`${publicationId ?? "demo"}:${publicationSlug ?? storageId ?? template.slug}`}
    initialEntries={published ? [] : data.guestbook.entries}
    publicationId={published && data.guestbook.enabled && settings.liveWishes.guestbookEnabled ? publicationId : undefined}
    publicationSlug={published && data.guestbook.enabled && settings.liveWishes.guestbookEnabled ? publicationSlug : undefined}
    published={published}
    liveUpdates={published && opened && data.guestbook.enabled && settings.liveWishes.guestbookEnabled && settings.liveWishes.enabled && settings.effects.guestbook}
    allowSubmissions={data.guestbook.enabled && settings.liveWishes.guestbookEnabled && settings.liveWishes.allowSubmissions}
    editor={editorPreview}><InvitationTextProvider elements={showcase ? {} : settings.textElements} editor={editorPreview}><AnimationProvider slug={template.slug} document={settings}>
    {opened && !embed && !editorPreview && !published && <DemoHeader template={template} storageId={storageId} returnTo={returnTo} themeVariant={settings.resolvedThemeVariant} />}
    {!showcase && storage.error && <div className="demo-storage-error form-error" role="alert"><T text={storage.error} /><button onClick={storage.reset}><T text="Xóa bản lưu" /></button></div>}
    {!showcase && artwork.error && <div className="demo-storage-error form-error" role="alert"><T text={artwork.error} /><button onClick={artwork.reset}><T text="Xóa trang bìa lỗi" /></button></div>}
    {opened && <DemoPlaybackController slug={template.slug} session={previewSession} embed={embed} autoPreview={autoPreview} musicAvailable={data.music.enabled && settings.music.enabled && !!settings.music.trackId} suspendMusicOnCleanup={!published && (embed || editorPreview)} />}
    <div className="invitation-theme" lang={locale} data-viewing-locale={locale} data-publication-id={publicationId} data-custom-palette={customPalette ? "true" : undefined} data-continuous-editor={editorPreview ? "true" : undefined} data-editor-opening-hidden={editorPreview && !data.sections.hero ? "true" : undefined} data-template={template.slug} data-rsvp-visible={rsvpVisible} data-theme-variant={settings.resolvedThemeVariant} data-live-wishes-enabled={settings.liveWishes.enabled && settings.effects.guestbook} style={{ ...themeVariables(customPalette ?? settings.themeTokens), "--wedding-accent": data.theme.accent, "--wedding-accent-text": customPalette?.heading ?? accent.text, "--wedding-button-text": customPalette?.buttonText ?? accent.buttonText, "--wedding-background": customPalette?.background ?? data.theme.background, "--wedding-text": customPalette?.text ?? data.theme.text } as React.CSSProperties}>
    {opened && <AmbientEffects />}
    {!embed && !editorPreview && bilingual && <InvitationLanguageSwitcher />}
    <InvitationImageProvider value={showcase ? {} : imageOverrides.value}><ImageTransformProvider value={showcase ? {} : settings.imageTransforms ?? {}}>
    {!opened && <OpeningAnimation style={settings.effects.opening} data={data} coverPhoto={cover?.photo} onOpen={() => { window.scrollTo({ top: 0, behavior: "instant" }); setOpened(true); }} />}
    {opened && <main id="main-content">
      {!embed && <Suspense fallback={null}><PersonalizedGreeting /></Suspense>}
      {(!data.sections.hero || cover) && <h1 className="sr-only">Thiệp cưới {data.couple.groom.name} và {data.couple.bride.name}</h1>}
        {cover && (data.sections.hero || editorPreview) && <AnimatedSection section="hero"><section className="saved-artwork-hero"><div className="saved-artwork-wrap"><InvitationArtwork document={editorPreview && !data.sections.hero ? { ...cover, layers: cover.layers.filter((layer) => layer.binding !== "headline") } : cover} data={data} invitationImage /></div><p>Trang bìa tùy chỉnh · Bản demo</p></section></AnimatedSection>}
        <Template data={cover || editorPreview ? { ...data, sections: { ...data.sections, hero: !cover } } : data} storageKey={demoInteractionKey(template.slug, data.id, showcase, storageId)} />
    </main>}
    </ImageTransformProvider></InvitationImageProvider>
    {data.music.enabled && <WeddingMusicPlayer settings={settings.music} openingLocked={!opened} published={published} demo={!embed && !editorPreview && !published} />}
    {opened && data.guestbook.enabled && settings.liveWishes.enabled && settings.effects.guestbook && (editorPreview || settings.liveWishes.guestbookEnabled) && <FloatingGuestbook settings={customPalette && !presentation.value.liveWishes ? { ...settings.liveWishes, backgroundColor: customPalette.wishBubbleBackground, textColor: customPalette.wishBubbleText } : settings.liveWishes} rsvpVisible={rsvpVisible} editor={editorPreview} demo={!published} />}
    </div>
    {!showcase && presentation.error && <p className="demo-storage-error form-error" role="alert">{presentation.error}</p>}
    {!showcase && imageOverrides.error && <p className="demo-storage-error form-error" role="alert">{imageOverrides.error}</p>}
    {opened && (!settings.removeBranding || legacyBranding || (!published && !embed)) && <footer className="wedding-footer">{(!settings.removeBranding || legacyBranding) && <CardoraBranding legacy={legacyBranding} />}{!published && !embed && <InvitationText as="p" textId="footer.disclaimer">Dữ liệu hư cấu · Ảnh minh họa · Không nhận thanh toán</InvitationText>}</footer>}
  </AnimationProvider></InvitationTextProvider></WeddingGuestbookProvider></PublicationGuestIdentityProvider></GiftPreviewContext.Provider>;
}
