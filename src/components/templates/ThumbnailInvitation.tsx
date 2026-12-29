"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import type { TemplateInfo } from "@/lib/catalog";
import { templateRegistry } from "@/lib/template-registry";
import { readableAccent, type WeddingData } from "@/lib/wedding";
import { defaultPresentation, projectWeddingData, resolveWeddingDocument } from "@/lib/wedding-document";
import { AnimationProvider } from "../wedding/animation/AnimationProvider";
import { AmbientEffects } from "../wedding/effects/AmbientEffects";
import { InvitationImageProvider } from "../wedding/InvitationPhoto";
import { resolveFallingEffects } from "@/config/animation-presets";
import { WeddingGuestbookProvider } from "../wedding/effects/WeddingGuestbookProvider";
import { useInvitationVariant } from "./template-theme";
import { themeVariables } from "@/lib/template-themes";
import { InvitationLocaleProvider, useAppLocale } from "../i18n/LocaleProvider";
import { localizeSampleWedding } from "@/lib/i18n/sample-wedding";

export function ThumbnailInvitation({ template, wedding }: { template: TemplateInfo; wedding: WeddingData }) {
  const { locale } = useAppLocale();
  const root = useRef<HTMLDivElement>(null);
  const variant = useInvitationVariant(template.slug);
  const sample = localizeSampleWedding(wedding, locale);
  const settings = resolveWeddingDocument(sample, { ...(wedding.presentation ?? defaultPresentation(template.slug)), themeVariant: variant }, template.slug);
  const silent = { ...settings, music: { ...settings.music, enabled: false }, effects: { ...settings.effects, guestbook: false, falling: { ...resolveFallingEffects(settings.effects), density: "low" as const } } };
  const data = projectWeddingData(sample, silent);
  const accent = readableAccent(data.theme.accent);
  const Template = templateRegistry[template.slug];
  useEffect(() => {
    document.documentElement.classList.add("invitation-thumbnail-document");
    root.current?.setAttribute("data-thumbnail-ready", "true");
    return () => document.documentElement.classList.remove("invitation-thumbnail-document");
  }, []);
  return <InvitationLocaleProvider editor bilingual><div ref={root} className="invitation-thumbnail-content invitation-theme" lang={locale} data-theme-variant={variant} inert style={{
    ...themeVariables(settings.themeTokens),
    "--wedding-accent": data.theme.accent, "--wedding-accent-text": accent.text,
    "--wedding-button-text": accent.buttonText, "--wedding-background": data.theme.background,
    "--wedding-text": data.theme.text,
  } as CSSProperties}>
    <AnimationProvider slug={template.slug} document={silent}>
      <AmbientEffects />
      <InvitationImageProvider value={{}}>
        <WeddingGuestbookProvider initialEntries={data.guestbook.entries}>{Template && <Template data={data} storageKey={`hy:thumbnail:${template.slug}`} />}</WeddingGuestbookProvider>
      </InvitationImageProvider>
    </AnimationProvider>
  </div></InvitationLocaleProvider>;
}
