import { serverSupabase } from "@/lib/supabase/server";
import { authorizePartnerOwner } from "@/lib/partner-authorization";
import { bankAccountSchema } from "@/lib/partner-withdrawals";
import { partnerError, partnerResponseHeaders, readPartnerRequest } from "@/lib/partner-http";
import { invalidatePartnerFinances } from "@/lib/partner-financial-cache";

export async function POST(request: Request) {
  const input = await readPartnerRequest(request, bankAccountSchema, "Kiểm tra thông tin tài khoản ngân hàng.");
  if ("error" in input) return input.error;
  const access = await authorizePartnerOwner(await serverSupabase(), input.data.partnerId);
  if (access.status !== "authorized") return partnerError("Không có quyền cập nhật tài khoản ngân hàng.",
    access.status === "unauthenticated" ? 401 : access.status === "unavailable" ? 503 : 403);
  const { bankName, accountNumber, accountHolder } = input.data;
  const { error } = await access.client.rpc("save_partner_bank_account", {
    p_partner: access.partner.id, p_bank_name: bankName, p_account_number: accountNumber, p_account_holder: accountHolder,
  });
  if (error) {
    console.error("[partner bank] update failed", error.code);
    return partnerError("Không lưu được tài khoản ngân hàng. Hãy thử lại.", error.code === "42501" ? 403 : error.code === "22023" ? 400 : 503);
  }
  invalidatePartnerFinances();
  return Response.json({ saved: true }, { headers: partnerResponseHeaders });
}
