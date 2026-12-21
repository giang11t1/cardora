import "server-only";
import { z } from "zod";
import { adminSupabase } from "@/lib/supabase/admin";

const paymentOrderSchema = z.object({
  id: z.string().uuid(),
  user_id: z.string().uuid(),
  invitation_id: z.string().uuid(),
  publication_id: z.string().uuid().nullable().optional(),
  plan_key: z.enum(["basic", "premium", "luxury"]),
  upgrade_from_plan: z.enum(["basic", "premium", "luxury"]).nullable().optional(),
  upgrade_expected_amount: z.number().int().positive().nullable().optional(),
  wedding_slug: z.string(),
  amount: z.number().int().positive(),
  currency: z.literal("VND"),
  provider: z.literal("payos"),
  provider_order_code: z.number().int().safe().positive(),
  provider_payment_link_id: z.string().nullable(),
  checkout_url: z.string().nullable(),
  status: z.enum(["pending", "paid", "cancelled", "expired", "failed"]),
  fulfillment_status: z.enum(["pending", "processing", "completed", "failed"]),
  expires_at: z.string(),
  paid_at: z.string().nullable(),
  fulfilled_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export type PaymentOrder = z.infer<typeof paymentOrderSchema>;
export type CreatePaymentOrder = Pick<PaymentOrder,
  "user_id" | "invitation_id" | "plan_key" | "wedding_slug" | "amount" | "provider_order_code" | "expires_at"
> & Partial<Pick<PaymentOrder, "provider_payment_link_id" | "checkout_url">>;
export type VerifiedPayment = {
  orderCode: number;
  paymentLinkId: string;
  amount: number;
  paidAt: string;
  eventKey: string;
};

function client() {
  const admin = adminSupabase();
  if (!admin) throw new Error("Payment repository is not configured.");
  return admin;
}

export async function createPaymentOrder(order: CreatePaymentOrder): Promise<PaymentOrder> {
  const { data, error } = await client().from("payment_orders").insert(order).select("*").single();
  if (error) throw new Error("Could not create payment order.", { cause: error });
  return paymentOrderSchema.parse(data);
}

export async function findPaymentOrder(id: string, userId: string): Promise<PaymentOrder | null> {
  const { data, error } = await client().from("payment_orders").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
  if (error) throw new Error("Could not find payment order.", { cause: error });
  return data ? paymentOrderSchema.parse(data) : null;
}

export async function findPaymentOrderByProviderCode(orderCode: number): Promise<PaymentOrder | null> {
  const { data, error } = await client().from("payment_orders").select("*").eq("provider", "payos").eq("provider_order_code", orderCode).maybeSingle();
  if (error) throw new Error("Could not find payment order.", { cause: error });
  return data ? paymentOrderSchema.parse(data) : null;
}

export async function recordVerifiedPayment(payment: VerifiedPayment): Promise<PaymentOrder> {
  const { data, error } = await client().rpc("record_verified_payment", {
    p_order_code: payment.orderCode, p_link_id: payment.paymentLinkId, p_amount: payment.amount,
    p_paid_at: payment.paidAt, p_event_key: payment.eventKey,
  }).single();
  if (error) throw new Error("Could not record verified payment.", { cause: error });
  return paymentOrderSchema.parse(data);
}

export async function recordPaymentEvent(orderId: string, eventKey: string, eventType: string): Promise<boolean> {
  const { data, error } = await client().rpc("record_payment_event", {
    p_order_id: orderId, p_event_key: eventKey, p_event_type: eventType,
  });
  if (error) throw new Error("Could not record payment event.", { cause: error });
  return z.boolean().parse(data);
}

export async function hasUnresolvedPaymentEvents(orderId: string): Promise<boolean> {
  const { data, error } = await client().from("payment_events").select("id")
    .eq("payment_order_id", orderId).in("event_type", ["payment.reconciliation", "payment.late"]).limit(1);
  if (error) throw new Error("Could not check payment reconciliation.", { cause: error });
  return z.array(z.object({ id: z.string().uuid() })).parse(data).length > 0;
}
