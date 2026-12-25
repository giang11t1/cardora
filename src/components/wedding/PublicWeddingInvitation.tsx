"use client";

import { useEffect, useState } from "react";
import { getTemplate } from "@/lib/catalog";
import { WeddingExperience } from "./experience";
import { InvitationLoading, InvitationUnavailable } from "../i18n/InvitationUnavailable";
import type { CloudContent } from "@/lib/cloud-invitation";
import type { WeddingDocument } from "@/lib/wedding-document";
import { resolvePublishedFeatures } from "@/lib/public-invitation-features";
import { planSupportsFeature } from "@/lib/payment-plans";

type Snapshot = { version: 1; title: string; content: CloudContent; theme_configuration: WeddingDocument };

export function PublicWeddingInvitation({ templateId, snapshot, bilingual = false, publicationId, publicationSlug, legacy = false, plan = "basic" }: { templateId: unknown; snapshot: unknown; bilingual?: boolean; publicationId?: string; publicationSlug: string; legacy?: boolean; plan?: "basic" | "premium" | "luxury" }) {
  const [publicId, setPublicId] = useState("");
  const template = typeof templateId === "string" ? getTemplate(templateId) : undefined;
  const value = snapshot as Snapshot;
  useEffect(() => {
    if (!template || !value || value.version !== 1 || !value.content?.wedding) return;
    const id = crypto.randomUUID();
    const resolved = resolvePublishedFeatures(value.content.wedding, value.content.draft, value.theme_configuration, plan);
    const wedding = { ...resolved.wedding, id };
    const put = (key: string, data: unknown) => localStorage.setItem(key, JSON.stringify(data));
    put(`hy:wedding-draft:${id}:v1`, { version: 1, id, templateSlug: template.slug, createdAt: new Date().toISOString(), wedding });
    put(`hy:draft:${id}`, resolved.draft);
    put(`hy:artwork:${id}:v1`, value.content.artwork);
    put(`hy:invitation-images:${id}:v1`, value.content.images);
    put(`hy:presentation:${id}:v1`, resolved.document);
    window.dispatchEvent(new Event("hy-studio-storage"));
    window.setTimeout(() => setPublicId(id), 0);
  }, [legacy, plan, template, value]);
  if (!template) return <InvitationUnavailable />;
  if (!publicId) return <InvitationLoading />;
  const resolved = resolvePublishedFeatures(value.content.wedding, value.content.draft, value.theme_configuration, plan);
  return <WeddingExperience key={template.slug} template={template} wedding={{ ...resolved.wedding, id: publicId }} storageId={publicId} published bilingual={bilingual && planSupportsFeature(plan, "bilingualInvitation")} legacyPublication={legacy} publicationId={publicationId} publicationSlug={publicationSlug} legacyBranding={value.theme_configuration.brandingPolicyVersion !== 1} />;
}
