import "server-only";
import { cache } from "react";
import { createHash } from "node:crypto";
import { io } from "next/cache";
import { z } from "zod";
import { cloudContentSchema } from "@/lib/cloud-invitation";
import { weddingPresentationSchema } from "@/lib/wedding-document";
import { getTemplate } from "@/lib/catalog";
import { resolveInvitationTheme } from "@/lib/invitation-palette";
import { serverSupabase } from "@/lib/supabase/server";
import { applyDraft } from "@/lib/draft";
import { normalizePublishedGuestbook } from "@/lib/public-invitation-features";

export const publishedRow = cache(async (slug: string) => {
  await io();
  const client = await serverSupabase();
  if (!client) return { data: null, error: null, unavailable: true };
  const { data, error } = await client.rpc("get_published_invitation", { candidate: slug });
  return { data, error, unavailable: false };
});

export const snapshotSchema = z.object({ version: z.literal(1), title: z.string().max(200), content: cloudContentSchema, theme_configuration: weddingPresentationSchema });

export function hydrateSnapshot(value: unknown, publicationId: unknown): unknown {
  if (typeof value === "string" && value.startsWith("storage://")) {
    const query = new URLSearchParams({ path: value.slice(10) });
    if (typeof publicationId === "string") query.set("publication_id", publicationId);
    return `/api/public-invitation-asset?${query}`;
  }
  if (Array.isArray(value)) return value.map((child) => hydrateSnapshot(child, publicationId));
  if (value && typeof value === "object") return Object.fromEntries(
    Object.entries(normalizePublishedGuestbook(value) as Record<string, unknown>).map(([key, child]) => [key, hydrateSnapshot(child, publicationId)]),
  );
  return value;
}

export function publicShareData(data: unknown) {
  if (!data || typeof data !== "object") return null;
  const row = data as { status?: unknown; template_id?: unknown; publication_id?: unknown; legacy?: unknown; snapshot?: unknown; bilingual?: unknown };
  if (row.status === "expired" || typeof row.template_id !== "string"
    || (row.legacy === false && typeof row.publication_id !== "string")) return null;
  const template = getTemplate(row.template_id);
  const snapshot = snapshotSchema.safeParse(hydrateSnapshot(row.snapshot, row.publication_id));
  if (!template || !snapshot.success) return null;
  const { content, theme_configuration: theme } = snapshot.data;
  const names = [content.draft.brideName, content.draft.groomName].join(" & ");
  const title = snapshot.data.title.trim() || names;
  const date = new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit", month: "2-digit", year: "numeric", timeZone: theme.calendarSettings.timezone,
  }).format(new Date(theme.weddingDate ?? applyDraft(content.wedding, content.draft).couple.date));
  const colors = resolveInvitationTheme(template.slug, content.wedding.theme, theme.themeVariant).tokens;
  const hero = [
    theme.heroBackground?.visible !== false ? content.images["hero-background"] : undefined,
    theme.useTemplateHero ? undefined : content.images.cover,
    content.images.hero,
    theme.useTemplateHero ? undefined : content.artwork?.photo,
    content.wedding.couple.heroImage,
  ];
  const album = theme.galleryImages?.map((image) => image.src) ?? content.wedding.gallery.map((image, index) => content.images[`gallery:photo-${index}`] ?? image.src);
  const sources = [...hero, ...album].filter((source): source is string => !!source);
  const uploaded = sources.filter((source) => source.startsWith("/api/public-invitation-asset?") || /^https?:\/\//.test(source));
  const candidates = [...new Set([...uploaded, ...hero.filter((source): source is string => !!source), ...album, template.image, "/brand/cardora-social-v2.png"])];
  const version = createHash("sha256").update(JSON.stringify(["photo-v3", row.template_id, row.publication_id, row.snapshot, row.bilingual])).digest("hex").slice(0, 24);
  return { title, names, bride: content.draft.brideName, groom: content.draft.groomName, date, template, colors, candidates, publicationId: row.publication_id, bilingual: row.bilingual === true, version };
}
