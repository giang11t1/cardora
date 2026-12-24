import "server-only";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { preparePendingPublication } from "@/lib/invitation-publications-repository";
import { getPaymentPlan } from "@/lib/payment-plans";
import { findPaymentOrder } from "@/lib/payment-repository";
import { serverSupabase } from "@/lib/supabase/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { payosClient } from "@/lib/payos";
import { canAccessInvitation } from "@/lib/partner-invitation-access";
import { configuredSiteOrigin } from "@/lib/site-metadata";

export class PublicationPaymentPreparationError extends Error {
  constructor(
    public readonly code: "unauthorized" | "not_found" | "invalid" | "conflict" | "unavailable" | "plan_upgrade_required",
    public readonly details?: { selectedPlan: string; minimumPlan: string; requiredAmount: number; imageCount: number;
      upgradeReasons: { kind: "module"; id: "bilingualInvitation"; minimumPlan: "luxury" }[] },
  ) {
    super(code);
  }
}

function validateCheckoutConfiguration() {
  try {
    const url = new URL(configuredSiteOrigin());
    const validHost = url.hostname === "[::1]"
      || /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/i.test(url.hostname);
    if (!["http:", "https:"].includes(url.protocol)
      || (process.env.NODE_ENV === "production" && url.protocol !== "https:")
      || url.username || url.password || !validHost) throw new Error();
    payosClient();
  } catch {
    throw new PublicationPaymentPreparationError("unavailable");
  }
}

export async function preparePublicationPayment(input: {
  invitationId: string;
  plan: "basic" | "premium" | "luxury";
  slug: string;
  assetMap: Record<string, string>;
  expectedUpdatedAt: string;
  bilingual?: boolean;
}) {
  const plan = getPaymentPlan(input.plan);
  if (input.bilingual && input.plan !== "luxury") {
    throw new PublicationPaymentPreparationError("plan_upgrade_required", {
      selectedPlan: input.plan, minimumPlan: "luxury", requiredAmount: getPaymentPlan("luxury").amount,
      imageCount: 0, upgradeReasons: [{ kind: "module", id: "bilingualInvitation", minimumPlan: "luxury" }],
    });
  }
  try {
    const operationId = await preparePendingPublication(input);
    const session = await serverSupabase();
    if (!session) throw new PublicationPaymentPreparationError("unavailable");
    const { data: { user }, error: authError } = await session.auth.getUser();
    if (authError || !user) throw new PublicationPaymentPreparationError("unauthorized");
    const { data, error } = await session.from("pending_publication_operations")
      .select("id, owner_id, plan_key, slug, expires_at").eq("id", operationId).eq("owner_id", user.id).maybeSingle();
    if (error) throw new PublicationPaymentPreparationError("unavailable");
    const operation = z.object({
      id: z.string().uuid(), owner_id: z.string().uuid(), plan_key: z.enum(["basic", "premium", "luxury"]),
      slug: z.string(), expires_at: z.string().datetime({ offset: true }),
    }).safeParse(data);
    if (!operation.success || operation.data.plan_key !== plan.key) {
      throw new PublicationPaymentPreparationError("unavailable");
    }
    return {
      id: operation.data.id, plan: plan.key, amount: plan.amount, currency: plan.currency,
      slug: operation.data.slug, expiresAt: operation.data.expires_at,
    };
  } catch (error) {
    if (error instanceof PublicationPaymentPreparationError) throw error;
    if (error instanceof z.ZodError) throw new PublicationPaymentPreparationError("invalid");
    const message = error instanceof Error ? error.message : "";
    const causeCode = error instanceof Error && error.cause && typeof error.cause === "object"
      ? (error.cause as { code?: unknown }).code : undefined;
    if (causeCode === "23505") throw new PublicationPaymentPreparationError("conflict");
    if (causeCode === "P0002") throw new PublicationPaymentPreparationError("not_found");
    if (causeCode === "40001") throw new PublicationPaymentPreparationError("conflict");
    if (message.includes("Authentication is required")) throw new PublicationPaymentPreparationError("unauthorized");
    if (message.includes("Invitation not found")) throw new PublicationPaymentPreparationError("not_found");
    if (message.includes("Bilingual publishing requires Luxury")) {
      throw new PublicationPaymentPreparationError("plan_upgrade_required", {
        selectedPlan: input.plan, minimumPlan: "luxury", requiredAmount: getPaymentPlan("luxury").amount,
        imageCount: 0, upgradeReasons: [{ kind: "module", id: "bilingualInvitation", minimumPlan: "luxury" }],
      });
    }
    if (message.includes("changed; save it again")) throw new PublicationPaymentPreparationError("conflict");
    if (message.includes("invalid") || message.includes("not covered") || message.includes("slug")) {
      throw new PublicationPaymentPreparationError("invalid");
    }
    if (message.includes("reserved or in use")) throw new PublicationPaymentPreparationError("conflict");
    throw new PublicationPaymentPreparationError("unavailable");
  }
}

export async function preparePublicationUpgrade(input: {
  publicationId: string;
  targetPlan: "basic" | "premium" | "luxury";
}) {
  const session = await serverSupabase();
  if (!session) throw new PublicationPaymentPreparationError("unavailable");
  const { data: { user }, error: authError } = await session.auth.getUser();
  if (authError || !user) throw new PublicationPaymentPreparationError("unauthorized");
  const admin = adminSupabase();
  if (!admin) throw new PublicationPaymentPreparationError("unavailable");
  validateCheckoutConfiguration();
  const { data: rawPublication, error: publicationError } = await admin.from("invitation_publications")
    .select("id, owner_id, invitation_id, slug, status, legacy")
    .eq("id", input.publicationId).eq("owner_id", user.id).maybeSingle();
  if (publicationError) throw new PublicationPaymentPreparationError("unavailable");
  const publication = z.object({
    id: z.string().uuid(), owner_id: z.string().uuid(), invitation_id: z.string().uuid(),
    slug: z.string(), status: z.enum(["published", "unpublished"]), legacy: z.boolean(),
  }).safeParse(rawPublication);
  if (!publication.success) throw new PublicationPaymentPreparationError("not_found");
  if (!await canAccessInvitation(publication.data.invitation_id, user.id)) throw new PublicationPaymentPreparationError("not_found");
  if (publication.data.status !== "published" || publication.data.legacy) {
    throw new PublicationPaymentPreparationError("conflict");
  }
  const { data: rawEntitlement, error: entitlementError } = await admin.from("invitation_publication_entitlements")
    .select("package_id, status, expires_at")
    .eq("publication_id", publication.data.id).eq("owner_id", user.id).eq("invitation_id", publication.data.invitation_id)
    .eq("source", "payment").maybeSingle();
  if (entitlementError) throw new PublicationPaymentPreparationError("unavailable");
  const entitlement = z.object({
    package_id: z.enum(["basic", "premium", "luxury"]), status: z.string(), expires_at: z.string(),
  }).safeParse(rawEntitlement);
  if (!entitlement.success || entitlement.data.status !== "active"
    || !Number.isFinite(Date.parse(entitlement.data.expires_at)) || Date.parse(entitlement.data.expires_at) <= Date.now()) {
    throw new PublicationPaymentPreparationError("conflict");
  }
  const from = getPaymentPlan(entitlement.data.package_id);
  const target = getPaymentPlan(input.targetPlan);
  const rank = ["basic", "premium", "luxury"];
  if (rank.indexOf(target.key) <= rank.indexOf(from.key)) throw new PublicationPaymentPreparationError("invalid");
  const amount = target.amount - from.amount;
  let orderId: string | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error } = await admin.rpc("create_publication_upgrade_payment_order", {
      p_publication_id: publication.data.id, p_owner_id: user.id, p_target_plan: target.key,
      p_order_code: randomInt(10_000_000_000_000, 100_000_000_000_000),
    });
    if (!error) {
      orderId = z.object({ order_id: z.string().uuid(), created: z.boolean() }).parse(data).order_id;
      break;
    }
    if (error.code === "23505") continue;
    if (error.code === "P0002") throw new PublicationPaymentPreparationError("not_found");
    if (error.code === "23514") throw new PublicationPaymentPreparationError("conflict");
    throw new PublicationPaymentPreparationError("unavailable");
  }
  if (!orderId) throw new PublicationPaymentPreparationError("unavailable");
  const order = await findPaymentOrder(orderId, user.id);
  if (!order || order.publication_id !== publication.data.id || order.plan_key !== target.key
    || order.upgrade_from_plan !== from.key || order.amount !== amount
    || order.upgrade_expected_amount !== amount || order.wedding_slug !== publication.data.slug) {
    throw new PublicationPaymentPreparationError("unavailable");
  }
  return {
    id: order.id, plan: target.key, amount: order.amount, currency: order.currency,
    slug: order.wedding_slug, expiresAt: order.expires_at,
  };
}
