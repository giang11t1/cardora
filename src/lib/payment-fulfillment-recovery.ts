import "server-only";
import { z } from "zod";
import { adminSupabase } from "@/lib/supabase/admin";
import { fulfillPayment } from "@/lib/payment-fulfillment";

// Run from a trusted durable scheduler; each dispatch has database-backed backoff.
export async function recoverPaymentFulfillments(limit = 10): Promise<{ dispatched: number; completed: number; pending: number }> {
  if (process.env.NODE_ENV !== "development") throw new Error("Payment recovery is disabled.");
  if (!Number.isInteger(limit) || limit < 1 || limit > 25) throw new Error("Invalid recovery batch size.");
  const admin = adminSupabase();
  if (!admin) throw new Error("Payment recovery is not configured.");
  const { data, error } = await admin.rpc("dispatch_payment_fulfillment_recovery", { p_limit: limit });
  if (error) throw new Error("Could not dispatch payment recovery.", { cause: error });
  const orders = z.array(z.string().uuid()).max(limit).parse(data);
  let completed = 0;
  for (const orderId of orders) {
    try {
      if ((await fulfillPayment(orderId)).status === "completed") completed++;
    } catch {
      // The durable dispatch backs off, and the next invocation can retry.
    }
  }
  return { dispatched: orders.length, completed, pending: orders.length - completed };
}
