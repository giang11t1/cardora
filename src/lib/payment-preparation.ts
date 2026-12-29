import "server-only";
import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { categoryAwareCloudRowSchema as cloudRowSchema } from "@/lib/cloud-invitation";
import { categoryPublishingError } from "@/lib/publishing-validation";
import { createPublicInvitationSnapshot } from "@/lib/publication-snapshot";
import { getPaymentPlan, type PaymentPlanKey } from "@/lib/payment-plans";
import { isValidWeddingSlug } from "@/lib/wedding-slug";
import { giftPublicationError, validateInvitationPlan, type PlanUpgradeDetails } from "@/lib/invitation-requirements";
import { resolveEffectiveInvitation } from "@/lib/effective-invitation";
import { forEachCheckoutAsset, measureCheckoutStep } from "@/lib/checkout-performance";

const requestSchema = z.object({
  invitationId: z.string().uuid(),
  plan: z.enum(["basic", "premium", "luxury"]),
  slug: z.string().refine(isValidWeddingSlug),
  assetMap: z.record(z.string(), z.string()),
  expectedUpdatedAt: z.string().datetime({ offset: true }),
  bilingual: z.boolean().optional(),
}).strict();

const resultSchema = z.object({
  id: z.string().uuid(),
  user_id: z.string().uuid(),
  invitation_id: z.string().uuid(),
  plan_key: z.enum(["basic", "premium", "luxury"]),
  wedding_slug: z.string(),
  expires_at: z.string().datetime({ offset: true }),
  status: z.literal("active"),
});

export type PreparePaymentInput = z.input<typeof requestSchema>;
export type PaymentPreparation = {
  id: string;
  plan: PaymentPlanKey;
  amount: number;
  currency: "VND";
  slug: string;
  expiresAt: string;
};

export class PaymentPreparationError extends Error {
  constructor(
    public readonly code: "unauthorized" | "not_found" | "invalid" | "conflict" | "stale" | "unavailable" | "plan_upgrade_required",
    message: string,
    options?: ErrorOptions,
    public readonly details?: PlanUpgradeDetails,
  ) {
    super(message, options);
  }
}

export async function preparePayment(input: PreparePaymentInput): Promise<PaymentPreparation> {
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) throw new PaymentPreparationError("invalid", "Invalid preparation request.");
  const { invitationId, plan: planKey, slug, assetMap, expectedUpdatedAt, bilingual } = parsed.data;
  const plan = getPaymentPlan(planKey);
  const session = await serverSupabase();
  if (!session) throw new PaymentPreparationError("unavailable", "Account service is not configured.");
  const { data: { user }, error: authError } = await session.auth.getUser();
  if (authError || !user) throw new PaymentPreparationError("unauthorized", "Sign in to prepare a payment.");

  const { data: row, error: readError } = await session.from("invitations")
    .select("id, owner_id, template_id, title, content, theme_configuration, updated_at")
    .eq("id", invitationId).eq("owner_id", user.id).maybeSingle();
  if (readError) throw new PaymentPreparationError("unavailable", "Could not read invitation.", { cause: readError });
  if (!row || row.owner_id !== user.id) throw new PaymentPreparationError("not_found", "Invitation not found.");
  const invitation = cloudRowSchema.safeParse(row);
  if (!invitation.success || categoryPublishingError(invitation.data)) {
    throw new PaymentPreparationError("invalid", "Invitation content is invalid.");
  }
  if (invitation.data.updated_at !== expectedUpdatedAt) throw new PaymentPreparationError("stale", "Invitation has changed since it was saved.");
  let effective;
  try {
    effective = cloudRowSchema.parse(resolveEffectiveInvitation(invitation.data));
  } catch (error) {
    throw new PaymentPreparationError("invalid", "Invitation draft cannot be resolved.", { cause: error });
  }

  const entitlement = validateInvitationPlan(effective, plan.key);
  if (entitlement.status === "invalid") {
    throw new PaymentPreparationError("invalid", "Invitation requirements are invalid or cannot be classified.");
  }
  if (bilingual && planKey !== "luxury") {
    throw new PaymentPreparationError("plan_upgrade_required", "Bilingual publishing requires Luxury.", undefined, {
      selectedPlan: planKey,
      minimumPlan: "luxury",
      requiredAmount: getPaymentPlan("luxury").amount,
      imageCount: entitlement.status === "valid" ? entitlement.imageCount : entitlement.details.imageCount,
      upgradeReasons: [{ kind: "module", id: "bilingualInvitation", minimumPlan: "luxury" }],
    });
  }
  if (entitlement.status === "upgrade_required") {
    throw new PaymentPreparationError(
      "plan_upgrade_required",
      "The selected plan does not include all active invitation requirements.",
      undefined,
      entitlement.details,
    );
  }
  const giftError = giftPublicationError(effective);
  if (giftError) throw new PaymentPreparationError("invalid", giftError);

  let assetPaths: string[];
  try {
    ({ assetPaths } = createPublicInvitationSnapshot(effective, assetMap));
  } catch (error) {
    throw new PaymentPreparationError("invalid", "Invitation assets or publication content are invalid.", { cause: error });
  }
  const admin = adminSupabase();
  if (!admin) throw new PaymentPreparationError("unavailable", "Payment preparation service is not configured.");
  await measureCheckoutStep("legacy.asset-validation", () => forEachCheckoutAsset(assetPaths, async (path) => {
    const { data, error } = await admin.storage.from("invitation-assets").info(path);
    if (error) {
      if (error.status === 404) throw new PaymentPreparationError("invalid", "An uploaded invitation asset is missing.", { cause: error });
      throw new PaymentPreparationError("unavailable", "Could not verify uploaded invitation assets.", { cause: error });
    }
    if (!data) throw new PaymentPreparationError("unavailable", "Could not verify uploaded invitation assets.");
  }));

  const batchId = crypto.randomUUID();
  const protectedMap = Object.fromEntries(Object.entries(assetMap).map(([key, path]) => [key, `${batchId}/${path}`]));
  const { error: beginError } = await admin.rpc("begin_preparation_assets", {
    p_id: batchId, p_user_id: user.id, p_invitation_id: invitationId, p_asset_map: protectedMap,
  });
  if (beginError) throw new PaymentPreparationError("unavailable", "Could not prepare invitation assets.", { cause: beginError });

  await measureCheckoutStep("legacy.asset-protection", () => forEachCheckoutAsset(assetPaths, async (path) => {
    const protectedPath = `${batchId}/${path}`;
    const { error } = await admin.storage.from("invitation-assets").copy(path, protectedPath, {
      destinationBucket: "payment-preparation-assets",
    });
    if (error) throw new PaymentPreparationError("unavailable", "Could not protect invitation assets.", { cause: error });
    const verified = await admin.storage.from("payment-preparation-assets").info(protectedPath);
    if (verified.error || !verified.data) {
      throw new PaymentPreparationError("unavailable", "Could not verify protected invitation assets.", { cause: verified.error });
    }
  }));

  const { data, error } = await admin.rpc("finalize_preparation_assets", {
    p_batch_id: batchId,
    p_user_id: user.id,
    p_invitation_id: invitationId,
    p_plan_key: plan.key,
    p_slug: slug,
    p_snapshot: { ...effective, effective_snapshot_version: 1, gift_entitlement_version: 1, branding_entitlement_version: 1 },
    p_entitlement_version: 1,
  }).single();
  if (error) {
    if (error.code === "23505") throw new PaymentPreparationError("conflict", "Wedding slug is already reserved or in use.", { cause: error });
    if (error.code === "P0002") throw new PaymentPreparationError("not_found", "Invitation not found.", { cause: error });
    if (error.code === "40001") throw new PaymentPreparationError("stale", "Invitation has changed since it was saved.", { cause: error });
    throw new PaymentPreparationError("unavailable", "Could not reserve the wedding slug.", { cause: error });
  }
  const result = resultSchema.parse(data);
  if (result.user_id !== user.id || result.invitation_id !== invitationId || result.plan_key !== plan.key || result.wedding_slug !== slug) {
    throw new PaymentPreparationError("unavailable", "Invalid preparation returned by database.");
  }
  return { id: result.id, plan: plan.key, amount: plan.amount, currency: plan.currency, slug: result.wedding_slug, expiresAt: result.expires_at };
}
