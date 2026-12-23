import "server-only";
import { z } from "zod";
import { payosClient } from "@/lib/payos";
import { findPaymentOrder, hasUnresolvedPaymentEvents, recordPaymentEvent, recordVerifiedPayment, type PaymentOrder } from "@/lib/payment-repository";
import { recordVerifiedCancellation } from "@/lib/payment-cancellation";
import { fulfillPayment } from "@/lib/payment-fulfillment";
import { invalidatePartnerFinances } from "@/lib/partner-financial-cache";

const providerSchema = z.object({
  id: z.string().min(1),
  orderCode: z.number().int().safe().positive(),
  amount: z.number().int().positive(),
  amountPaid: z.number().int().nonnegative(),
  amountRemaining: z.number().int().nonnegative(),
  status: z.enum(["PENDING", "CANCELLED", "UNDERPAID", "PAID", "EXPIRED", "PROCESSING", "FAILED"]),
  transactions: z.array(z.object({ reference: z.string().trim().min(1), amount: z.number().int().positive() })),
});

export class PaymentStatusError extends Error {
  constructor(public readonly code: "not_found" | "reconciliation" | "unavailable") {
    super(code);
  }
}

function response(order: PaymentOrder, status: PaymentOrder["status"] | "partially_paid") {
  return {
    orderId: order.id, orderCode: order.provider_order_code, plan: order.plan_key,
    amount: order.amount, status, fulfillmentStatus: order.fulfillment_status, expiresAt: order.expires_at,
    ...(status === "paid" && order.fulfillment_status === "completed" && order.fulfilled_at
      ? { weddingSlug: order.wedding_slug, publicPath: `/w/${encodeURIComponent(order.wedding_slug)}` } : {}),
  };
}

async function flagLatePayment(order: PaymentOrder): Promise<never> {
  await recordPaymentEvent(order.id, `payos:order:${order.provider_order_code}:late-payment`, "payment.late");
  throw new PaymentStatusError("reconciliation");
}

export async function reconcilePaymentStatus(orderId: string, userId: string, transaction?: { reference: string; amount: number; paymentLinkId: string }) {
  const order = await findPaymentOrder(orderId, userId);
  if (!order) throw new PaymentStatusError("not_found");
  if (!order.provider_payment_link_id) throw new PaymentStatusError("unavailable");
  let value: unknown;
  try { value = await payosClient().paymentRequests.get(order.provider_order_code); }
  catch { throw new PaymentStatusError("unavailable"); }
  const parsed = providerSchema.safeParse(value);
  if (!parsed.success) throw new PaymentStatusError("unavailable");
  const provider = parsed.data;
  if (provider.id !== order.provider_payment_link_id || provider.orderCode !== order.provider_order_code
    || provider.amount !== order.amount
    || provider.amountRemaining !== Math.max(0, order.amount - provider.amountPaid)) throw new PaymentStatusError("reconciliation");
  const references = new Set(provider.transactions.map((transaction) => transaction.reference));
  const transactionTotal = provider.transactions.reduce((sum, transaction) => sum + transaction.amount, 0);
  if (references.size !== provider.transactions.length || transactionTotal !== provider.amountPaid) {
    throw new PaymentStatusError("reconciliation");
  }
  if (transaction) {
    if (transaction.paymentLinkId !== order.provider_payment_link_id) throw new PaymentStatusError("reconciliation");
    const matched = provider.transactions.find((item) => item.reference === transaction.reference);
    if (!matched) throw new PaymentStatusError("unavailable");
    if (matched.amount !== transaction.amount) throw new PaymentStatusError("reconciliation");
  }

  if (provider.amountPaid > 0 && ["cancelled", "expired", "failed"].includes(order.status)) {
    return flagLatePayment(order);
  }
  if (provider.amountPaid > order.amount) throw new PaymentStatusError("reconciliation");
  if (provider.status === "PAID") {
    if (provider.amountPaid !== order.amount || provider.transactions.length === 0) throw new PaymentStatusError("reconciliation");
    let verified: PaymentOrder;
    try {
      verified = await recordVerifiedPayment({
        orderCode: provider.orderCode, paymentLinkId: provider.id, amount: provider.amount,
        paidAt: new Date().toISOString(), eventKey: `payos:order:${provider.orderCode}:paid`,
      });
    } catch {
      const latest = await findPaymentOrder(orderId, userId);
      if (latest && ["cancelled", "expired", "failed"].includes(latest.status)) return flagLatePayment(latest);
      throw new PaymentStatusError("unavailable");
    }
    if (verified.status !== "paid") throw new PaymentStatusError("unavailable");
    try {
      if (await hasUnresolvedPaymentEvents(orderId)) throw new PaymentStatusError("reconciliation");
      if (verified.fulfillment_status !== "completed") {
        try { await fulfillPayment(orderId); }
        catch {
          // The claim and order remain durable; return the authoritative state below.
        }
      }
      const latest = await findPaymentOrder(orderId, userId);
      if (!latest || latest.status !== "paid") throw new PaymentStatusError("unavailable");
      if (await hasUnresolvedPaymentEvents(orderId)) throw new PaymentStatusError("reconciliation");
      if (latest.fulfillment_status === "completed") invalidatePartnerFinances();
      return response(latest, "paid");
    } catch (error) {
      if (error instanceof PaymentStatusError) throw error;
      throw new PaymentStatusError("unavailable");
    }
  }
  if (provider.status === "CANCELLED" || provider.status === "EXPIRED") {
    if (provider.amountPaid !== 0 || provider.transactions.length !== 0) throw new PaymentStatusError("reconciliation");
    try { await recordVerifiedCancellation(order, userId, value); }
    catch { throw new PaymentStatusError("unavailable"); }
    const updated = await findPaymentOrder(orderId, userId);
    if (!updated || updated.status !== (provider.status === "CANCELLED" ? "cancelled" : "expired")) {
      throw new PaymentStatusError("unavailable");
    }
    return response(updated, updated.status);
  }
  if (provider.status !== "PENDING" && provider.status !== "UNDERPAID") throw new PaymentStatusError("unavailable");
  if (provider.status === "UNDERPAID" && (provider.amountPaid === 0 || provider.amountPaid === order.amount)) {
    throw new PaymentStatusError("reconciliation");
  }
  if (provider.amountPaid === order.amount) throw new PaymentStatusError("reconciliation");
  const latest = await findPaymentOrder(orderId, userId);
  if (!latest) throw new PaymentStatusError("unavailable");
  if (latest.status !== "pending") {
    if (provider.amountPaid > 0 && ["cancelled", "expired", "failed"].includes(latest.status)) return flagLatePayment(latest);
    throw new PaymentStatusError("reconciliation");
  }
  return response(latest, provider.amountPaid > 0 ? "partially_paid" : "pending");
}
