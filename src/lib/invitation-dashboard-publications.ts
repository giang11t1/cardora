import { z } from "zod";
import { imageSourceSchema } from "./wedding-modules.ts";

const timestamp = z.string().refine((value) => Number.isFinite(Date.parse(value)));
export const dashboardPublicationSchema = z.object({
  id: z.string().uuid(), invitation_id: z.string().uuid(),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  bride_name: z.string().nullable(), groom_name: z.string().nullable(), template_id: z.string(),
  status: z.enum(["published", "unpublished"]), legacy: z.boolean(),
  created_at: timestamp, updated_at: timestamp, published_at: timestamp, expires_at: timestamp.nullable(),
  entitlement: z.object({
    plan: z.enum(["basic", "premium", "luxury"]), source: z.enum(["payment", "development"]),
    status: z.enum(["active", "expired", "revoked"]), expiresAt: timestamp,
    validFrom: z.string().nullable().optional(),
  }).nullable(),
  paymentAmount: z.number().int().positive().nullable(),
  published_snapshot: z.object({
    title: z.string(),
    content: z.object({
      images: z.record(z.string(), z.string()).catch({}).optional(),
      artwork: z.object({ photo: z.string().optional() }).nullish().catch(undefined),
    }).passthrough(),
    theme_configuration: z.object({
      heroBackground: z.object({ visible: z.boolean().optional() }).nullish(),
    }).passthrough(),
  }).passthrough(),
});
export type DashboardPublication = z.infer<typeof dashboardPublicationSchema>;

export function publicationState(publication: DashboardPublication, now: number) {
  const deadlines = [publication.expires_at, publication.entitlement?.expiresAt]
    .filter((value): value is string => !!value).map(Date.parse);
  const expiry = deadlines.length ? Math.min(...deadlines) : null;
  const expired = publication.status === "published" && (publication.entitlement?.status === "expired"
    || publication.entitlement?.status === "revoked" || (expiry !== null && expiry <= now));
  const active = publication.status === "published" && !expired
    && (publication.entitlement ? publication.entitlement.status === "active"
      && (publication.legacy || (publication.entitlement.source === "payment" && publication.paymentAmount !== null)) : publication.legacy);
  return { expiry, expired, active };
}

export function publicationValidity(publication: DashboardPublication, now: number) {
  const { expiry, expired } = publicationState(publication, now);
  if (expiry === null || !Number.isFinite(expiry) || !Number.isFinite(now)) return null;
  const start = Date.parse(publication.entitlement?.validFrom ?? publication.published_at);
  const validRange = Number.isFinite(start) && expiry > start;
  const percentage = expired || expiry <= now ? 0
    : validRange ? Math.max(0, Math.min(100, (expiry - now) / (expiry - start) * 100)) : null;
  return { expiry, remainingDays: Math.max(0, Math.ceil((expiry - now) / 86400000)), percentage };
}

export function publicationCover(publication: DashboardPublication) {
  const { content, theme_configuration: theme } = publication.published_snapshot;
  const image = (theme.heroBackground?.visible !== false ? content.images?.["hero-background"] : undefined)
    || content.images?.cover || content.images?.hero || content.artwork?.photo;
  if (!image) return undefined;
  if (image.startsWith("/images/") && imageSourceSchema.safeParse(image).success) return image;
  if (!/^storage:\/\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(image)) return undefined;
  return `/api/public-invitation-asset?${new URLSearchParams({ path: image.slice(10), publication_id: publication.id })}`;
}
