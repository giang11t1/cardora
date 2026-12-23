import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { partnerInventorySchema } from "./partner-customers";

export async function readPartnerInventory(client: SupabaseClient, partnerId: string) {
  const result = await client.rpc("read_partner_inventory", { p_partner: partnerId });
  const parsed = partnerInventorySchema.safeParse(result.data);
  if (result.error || !parsed.success) {
    console.error("[partner inventory] read failed", result.error?.code ?? "INVALID_PROJECTION");
    throw new Error("Không tải được dữ liệu đối tác. Hãy thử lại.");
  }
  return parsed.data;
}
