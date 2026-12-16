import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { adminSupabase } from "@/lib/supabase/admin";
import { findPaymentOrder } from "@/lib/payment-repository";
import { cloudRowSchema } from "@/lib/cloud-invitation";
import { getPaymentPlan } from "@/lib/payment-plans";
import { createPublicInvitationSnapshot } from "@/lib/publication-snapshot";
import { publishingValidationError } from "@/lib/publishing-validation";
import { countInvitationImages, validateInvitationPlan } from "@/lib/invitation-requirements";

const uuid = z.string().uuid();
const claimSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("completed") }),
  z.object({ status: z.literal("processing") }),
  z.object({ status: z.literal("blocked") }),
  z.object({ status: z.literal("claimed"), token: uuid, preparation_id: uuid, lease_expires_at: z.string().datetime({ offset: true }) }),
]);
const preparedSchema = z.object({
  order: z.object({ id: uuid, user_id: uuid, invitation_id: uuid, plan_key: z.enum(["basic", "premium", "luxury"]),
    wedding_slug: z.string(), amount: z.number().int(), currency: z.literal("VND"), status: z.literal("paid"),
    fulfillment_status: z.literal("processing") }),
  preparation: z.object({ id: uuid, payment_order_id: uuid, user_id: uuid, invitation_id: uuid,
    plan_key: z.enum(["basic", "premium", "luxury"]), wedding_slug: z.string(), status: z.literal("active"),
    entitlement_version: z.literal(1).nullable(), content_snapshot: z.unknown(), asset_map: z.record(z.string(), z.string()) }),
  asset_map: z.record(z.string(), z.string()),
});

export class PaymentFulfillmentError extends Error {
  constructor(public readonly code: "not_found" | "ineligible" | "unavailable") {
    super(code);
  }
}

export type PaymentFulfillmentResult =
  | { orderId: string; status: "processing" }
  | { orderId: string; status: "completed"; slug: string };

async function digest(blob: Blob) {
  return createHash("sha256").update(Buffer.from(await blob.arrayBuffer())).digest("hex");
}

export async function fulfillPayment(orderId: string): Promise<PaymentFulfillmentResult> {
  if (process.env.NODE_ENV !== "development") throw new PaymentFulfillmentError("not_found");
  if (!uuid.safeParse(orderId).success) throw new PaymentFulfillmentError("not_found");
  const admin = adminSupabase();
  if (!admin) throw new PaymentFulfillmentError("unavailable");

  const confirmedCompletion = async (): Promise<PaymentFulfillmentResult | null> => {
    const { data, error } = await admin.from("payment_orders").select("user_id").eq("id", orderId).maybeSingle();
    if (error) throw new PaymentFulfillmentError("unavailable");
    const owner = z.object({ user_id: uuid }).safeParse(data);
    if (!owner.success) return null;
    const order = await findPaymentOrder(orderId, owner.data.user_id);
    return order?.status === "paid" && order.fulfillment_status === "completed" && order.fulfilled_at
      ? { orderId, status: "completed", slug: order.wedding_slug } : null;
  };

  const claimResponse = await admin.rpc("claim_payment_fulfillment", { p_order_id: orderId });
  if (claimResponse.error) {
    if (claimResponse.error.code === "P0002") throw new PaymentFulfillmentError("not_found");
    if (claimResponse.error.code === "23514") throw new PaymentFulfillmentError("ineligible");
    throw new PaymentFulfillmentError("unavailable");
  }
  const claimResult = claimSchema.safeParse(claimResponse.data);
  if (!claimResult.success) throw new PaymentFulfillmentError("unavailable");
  const claim = claimResult.data;
  if (claim.status === "processing") return { orderId, status: "processing" };
  if (claim.status === "blocked") throw new PaymentFulfillmentError("ineligible");
  if (claim.status === "completed") {
    const completed = await confirmedCompletion();
    if (!completed) throw new PaymentFulfillmentError("unavailable");
    return completed;
  }

  let failureCode = "preparation_failed";
  try {
    const prepared = await admin.rpc("prepare_payment_fulfillment", { p_order_id: orderId, p_token: claim.token });
    if (prepared.error) throw new Error("Could not load protected preparation.");
    const { order, preparation, asset_map: destinationMap } = preparedSchema.parse(prepared.data);
    const newValidation = preparation.entitlement_version === 1;
    const rowResult = cloudRowSchema.safeParse(preparation.content_snapshot);
    if (!rowResult.success && newValidation) failureCode = "entitlement_invalid";
    if (!rowResult.success) throw new Error("Invalid protected invitation snapshot.");
    const currentBrandingRules = z.object({ branding_entitlement_version: z.literal(1) }).safeParse(preparation.content_snapshot).success;
    const row = currentBrandingRules ? rowResult.data : {
      ...rowResult.data, theme_configuration: { ...rowResult.data.theme_configuration, removeBranding: false },
    };
    const plan = getPaymentPlan(order.plan_key);
    if (order.id !== orderId || preparation.id !== claim.preparation_id || preparation.payment_order_id !== orderId
      || order.user_id !== preparation.user_id || order.invitation_id !== preparation.invitation_id
      || order.plan_key !== preparation.plan_key || order.wedding_slug !== preparation.wedding_slug
      || row.id !== order.invitation_id || row.owner_id !== order.user_id
      || order.amount !== plan.amount || order.currency !== plan.currency
      || Object.keys(destinationMap).length !== Object.keys(preparation.asset_map).length
      || publishingValidationError(row.content.draft, [], row.title)) {
      if (newValidation) failureCode = "entitlement_invalid";
      throw new Error("Invalid protected preparation.");
    }
    if (newValidation) {
      const currentGiftRules = z.object({ gift_entitlement_version: z.literal(1) }).safeParse(preparation.content_snapshot).success;
      const entitlement = validateInvitationPlan(row, order.plan_key, !currentGiftRules);
      if (entitlement.status !== "valid") {
        failureCode = "entitlement_invalid";
        throw new Error("Protected invitation requirements do not match the paid plan.");
      }
    } else if (countInvitationImages(row.content, row.theme_configuration) > plan.imageLimit) {
      throw new Error("Plan image limit exceeded.");
    }
    const { snapshot, assetPaths } = createPublicInvitationSnapshot(row, destinationMap, { legacyBranding: !currentBrandingRules });

    if (!newValidation && order.plan_key === "basic") {
      // Preserve the established publication behavior for preparations created before entitlement validation.
      snapshot.content.wedding.rsvp.enabled = false;
      snapshot.content.wedding.sections.rsvp = false;
      snapshot.content.wedding.gift.enabled = false;
      snapshot.content.wedding.sections.gift = false;
      snapshot.content.draft.visibleSections = snapshot.content.draft.visibleSections.filter((section) => section !== "rsvp" && section !== "gift");
      if (snapshot.theme_configuration.giftSettings) snapshot.theme_configuration.giftSettings.enabled = false;
    }

    failureCode = "asset_copy_failed";
    const protectedBucket = admin.storage.from("payment-preparation-assets");
    const publicationBucket = admin.storage.from("invitation-assets");
    const seen = new Map<string, string>();
    for (const [key, source] of Object.entries(preparation.asset_map)) {
      const destination = destinationMap[key];
      if (!destination || (seen.has(destination) && seen.get(destination) !== source)) throw new Error("Invalid asset mapping.");
      if (seen.has(destination)) continue;
      seen.set(destination, source);
      const original = await protectedBucket.download(source);
      if (original.error || !original.data) throw new Error("Protected asset unavailable.");
      const upload = await publicationBucket.upload(destination, original.data, { upsert: false, contentType: original.data.type || "application/octet-stream" });
      if (upload.error && !["409", "Duplicate"].includes(String(upload.error.statusCode))) {
        // A retry can encounter an object created before a lost upload response.
        const existing = await publicationBucket.download(destination);
        if (existing.error || !existing.data || await digest(existing.data) !== await digest(original.data)) throw new Error("Asset upload failed.");
      } else if (upload.error) {
        const existing = await publicationBucket.download(destination);
        if (existing.error || !existing.data || await digest(existing.data) !== await digest(original.data)) throw new Error("Asset collision.");
      }
    }
    failureCode = "publication_failed";
    const completion = await admin.rpc("complete_payment_fulfillment", {
      p_order_id: orderId, p_token: claim.token, p_snapshot: snapshot, p_asset_paths: assetPaths,
    });
    if (completion.error) throw new Error("Publication failed.");
    const completed = await confirmedCompletion();
    if (!completed) throw new Error("Publication was not confirmed.");
    return completed;
  } catch {
    // A timed-out completion may have committed; never turn that success into a failure.
    let completed: PaymentFulfillmentResult | null = null;
    try { completed = await confirmedCompletion(); }
    catch { /* The failure RPC still checks the claim atomically. */ }
    if (completed) return completed;
    const failed = await admin.rpc("fail_payment_fulfillment", {
      p_order_id: orderId, p_token: claim.token, p_failure_code: failureCode,
    });
    if (failed.error) throw new PaymentFulfillmentError("unavailable");
    throw new PaymentFulfillmentError("unavailable");
  }
}
