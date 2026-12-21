"use client";

import { useEffect, useState } from "react";
import { getTemplate } from "@/lib/catalog";
import { WeddingExperience } from "./experience";
import { InvitationLoading, InvitationUnavailable } from "../i18n/InvitationUnavailable";

type Snapshot = { version: 1; title: string; content: { wedding: Record<string, unknown>; draft: unknown; artwork: unknown; images: Record<string, string> }; theme_configuration: Record<string, unknown> };

function publicWeddingSnapshot(
  source: Record<string, unknown>,
  id: string,
  legacy: boolean,
  plan: "basic" | "premium" | "luxury",
  themeConfiguration: Record<string, unknown>,
) {
  const rsvp = source.rsvp && typeof source.rsvp === "object" ? source.rsvp as Record<string, unknown> : {};
  const guestbook = source.guestbook && typeof source.guestbook === "object" ? source.guestbook as Record<string, unknown> : {};
  const sections = source.sections && typeof source.sections === "object" ? source.sections as Record<string, unknown> : {};
  const presentation = plan === "basic" ? false : true;
  const rsvpEnabled = legacy ? rsvp.enabled === true : presentation && rsvp.enabled === true && sections.rsvp === true;
  const liveWishes = themeConfiguration.liveWishes && typeof themeConfiguration.liveWishes === "object"
    ? themeConfiguration.liveWishes as Record<string, unknown>
    : {};
  const guestbookEnabled = !legacy && presentation && guestbook.enabled === true
    && sections.guestbook === true && liveWishes.guestbookEnabled === true;
  return {
    ...source,
    id,
    rsvp: { ...rsvp, enabled: rsvpEnabled },
    guestbook: { ...guestbook, enabled: guestbookEnabled, entries: [] },
    sections: { ...sections, rsvp: rsvpEnabled, guestbook: guestbookEnabled },
  };
}

export function PublicWeddingInvitation({ templateId, snapshot, bilingual = false, publicationId, publicationSlug, legacy = false, plan = "basic" }: { templateId: unknown; snapshot: unknown; bilingual?: boolean; publicationId?: string; publicationSlug: string; legacy?: boolean; plan?: "basic" | "premium" | "luxury" }) {
  const [publicId, setPublicId] = useState("");
  const template = typeof templateId === "string" ? getTemplate(templateId) : undefined;
  const value = snapshot as Snapshot;
  useEffect(() => {
    if (!template || !value || value.version !== 1 || !value.content?.wedding) return;
    const id = crypto.randomUUID();
    const wedding = publicWeddingSnapshot(value.content.wedding, id, legacy, plan, value.theme_configuration);
    const put = (key: string, data: unknown) => localStorage.setItem(key, JSON.stringify(data));
    put(`hy:wedding-draft:${id}:v1`, { version: 1, id, templateSlug: template.slug, createdAt: new Date().toISOString(), wedding });
    const draft = value.content.draft && typeof value.content.draft === "object" ? value.content.draft as Record<string, unknown> : {};
    put(`hy:draft:${id}`, { ...draft, visibleSections: Array.isArray(draft.visibleSections) ? draft.visibleSections.filter((section) => section !== "guestbook") : [] });
    put(`hy:artwork:${id}:v1`, value.content.artwork);
    put(`hy:invitation-images:${id}:v1`, value.content.images);
    const presentation = value.theme_configuration as Record<string, unknown>;
    const music = presentation.music && typeof presentation.music === "object" ? presentation.music as Record<string, unknown> : {};
      put(`hy:presentation:${id}:v1`, {
          ...presentation,
          music
      });
    window.dispatchEvent(new Event("hy-studio-storage"));
    window.setTimeout(() => setPublicId(id), 0);
  }, [legacy, plan, template, value]);
  if (!template) return <InvitationUnavailable />;
  if (!publicId) return <InvitationLoading />;
  const wedding = publicWeddingSnapshot(value.content.wedding, publicId, legacy, plan, value.theme_configuration) as never;
  return <WeddingExperience key={template.slug} template={template} wedding={wedding} storageId={publicId} published bilingual={bilingual} legacyPublication={legacy} publicationId={publicationId} publicationSlug={publicationSlug} legacyBranding={value.theme_configuration.brandingPolicyVersion !== 1} />;
}
