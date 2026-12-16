import "server-only";
import { z } from "zod";
import { adminSupabase } from "@/lib/supabase/admin";
import { payosClient } from "@/lib/payos";

const rowSchema = z.object({
  id: z.string().uuid(), provider: z.literal("payos"), provider_order_code: z.number().int().safe().positive(),
  provider_payment_link_id: z.string().min(1), amount: z.number().int().positive(),
  status: z.enum(["cancelled", "expired", "failed"]), fulfillment_status: z.literal("pending"),
  paid_at: z.null(), fulfilled_at: z.null(), deleted_at: z.null(),
});
const providerSchema = z.object({
  id: z.string().min(1), orderCode: z.number().int().safe().positive(), amount: z.number().int().positive(),
  amountPaid: z.literal(0), amountRemaining: z.number().int().nonnegative(),
  status: z.enum(["CANCELLED", "EXPIRED"]), transactions: z.array(z.unknown()).length(0),
});

export class ArchivePaymentError extends Error {
  constructor(public readonly code: "conflict" | "unavailable") { super(code); }
}

export async function archivePayments(codes: number[], actor: string) {
  const admin = adminSupabase();
  if (!admin) throw new ArchivePaymentError("unavailable");
  const result = await admin.from("payment_orders")
    .select("id,provider,provider_order_code,provider_payment_link_id,amount,status,fulfillment_status,paid_at,fulfilled_at,deleted_at")
    .in("provider_order_code", codes).eq("provider", "payos");
  if (result.error) throw new ArchivePaymentError("unavailable");
  const rows = z.array(rowSchema).safeParse(result.data);
  if (!rows.success || rows.data.length !== codes.length) throw new ArchivePaymentError("conflict");
  let provider: ReturnType<typeof payosClient>;
  try { provider = payosClient(); } catch { throw new ArchivePaymentError("unavailable"); }
  const evidence = [];
  for (const row of rows.data) {
    let response: unknown;
    try { response = await provider.paymentRequests.get(row.provider_order_code); }
    catch { throw new ArchivePaymentError("unavailable"); }
    const parsed = providerSchema.safeParse(response);
    if (!parsed.success || parsed.data.id !== row.provider_payment_link_id
      || parsed.data.orderCode !== row.provider_order_code || parsed.data.amount !== row.amount
      || parsed.data.amountRemaining !== row.amount) throw new ArchivePaymentError("conflict");
    evidence.push({ id: row.id, code: row.provider_order_code, link_id: row.provider_payment_link_id,
      amount: row.amount, local_status: row.status, provider_status: parsed.data.status, amount_paid: 0, transaction_count: 0 });
  }
  const saved = await admin.rpc("archive_verified_payment_orders", { p_actor: actor, p_evidence: evidence });
  if (saved.error) {
    if (saved.error.code === "23514" || saved.error.code === "22023") throw new ArchivePaymentError("conflict");
    throw new ArchivePaymentError("unavailable");
  }
  if (saved.data !== codes.length) throw new ArchivePaymentError("unavailable");
}
