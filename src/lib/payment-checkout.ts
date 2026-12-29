import "server-only";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { payosClient, partnerCommissionCheckoutEnabled } from "@/lib/payos";
import { adminSupabase } from "@/lib/supabase/admin";
import { findPaymentOrder } from "@/lib/payment-repository";
import { getPaymentPlan } from "@/lib/payment-plans";
import { serverSupabase } from "@/lib/supabase/server";
import { categoryAwareCloudRowSchema as cloudRowSchema } from "@/lib/cloud-invitation";
import { categoryPublishingError } from "@/lib/publishing-validation";
import { validateInvitationPlan, type PlanUpgradeDetails } from "@/lib/invitation-requirements";
import { vietQrAccountNumber } from "@/lib/payment-vietqr";
import { paymentTransferDetailsSchema } from "@/lib/payment-transfer-details";
import { paymentBankName } from "@/lib/payment-bank";
import { canAccessInvitation } from "@/lib/partner-invitation-access";
import { configuredSiteOrigin } from "@/lib/site-metadata";
import { measureCheckoutStep } from "@/lib/checkout-performance";

const claimSchema = z.object({
  order_id: z.string().uuid(),
  created: z.boolean(),
  qr_code: z.string().nullable(),
});

export class PaymentCheckoutError extends Error {
  constructor(
    public readonly code: "not_found" | "conflict" | "unavailable" | "plan_upgrade_required",
    public readonly details?: PlanUpgradeDetails,
  ) {
    super(code);
  }
}

type CheckoutClaim = z.infer<typeof claimSchema>;

function payosContext() {
  let baseUrl: URL;
  let provider: ReturnType<typeof payosClient>;
  try {
    baseUrl = new URL(configuredSiteOrigin());
    if (!["http:", "https:"].includes(baseUrl.protocol) || (process.env.NODE_ENV === "production" && baseUrl.protocol !== "https:")
      || baseUrl.username || baseUrl.password
      || (baseUrl.hostname !== "[::1]" && !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/i.test(baseUrl.hostname))) {
      throw new Error();
    }
    provider = payosClient();
  } catch {
    throw new PaymentCheckoutError("unavailable");
  }
  return { provider, returnUrl: new URL("/", baseUrl).toString() };
}

async function checkoutForOrder(
  orderId: string, userId: string, claim: CheckoutClaim, expectedPlan: string | undefined,
  context: ReturnType<typeof payosContext>,
) {
  const admin = adminSupabase();
  if (!admin) throw new PaymentCheckoutError("unavailable");
  const order = await findPaymentOrder(orderId, userId);
  if (!order || order.status !== "pending" || order.fulfillment_status !== "pending") {
    throw new PaymentCheckoutError("conflict");
  }
  if (!await canAccessInvitation(order.invitation_id, userId)) throw new PaymentCheckoutError("not_found");
  if (partnerCommissionCheckoutEnabled(context.provider)) {
    const live = await admin.rpc("mark_partner_live_checkout", { p_order: order.id, p_user: userId });
    if (live.error) {
      console.error("[partner commission] live checkout verification failed", live.error.code);
      throw new PaymentCheckoutError("unavailable");
    }
  }
  const upgrade = order.upgrade_from_plan != null;
  const amountValid = upgrade
    ? order.upgrade_expected_amount === order.amount && order.amount > 0
    : !!expectedPlan && order.plan_key === expectedPlan
      && (claim.created ? order.amount === getPaymentPlan(expectedPlan).amount : order.amount > 0);
  if (!amountValid || order.currency !== "VND") throw new PaymentCheckoutError("conflict");
  const expiresAt = Math.floor(new Date(order.expires_at).getTime() / 1000);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Math.floor(Date.now() / 1000)) {
    throw new PaymentCheckoutError("conflict");
  }

  const { provider, returnUrl } = context;

  if (!claim.created) {
    try {
      const [current, { data: saved, error }] = await Promise.all([
        provider.paymentRequests.get(order.provider_order_code),
        admin.from("payment_orders").select("provider_transfer_details")
          .eq("id", order.id).eq("user_id", userId).maybeSingle(),
      ]);
      if (current.orderCode !== order.provider_order_code || current.amount !== order.amount) throw new PaymentCheckoutError("conflict");
      if (!order.provider_payment_link_id || !order.checkout_url || !claim.qr_code) throw new PaymentCheckoutError("unavailable");
      if (current.id !== order.provider_payment_link_id || current.status !== "PENDING") throw new PaymentCheckoutError("conflict");
      if (error || !saved) throw new PaymentCheckoutError("unavailable");
      const raw = z.object({ provider_transfer_details: z.unknown().optional() }).parse(saved).provider_transfer_details;
      const details = raw == null ? null : paymentTransferDetailsSchema.parse(raw);
      if (details && (details.orderCode !== order.provider_order_code || details.paymentLinkId !== current.id
        || details.amount !== order.amount)) throw new PaymentCheckoutError("conflict");
      return { orderId: order.id, orderCode: order.provider_order_code, amount: order.amount, currency: order.currency,
        checkoutUrl: order.checkout_url, qrCode: claim.qr_code,
        accountNumber: details?.accountNumber ?? vietQrAccountNumber(claim.qr_code),
        bin: details?.bin ?? null, bankName: details ? await paymentBankName(details.bin, 250) : null,
        accountName: details?.accountName ?? null, description: details?.description ?? null,
        expiresAt: order.expires_at, status: order.status };
    } catch (error) {
      if (error instanceof PaymentCheckoutError) throw error;
      throw new PaymentCheckoutError("unavailable");
    }
  }

  try {
    const link = await measureCheckoutStep("payos.create", () => provider.paymentRequests.create({
      orderCode: order.provider_order_code, amount: order.amount, description: "Cardora checkout",
      cancelUrl: returnUrl, returnUrl, expiredAt: expiresAt,
    }));
    if (link.orderCode !== order.provider_order_code || link.amount !== order.amount || link.currency !== order.currency
      || link.status !== "PENDING" || !link.paymentLinkId || !link.qrCode || !link.checkoutUrl
      || (link.expiredAt !== undefined && link.expiredAt !== expiresAt)
      || new URL(link.checkoutUrl).protocol !== "https:") throw new Error("Invalid payment link.");
    const parsedDetails = paymentTransferDetailsSchema.safeParse({
      orderCode: link.orderCode, paymentLinkId: link.paymentLinkId, amount: link.amount,
      bin: link.bin, accountName: link.accountName, accountNumber: link.accountNumber, description: link.description,
    });
    if (!parsedDetails.success) console.warn("[payment checkout] Provider transfer details unavailable");
    const details = parsedDetails.success ? parsedDetails.data : null;
    const [{ error }, bankName] = await Promise.all([
      measureCheckoutStep("order.persist-link", async () => await admin.rpc("store_prepared_payment_link_details", {
        p_order_id: order.id, p_user_id: userId, p_link_id: link.paymentLinkId, p_checkout_url: link.checkoutUrl,
        p_qr_code: link.qrCode, p_expires_at: order.expires_at,
        p_transfer_details: details,
      })),
      details ? measureCheckoutStep("bank.optional-directory", () => paymentBankName(details.bin, 250)) : Promise.resolve(null),
    ]);
    if (error) throw new Error("Could not save payment link.", { cause: error });
    const accountNumber = typeof link.accountNumber === "string" && /^[a-z0-9]{1,32}$/i.test(link.accountNumber)
      ? link.accountNumber : vietQrAccountNumber(link.qrCode);
    return { orderId: order.id, orderCode: order.provider_order_code, amount: order.amount, currency: order.currency,
      checkoutUrl: link.checkoutUrl, qrCode: link.qrCode, accountNumber,
      bin: details?.bin ?? null, bankName,
      accountName: details?.accountName ?? null, description: details?.description ?? null,
      expiresAt: order.expires_at, status: order.status };
  } catch {
    let current: Awaited<ReturnType<typeof provider.paymentRequests.get>>;
    try {
      current = await provider.paymentRequests.get(order.provider_order_code);
    } catch {
      throw new PaymentCheckoutError("unavailable");
    }
    if (current.orderCode !== order.provider_order_code || current.amount !== order.amount) {
      throw new PaymentCheckoutError("conflict");
    }
    throw new PaymentCheckoutError("unavailable");
  }
}

export async function createPreparedCheckout(preparationId: string, userId: string, kind?: "preparation" | "publication" | "upgrade") {
  const session = await serverSupabase();
  if (!session) throw new PaymentCheckoutError("unavailable");
  const { data: { user }, error: authError } = await measureCheckoutStep("create.auth", () => session.auth.getUser());
  if (authError || !user || user.id !== userId) throw new PaymentCheckoutError("not_found");

  const { data: rawPreparation, error: preparationError } = kind && kind !== "preparation" ? { data: null, error: null } : await session.from("payment_preparations")
    .select("id, user_id, invitation_id, plan_key, payment_order_id, status, content_snapshot")
    .eq("id", preparationId).eq("user_id", userId).maybeSingle();
  if (preparationError) throw new PaymentCheckoutError("unavailable");
  if (rawPreparation) {
    const preparationSchema = z.object({
      id: z.string().uuid(), user_id: z.string().uuid(), invitation_id: z.string().uuid(),
      plan_key: z.enum(["basic", "premium", "luxury"]), payment_order_id: z.string().uuid().nullable(),
      status: z.enum(["active", "expired", "released"]), content_snapshot: z.unknown(),
    });
    const preparation = preparationSchema.safeParse(rawPreparation);
    if (!preparation.success || preparation.data.id !== preparationId || preparation.data.user_id !== userId) {
      throw new PaymentCheckoutError("not_found");
    }
    const snapshot = cloudRowSchema.safeParse(preparation.data.content_snapshot);
    if (!snapshot.success || snapshot.data.id !== preparation.data.invitation_id || snapshot.data.owner_id !== userId
      || categoryPublishingError(snapshot.data)) {
      throw new PaymentCheckoutError("conflict");
    }
    const currentGiftRules = z.object({ gift_entitlement_version: z.literal(1) }).safeParse(preparation.data.content_snapshot).success;
    const currentBrandingRules = z.object({ branding_entitlement_version: z.literal(1) }).safeParse(preparation.data.content_snapshot).success;
    const protectedInvitation = currentBrandingRules ? snapshot.data : {
      ...snapshot.data, theme_configuration: { ...snapshot.data.theme_configuration, removeBranding: false },
    };
    const entitlement = validateInvitationPlan(protectedInvitation, preparation.data.plan_key, !currentGiftRules);
    if (entitlement.status === "invalid") throw new PaymentCheckoutError("conflict");
    if (entitlement.status === "upgrade_required") {
      throw new PaymentCheckoutError("plan_upgrade_required", entitlement.details);
    }
    const admin = adminSupabase();
    if (!admin) throw new PaymentCheckoutError("unavailable");
    const plan = getPaymentPlan(preparation.data.plan_key);
    const context = payosContext();
    let claim: CheckoutClaim | undefined;
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data, error } = await admin.rpc("create_prepared_payment_order", {
        p_preparation_id: preparationId, p_user_id: userId,
        p_order_code: randomInt(10_000_000_000_000, 100_000_000_000_000), p_amount: plan.amount,
      });
      if (!error) { claim = claimSchema.parse(data); break; }
      if (error.code === "23505") continue;
      if (error.code === "P0002") throw new PaymentCheckoutError("not_found");
      if (error.code === "23514") throw new PaymentCheckoutError("conflict");
      throw new PaymentCheckoutError("unavailable");
    }
    if (!claim) throw new PaymentCheckoutError("unavailable");
    return checkoutForOrder(claim.order_id, userId, claim, plan.key, context);
  }

  const { data: rawOperation, error: operationError } = kind && kind !== "publication" ? { data: null, error: null } : await session.from("pending_publication_operations")
    .select("id, owner_id, plan_key, status").eq("id", preparationId).eq("owner_id", userId).maybeSingle();
  if (operationError) throw new PaymentCheckoutError("unavailable");
  if (rawOperation) {
    const operation = z.object({
      id: z.string().uuid(), owner_id: z.string().uuid(), plan_key: z.enum(["basic", "premium", "luxury"]),
      status: z.enum(["reserved", "expired", "released", "consumed"]),
    }).safeParse(rawOperation);
    if (!operation.success || operation.data.status !== "reserved") throw new PaymentCheckoutError("conflict");
    const admin = adminSupabase();
    if (!admin) throw new PaymentCheckoutError("unavailable");
    const context = payosContext();
    let claim: CheckoutClaim | undefined;
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data, error } = await admin.rpc("create_pending_publication_payment_order", {
        p_operation_id: operation.data.id, p_owner_id: userId,
        p_order_code: randomInt(10_000_000_000_000, 100_000_000_000_000),
      });
      if (!error) { claim = claimSchema.parse(data); break; }
      if (error.code === "23505") continue;
      if (error.code === "P0002") throw new PaymentCheckoutError("not_found");
      if (error.code === "23514") throw new PaymentCheckoutError("conflict");
      throw new PaymentCheckoutError("unavailable");
    }
    if (!claim) throw new PaymentCheckoutError("unavailable");
    return checkoutForOrder(claim.order_id, userId, claim, operation.data.plan_key, context);
  }

  const context = payosContext();
  const order = await findPaymentOrder(preparationId, userId);
  if (!order?.upgrade_from_plan || !order.publication_id) throw new PaymentCheckoutError("not_found");
  const admin = adminSupabase();
  if (!admin) throw new PaymentCheckoutError("unavailable");
  const { data: rawCheckout, error: checkoutError } = await admin.from("payment_orders")
    .select("provider_qr_code").eq("id", order.id).eq("user_id", userId).maybeSingle();
  if (checkoutError) throw new PaymentCheckoutError("unavailable");
  const qrCode = z.string().nullable().safeParse((rawCheckout as { provider_qr_code?: unknown } | null)?.provider_qr_code);
  if (!qrCode.success) throw new PaymentCheckoutError("unavailable");
  return checkoutForOrder(order.id, userId, {
    order_id: order.id, created: !order.provider_payment_link_id, qr_code: qrCode.data,
  }, undefined, context);
}
