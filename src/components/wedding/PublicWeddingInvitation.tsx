"use client";

import { useEffect, useState } from "react";
import { getTemplate } from "@/lib/catalog";
import { WeddingExperience } from "./experience";
import { InvitationLoading, InvitationUnavailable } from "../i18n/InvitationUnavailable";

type Snapshot = { version: 1; title: string; content: { wedding: Record<string, unknown>; draft: unknown; artwork: unknown; images: Record<string, string> }; theme_configuration: Record<string, unknown> };

export function PublicWeddingInvitation({ templateId, snapshot, bilingual = false }: { templateId: unknown; snapshot: unknown; bilingual?: boolean }) {
  const [publicId, setPublicId] = useState("");
  const template = typeof templateId === "string" ? getTemplate(templateId) : undefined;
  const value = snapshot as Snapshot;
  useEffect(() => {
    if (!template || !value || value.version !== 1 || !value.content?.wedding) return;
    const id = crypto.randomUUID();
    const baseWedding = value.content.wedding;
    const rsvp = baseWedding.rsvp && typeof baseWedding.rsvp === "object" ? baseWedding.rsvp as Record<string, unknown> : {};
    const guestbook = baseWedding.guestbook && typeof baseWedding.guestbook === "object" ? baseWedding.guestbook as Record<string, unknown> : {};
    const sections = baseWedding.sections && typeof baseWedding.sections === "object" ? baseWedding.sections as Record<string, unknown> : {};
    const wedding = { ...baseWedding, id, rsvp, guestbook: { ...guestbook, enabled: false, entries: [] }, sections: { ...sections, guestbook: false } };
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
  }, [template, value]);
  if (!template) return <InvitationUnavailable />;
  if (!publicId) return <InvitationLoading />;
  const wedding = { ...value.content.wedding, id: publicId } as never;
  return <WeddingExperience key={template.slug} template={template} wedding={wedding} storageId={publicId} published bilingual={bilingual} legacyBranding={value.theme_configuration.brandingPolicyVersion !== 1} />;
}
