import "server-only";
import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { categoryAwareCloudRowSchema as cloudRowSchema } from "@/lib/cloud-invitation";
import { resolveEffectiveInvitation } from "@/lib/effective-invitation";
import { giftPublicationError, validateInvitationPlan } from "@/lib/invitation-requirements";
import { categoryPublishingError } from "@/lib/publishing-validation";
import { reunionCloudContentSchema } from "@/lib/cloud-invitation";
import { createPublicInvitationSnapshot } from "@/lib/publication-snapshot";
import { isValidWeddingSlug } from "@/lib/wedding-slug";
import { getPaymentPlan, type PaymentPlanKey } from "@/lib/payment-plans";
import { savedArtworkSchema } from "@/lib/atelier";
import { invitationImageOverridesSchema } from "@/lib/invitation-images";
import { draftSchema } from "@/lib/wedding-draft-schema";
import { weddingDataSchema } from "@/lib/wedding-drafts";
import { weddingPresentationSchema } from "@/lib/wedding-document";
import { forEachCheckoutAsset, measureCheckoutStep } from "@/lib/checkout-performance";

const publicationSchema = z.object({
  id: z.string().uuid(),
  invitation_id: z.string().uuid(),
  owner_id: z.string().uuid(),
  slug: z.string(),
  bride_name: z.string().nullable(),
  groom_name: z.string().nullable(),
  template_id: z.string(),
  published_snapshot: z.record(z.string(), z.unknown()),
  theme_configuration: z.record(z.string(), z.unknown()),
  asset_paths: z.array(z.string()),
  status: z.enum(["published", "unpublished"]),
  legacy: z.boolean(),
  created_at: z.string(),
  published_at: z.string(),
  updated_at: z.string(),
  expires_at: z.string().nullable(),
});

export type InvitationPublication = z.infer<typeof publicationSchema>;

const entitlementSchema = z.object({
  package_id: z.enum(["basic", "premium", "luxury"]),
  status: z.string(),
  expires_at: z.string().datetime({ offset: true }),
});

const publicSnapshotSchema = z.object({
  version: z.literal(1),
  title: z.string().min(1).max(200),
  content: z.union([reunionCloudContentSchema, z.object({
    version: z.literal(1),
    wedding: weddingDataSchema,
    draft: draftSchema,
    artwork: savedArtworkSchema.nullable(),
    images: invitationImageOverridesSchema,
  }).strict()]),
  theme_configuration: weddingPresentationSchema,
  bilingual: z.literal(true).optional(),
}).strict();

const publicationUpdateSchema = z.object({
  expectedUpdatedAt: z.string().datetime({ offset: true }),
  title: z.string().trim().min(1).max(200).optional(),
  content: publicSnapshotSchema.shape.content,
  themeConfiguration: weddingPresentationSchema,
}).strict();

const storedAssetPath = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|png|webp|mp3|wav|ogg|m4a)$/;

function validationAssetUrl(value: string) {
  const path = value.startsWith("storage://") ? value.slice(10) : "";
  return storedAssetPath.test(path) ? `/api/public-invitation-asset?path=${encodeURIComponent(path)}` : null;
}

function mapStoredAssets(value: unknown): unknown {
  if (typeof value === "string") return validationAssetUrl(value) ?? value;
  if (Array.isArray(value)) return value.map(mapStoredAssets);
  if (value && typeof value === "object") return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [key, mapStoredAssets(child)]),
  );
  return value;
}

function restoreStoredAssets(parsed: unknown, original: unknown): unknown {
  if (typeof original === "string") {
    const url = validationAssetUrl(original);
    if (url !== null && url === parsed) return original;
  }
  if (Array.isArray(parsed) && Array.isArray(original)) return parsed.map((item, index) => restoreStoredAssets(item, original[index]));
  if (parsed && original && typeof parsed === "object" && typeof original === "object" && !Array.isArray(parsed) && !Array.isArray(original)) {
    const source = original as Record<string, unknown>;
    return Object.fromEntries(Object.entries(parsed).map(([key, child]) => [key, restoreStoredAssets(child, source[key])]));
  }
  return parsed;
}

function parseWithStoredAssets<T extends z.ZodType>(schema: T, value: unknown) {
  const parsed = schema.safeParse(mapStoredAssets(value));
  if (!parsed.success) return parsed;
  return { ...parsed, data: restoreStoredAssets(parsed.data, value) as z.output<T> };
}

export class PublicationManagementError extends Error {
  constructor(
    public readonly code: "unauthorized" | "not_found" | "unavailable" | "invalid" | "conflict" | "entitlement_expired" | "upgrade_required",
    public readonly details?: Record<string, unknown>,
  ) {
    super(code);
  }
}

async function ownerClient() {
  const client = await serverSupabase();
  if (!client) throw new PublicationManagementError("unavailable");
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) throw new PublicationManagementError("unauthorized");
  const admin = adminSupabase();
  if (!admin) throw new PublicationManagementError("unavailable");
  return { client, admin, ownerId: user.id };
}

export async function listOwnerPublications(): Promise<InvitationPublication[]> {
  const { client, ownerId } = await ownerClient();
  const { data, error } = await client.from("invitation_publications").select("*")
    .eq("owner_id", ownerId).order("created_at", { ascending: false });
  if (error) throw new Error("Could not load publications.", { cause: error });
  return z.array(publicationSchema).parse(data);
}

export async function listInvitationPublications(invitationId: string): Promise<InvitationPublication[]> {
  const id = z.string().uuid().parse(invitationId);
  const { client, ownerId } = await ownerClient();
  const { data, error } = await client.from("invitation_publications").select("*")
    .eq("owner_id", ownerId).eq("invitation_id", id).order("created_at", { ascending: false });
  if (error) throw new Error("Could not load invitation publications.", { cause: error });
  return z.array(publicationSchema).parse(data);
}

export type ManagedPublication = InvitationPublication & {
  entitlement: { plan: PaymentPlanKey; status: string; expiresAt: string } | null;
};

async function loadPublicationEntitlements(
  admin: NonNullable<ReturnType<typeof adminSupabase>>,
  ownerId: string,
  invitationId: string,
  publicationIds: string[],
) {
  if (!publicationIds.length) return new Map<string, z.infer<typeof entitlementSchema>>();
  const { data, error } = await admin.from("invitation_publication_entitlements")
    .select("publication_id, package_id, status, expires_at")
    .eq("owner_id", ownerId).eq("invitation_id", invitationId).eq("source", "payment")
    .in("publication_id", publicationIds);
  if (error) throw new PublicationManagementError("unavailable");
  const rows = z.array(z.object({
    publication_id: z.string().uuid(),
    package_id: z.enum(["basic", "premium", "luxury"]),
    status: z.string(),
    expires_at: z.string().datetime({ offset: true }),
  })).parse(data);
  return new Map(rows.map((row) => [row.publication_id, {
    package_id: row.package_id, status: row.status, expires_at: row.expires_at,
  }]));
}

function withEntitlement(
  publication: InvitationPublication,
  entitlement: z.infer<typeof entitlementSchema> | undefined,
): ManagedPublication {
  return {
    ...publication,
    entitlement: entitlement
      ? { plan: entitlement.package_id, status: entitlement.status, expiresAt: entitlement.expires_at }
      : null,
  };
}

async function requireOwnedInvitation(
  client: Awaited<ReturnType<typeof serverSupabase>> & {},
  invitationId: string,
  ownerId: string,
) {
  const { data, error } = await client.from("invitations").select("id")
    .eq("id", invitationId).eq("owner_id", ownerId).maybeSingle();
  if (error) throw new PublicationManagementError("unavailable");
  if (!data) throw new PublicationManagementError("not_found");
}

export async function listManagedInvitationPublications(invitationId: string): Promise<ManagedPublication[]> {
  const id = z.string().uuid().parse(invitationId);
  const { client, admin, ownerId } = await ownerClient();
  await requireOwnedInvitation(client, id, ownerId);
  const { data, error } = await client.from("invitation_publications").select("*")
    .eq("owner_id", ownerId).eq("invitation_id", id).order("created_at", { ascending: false });
  if (error) throw new PublicationManagementError("unavailable");
  const publications = z.array(publicationSchema).parse(data);
  const entitlements = await loadPublicationEntitlements(admin, ownerId, id, publications.map((item) => item.id));
  return publications.map((item) => withEntitlement(item, entitlements.get(item.id)));
}

export async function getManagedInvitationPublication(invitationId: string, publicationId: string): Promise<ManagedPublication> {
  const invitationUuid = z.string().uuid().parse(invitationId);
  const publicationUuid = z.string().uuid().parse(publicationId);
  const { client, admin, ownerId } = await ownerClient();
  const { data, error } = await client.from("invitation_publications").select("*")
    .eq("id", publicationUuid).eq("invitation_id", invitationUuid).eq("owner_id", ownerId).maybeSingle();
  if (error) throw new PublicationManagementError("unavailable");
  if (!data) throw new PublicationManagementError("not_found");
  const publication = publicationSchema.parse(data);
  const entitlements = await loadPublicationEntitlements(admin, ownerId, invitationUuid, [publication.id]);
  return withEntitlement(publication, entitlements.get(publication.id));
}

function collectManagedAssetPaths(snapshot: z.infer<typeof publicSnapshotSchema>) {
  const paths = new Set<string>();
  const visit = (value: unknown) => {
    if (typeof value === "string") {
      if (value.startsWith("storage://")) {
        const path = value.slice("storage://".length);
        paths.add(path);
      } else if (/^(?:local-image:|local:)[0-9a-f-]{36}$/.test(value)) {
        throw new PublicationManagementError("invalid");
      }
    } else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === "object") Object.values(value).forEach(visit);
  };
  visit(snapshot.content);
  visit(snapshot.theme_configuration);
  return [...paths].sort();
}

export async function updateManagedInvitationPublication(
  invitationId: string,
  publicationId: string,
  input: unknown,
): Promise<ManagedPublication> {
  const invitationUuid = z.string().uuid().parse(invitationId);
  const publicationUuid = z.string().uuid().parse(publicationId);
  const parsedRequest = parseWithStoredAssets(publicationUpdateSchema, input);
  if (!parsedRequest.success) throw new PublicationManagementError("invalid");
  const request = parsedRequest.data;
  const { client, admin, ownerId } = await ownerClient();
  const { data: rawPublication, error: publicationError } = await client.from("invitation_publications").select("*")
    .eq("id", publicationUuid).eq("invitation_id", invitationUuid).eq("owner_id", ownerId).maybeSingle();
  if (publicationError) throw new PublicationManagementError("unavailable");
  if (!rawPublication) throw new PublicationManagementError("not_found");
  const publication = publicationSchema.parse(rawPublication);
  if (publication.legacy || publication.status !== "published") throw new PublicationManagementError("conflict");
  if (publication.updated_at !== request.expectedUpdatedAt) throw new PublicationManagementError("conflict");
  const { data: rawEntitlement, error: entitlementError } = await admin.from("invitation_publication_entitlements")
    .select("package_id, status, expires_at")
    .eq("publication_id", publication.id).eq("invitation_id", invitationUuid).eq("owner_id", ownerId)
    .eq("source", "payment").maybeSingle();
  if (entitlementError) throw new PublicationManagementError("unavailable");
  const entitlement = entitlementSchema.safeParse(rawEntitlement);
  if (!entitlement.success || entitlement.data.status !== "active"
    || Date.parse(entitlement.data.expires_at) <= Date.now()) {
    throw new PublicationManagementError("entitlement_expired");
  }

  const savedSnapshot = parseWithStoredAssets(publicSnapshotSchema, publication.published_snapshot);
  if (!savedSnapshot.success) throw new PublicationManagementError("unavailable");
  const parsedSnapshot = parseWithStoredAssets(publicSnapshotSchema, {
    ...savedSnapshot.data,
    title: request.title ?? savedSnapshot.data.title,
    content: request.content,
    theme_configuration: request.themeConfiguration,
  });
  if (!parsedSnapshot.success) throw new PublicationManagementError("invalid");
  const updatedSnapshot = parsedSnapshot.data;
  const validationSnapshot = publicSnapshotSchema.parse(mapStoredAssets(updatedSnapshot));
  const requirementInput = {
    template_id: publication.template_id,
    content: validationSnapshot.content,
    theme_configuration: validationSnapshot.theme_configuration,
  };
  const validation = validateInvitationPlan(requirementInput, entitlement.data.package_id);
  if (validation.status === "upgrade_required") {
    const due = getPaymentPlan(validation.details.minimumPlan).amount - getPaymentPlan(entitlement.data.package_id).amount;
    throw new PublicationManagementError("upgrade_required", {
      publicationId: publication.id,
      currentPlan: entitlement.data.package_id,
      minimumPlan: validation.details.minimumPlan,
      requiredAmount: Math.max(0, due),
      imageCount: validation.details.imageCount,
      upgradeReasons: validation.details.upgradeReasons,
    });
  }
  if (validation.status !== "valid"
    || categoryPublishingError({ ...requirementInput, title: updatedSnapshot.title })
    || giftPublicationError(requirementInput)) {
    console.error("[invitation publication] Content validation failed", { validation: validation.status });
    throw new PublicationManagementError("invalid");
  }
  if (updatedSnapshot.bilingual && entitlement.data.package_id !== "luxury") {
    const due = getPaymentPlan("luxury").amount - getPaymentPlan(entitlement.data.package_id).amount;
    throw new PublicationManagementError("upgrade_required", {
      publicationId: publication.id, currentPlan: entitlement.data.package_id,
      minimumPlan: "luxury", requiredAmount: due,
      upgradeReasons: [{ kind: "module", id: "bilingualInvitation", minimumPlan: "luxury" }],
    });
  }
  const assetPaths = collectManagedAssetPaths(updatedSnapshot);
  const { data, error } = await admin.rpc("update_invitation_publication_snapshot", {
    p_publication_id: publication.id,
    p_invitation_id: invitationUuid,
    p_owner_id: ownerId,
    p_expected_updated_at: request.expectedUpdatedAt,
    p_snapshot: updatedSnapshot,
    p_required_plan: updatedSnapshot.bilingual ? "luxury" : validation.minimumPlan,
  });
  if (error) {
    console.error("[invitation publication] Snapshot update rejected", { code: error.code });
    if (error.code === "40001") throw new PublicationManagementError("conflict");
    if (error.code === "42501") throw new PublicationManagementError("entitlement_expired");
    if (error.code === "P0002") throw new PublicationManagementError("not_found");
    if (error.code === "23514" && error.message?.includes("higher plan")) {
      throw new PublicationManagementError("upgrade_required", {
        publicationId: publication.id, currentPlan: entitlement.data.package_id,
        minimumPlan: validation.minimumPlan,
        requiredAmount: getPaymentPlan(validation.minimumPlan).amount - getPaymentPlan(entitlement.data.package_id).amount,
      });
    }
    if (["22023", "23514"].includes(error.code ?? "")) throw new PublicationManagementError("invalid");
    throw new PublicationManagementError("unavailable");
  }
  const result = z.object({
    publication_id: z.string().uuid(),
    invitation_id: z.string().uuid(),
    slug: z.string(),
    updated_at: z.string().datetime({ offset: true }),
    published_at: z.string().datetime({ offset: true }),
    expires_at: z.string().datetime({ offset: true }).nullable(),
    status: z.enum(["published", "unpublished"]),
  }).parse(data);
  if (result.publication_id !== publication.id || result.invitation_id !== invitationUuid || result.slug !== publication.slug) {
    throw new PublicationManagementError("unavailable");
  }
  const { data: fresh, error: freshError } = await client.from("invitation_publications").select("*")
    .eq("id", publication.id).eq("invitation_id", invitationUuid).eq("owner_id", ownerId).maybeSingle();
  if (freshError || !fresh) throw new PublicationManagementError("unavailable");
  const updated = publicationSchema.parse(fresh);
  if (updated.updated_at !== result.updated_at || updated.asset_paths.length !== assetPaths.length
    || assetPaths.some((path) => !updated.asset_paths.includes(path))) throw new PublicationManagementError("unavailable");
  return withEntitlement(updated, entitlement.data);
}

export async function findOwnerPublicationBySlug(slug: string): Promise<InvitationPublication | null> {
  const { client, ownerId } = await ownerClient();
  const { data, error } = await client.from("invitation_publications").select("*")
    .eq("owner_id", ownerId).eq("slug", slug).maybeSingle();
  if (error) throw new Error("Could not load publication.", { cause: error });
  return data ? publicationSchema.parse(data) : null;
}

const pendingRequestSchema = z.object({
  invitationId: z.string().uuid(),
  slug: z.string().refine(isValidWeddingSlug),
  plan: z.enum(["basic", "premium", "luxury"]),
  assetMap: z.record(z.string(), z.string()),
  expectedUpdatedAt: z.string().datetime({ offset: true }),
  bilingual: z.boolean().optional(),
}).strict();

export async function preparePendingPublication(input: z.input<typeof pendingRequestSchema>): Promise<string> {
  return (await preparePendingPublicationReservation(input)).id;
}

export async function preparePendingPublicationReservation(input: z.input<typeof pendingRequestSchema>) {
  const request = pendingRequestSchema.parse(input);
  const { client, ownerId } = await measureCheckoutStep("publication.auth", ownerClient);
  const { data, error } = await measureCheckoutStep("publication.read-draft", async () => await client.from("invitations")
    .select("id, owner_id, template_id, title, content, theme_configuration, updated_at")
    .eq("id", request.invitationId).eq("owner_id", ownerId).maybeSingle());
  if (error) throw new Error("Could not load invitation.", { cause: error });
  if (!data) throw new Error("Invitation not found.");
  const row = cloudRowSchema.parse(data);
  if (row.updated_at !== request.expectedUpdatedAt) throw new Error("Invitation changed; save it again before preparing publication.");
  if (categoryPublishingError(row)) throw new Error("Invitation content is invalid.");
  const effective = cloudRowSchema.parse(resolveEffectiveInvitation(row));
  if (request.bilingual && request.plan !== "luxury") {
    throw new Error("Bilingual publishing requires Luxury.");
  }
  if (validateInvitationPlan(effective, request.plan).status !== "valid") {
    throw new Error("Invitation features are not covered by the selected plan.");
  }
  const giftError = giftPublicationError(effective);
  if (giftError) throw new Error(giftError);
  const { assetPaths } = createPublicInvitationSnapshot(effective, request.assetMap);
  const admin = adminSupabase();
  if (!admin) throw new Error("Publication preparation is not configured.");
  await measureCheckoutStep("publication.asset-validation", () => forEachCheckoutAsset(assetPaths, async (path) => {
    const result = await admin.storage.from("invitation-assets").info(path);
    if (result.error || !result.data) throw new Error("Could not verify an invitation asset.", { cause: result.error });
  }));
  const result = await measureCheckoutStep("publication.reserve-snapshot", async () => await admin.rpc("prepare_pending_publication", {
    p_invitation_id: row.id, p_owner_id: ownerId, p_slug: request.slug, p_plan_key: request.plan,
    p_content_snapshot: { ...effective, bilingual: request.bilingual === true },
    p_theme_snapshot: effective.theme_configuration,
    p_asset_map: request.assetMap, p_expected_updated_at: request.expectedUpdatedAt,
  }));
  if (result.error) throw new Error("Could not prepare publication.", { cause: result.error });
  return { id: z.string().uuid().parse(result.data), client, ownerId };
}
