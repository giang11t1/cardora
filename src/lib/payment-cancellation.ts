import "server-only";
import { z } from "zod";
import { payosClient } from "@/lib/payos";
import { adminSupabase } from "@/lib/supabase/admin";
import { findPaymentOrder, type PaymentOrder } from "@/lib/payment-repository";

const providerPaymentSchema = z.object({
  id: z.string().min(1),
  orderCode: z.number().int().safe().positive(),
  amount: z.number().int().positive(),
  amountPaid: z.number().int().nonnegative(),
  status: z.enum(["PENDING", "CANCELLED", "UNDERPAID", "PAID", "EXPIRED", "PROCESSING", "FAILED"]),
  transactions: z.array(z.unknown()),
});

export class PaymentCancellationError extends Error {
  constructor(public readonly code: "not_found" | "conflict" | "unavailable") {
    super(code);
  }
}

function verifyProviderPayment(value: unknown, order: PaymentOrder) {
  const parsed = providerPaymentSchema.safeParse(value);
  if (!parsed.success || parsed.data.id !== order.provider_payment_link_id
    || parsed.data.orderCode !== order.provider_order_code || parsed.data.amount !== order.amount) {
    throw new PaymentCancellationError("unavailable");
  }
  if (parsed.data.amountPaid !== 0 || parsed.data.transactions.length !== 0
    || parsed.data.status === "PAID" || parsed.data.status === "UNDERPAID") {
    throw new PaymentCancellationError("conflict");
  }
  return parsed.data;
}

export async function recordVerifiedCancellation(order: PaymentOrder, userId: string, evidence: unknown) {
  const current = verifyProviderPayment(evidence, order);
  if (order.user_id !== userId || (current.status !== "CANCELLED" && current.status !== "EXPIRED")) {
    throw new PaymentCancellationError("unavailable");
  }
  const admin = adminSupabase();
  if (!admin) throw new PaymentCancellationError("unavailable");
  const eventKey = `payos:order:${order.provider_order_code}:${current.status.toLowerCase()}`;
  const { data, error } = await admin.rpc("cancel_verified_payment_order", {
    p_order_id: order.id, p_user_id: userId, p_order_code: current.orderCode,
    p_link_id: current.id, p_amount: current.amount, p_provider_status: current.status,
    p_amount_paid: current.amountPaid, p_event_key: eventKey,
  }).single();
  if (error) throw new PaymentCancellationError("unavailable");
  const result = z.object({ id: z.literal(order.id), status: z.literal(current.status === "CANCELLED" ? "cancelled" : "expired") }).safeParse(data);
  if (!result.success) throw new PaymentCancellationError("unavailable");
  return { orderId: result.data.id, status: result.data.status };
}

export async function cancelPreparedPayment(orderId: string, userId: string) {
  if (process.env.NODE_ENV !== "development") throw new PaymentCancellationError("not_found");
  const order = await findPaymentOrder(orderId, userId);
  if (!order) throw new PaymentCancellationError("not_found");
  if (order.status === "paid" || order.paid_at || order.fulfillment_status !== "pending" || order.fulfilled_at) {
    throw new PaymentCancellationError("conflict");
  }
  if (!["pending", "cancelled", "expired"].includes(order.status) || !order.provider_payment_link_id) {
    throw new PaymentCancellationError("unavailable");
  }
  if (!adminSupabase()) throw new PaymentCancellationError("unavailable");

  let provider: ReturnType<typeof payosClient>;
  try { provider = payosClient(); }
  catch { throw new PaymentCancellationError("unavailable"); }

  let current: ReturnType<typeof verifyProviderPayment>;
  try {
    current = verifyProviderPayment(await provider.paymentRequests.get(order.provider_order_code), order);
  } catch (error) {
    if (error instanceof PaymentCancellationError) throw error;
    throw new PaymentCancellationError("unavailable");
  }

  if (current.status === "PENDING" && order.status === "pending") {
    try {
      await provider.paymentRequests.cancel(order.provider_payment_link_id, "Cardora cancellation");
    } catch {
      // Re-read to resolve a lost cancellation response; never assume success.
    }
    try {
      current = verifyProviderPayment(await provider.paymentRequests.get(order.provider_order_code), order);
    } catch (error) {
      if (error instanceof PaymentCancellationError) throw error;
      throw new PaymentCancellationError("unavailable");
    }
  }

  if (current.status !== "CANCELLED" && current.status !== "EXPIRED") {
    throw new PaymentCancellationError("unavailable");
  }
  return recordVerifiedCancellation(order, userId, current);
}
