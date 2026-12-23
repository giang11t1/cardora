import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

const money = z.number().int().safe();
export const commissionEntrySchema = z.object({
  id: z.string().uuid(), payment_order_id: z.string().uuid(), source: z.enum(["referral", "direct_sale"]),
  plan_key: z.enum(["basic", "premium", "luxury"]), eligible_amount: money.positive(),
  rate_bps: z.number().int().min(0).max(10000), amount: money, currency: z.literal("VND"),
  kind: z.enum(["credit", "reversal"]), status: z.enum(["earned", "reversed"]),
  created_at: z.string().datetime({ offset: true }), earned_at: z.string().datetime({ offset: true }),
});
export const commissionDataSchema = z.object({
  rateBps: z.number().int().min(0).max(10000), eligibleSales: money.nonnegative(),
  earnedCommissions: money.nonnegative(), attributedOrders: money.nonnegative(), entries: z.array(commissionEntrySchema),
});
export type CommissionData = z.infer<typeof commissionDataSchema>;
export async function readPartnerCommissionData(client: SupabaseClient, partnerId: string): Promise<CommissionData> {
  const { data, error } = await client.rpc("read_partner_commissions", { p_partner: partnerId });
  if (error) {
    console.error("[partner commissions] read failed", error.code);
    throw new Error("Không tải được hoa hồng. Hãy thử lại.");
  }
  const parsed = commissionDataSchema.safeParse(data);
  if (!parsed.success) {
    console.error("[partner commissions] invalid financial projection");
    throw new Error("Không tải được hoa hồng. Hãy thử lại.");
  }
  return parsed.data;
}
