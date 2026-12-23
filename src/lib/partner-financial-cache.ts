import "server-only";
import { revalidatePath } from "next/cache";

export function invalidatePartnerFinances() {
  for (const path of ["/partner", "/partner/customers", "/partner/invitations", "/partner/commissions", "/partner/withdrawals", "/partner/settings", "/admin/doi-tac", "/admin/rut-tien"])
    revalidatePath(path);
}
