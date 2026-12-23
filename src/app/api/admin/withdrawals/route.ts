import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { authorizeAdmin } from "@/lib/admin-authorization";
import { adminWithdrawalMutationSchema, readAdminWithdrawalData } from "@/lib/partner-withdrawals";
import { partnerError, partnerResponseHeaders, readPartnerRequest } from "@/lib/partner-http";
import { invalidatePartnerFinances } from "@/lib/partner-financial-cache";

async function authorize() {
  const client = await serverSupabase();
  const access = await authorizeAdmin(client);
  return client && access.status === "authorized" ? { client } : { error: partnerError("Không có quyền quản lý chi trả.",
    access.status === "unauthenticated" ? 401 : access.status === "forbidden" ? 403 : 503) };
}
export async function GET() {
  const access = await authorize();
  if ("error" in access) return access.error;
  try { return Response.json(await readAdminWithdrawalData(access.client), { headers: partnerResponseHeaders }); }
  catch { return partnerError("Không tải được dữ liệu rút tiền. Hãy thử lại.", 503); }
}
export async function POST(request: Request) {
  const parsed = await readPartnerRequest(request, adminWithdrawalMutationSchema, "Kiểm tra trạng thái, lý do và mã giao dịch ngân hàng.");
  if ("error" in parsed) return parsed.error;
  const access = await authorize();
  if ("error" in access) return access.error;
  const input = parsed.data;
  const result = await access.client.rpc("admin_transition_partner_withdrawal", {
      p_request: input.requestId, p_action: input.action,
      p_reason: "reason" in input ? input.reason ?? null : null,
      p_reference: null,
      p_acknowledge: false,
      p_no_transfer: "confirmNoTransfer" in input ? input.confirmNoTransfer : false,
    });
  if (result.error || !z.string().uuid().safeParse(result.data).success) {
    console.error("[admin withdrawal] mutation failed", result.error?.code ?? "invalid_response");
    return partnerError(result.error?.code === "22023" ? "Cần đối soát, xác nhận chuyển tiền và thông tin hợp lệ."
      : ["23505", "23514"].includes(result.error?.code ?? "") ? "Trạng thái hoặc mã giao dịch đã được sử dụng. Hãy tải lại."
        : "Không xác nhận được thay đổi chi trả. Hãy thử lại.",
      result.error?.code === "42501" ? 403 : result.error?.code === "P0002" ? 404 : result.error?.code === "22023" ? 400 :
        ["23505", "23514"].includes(result.error?.code ?? "") ? 409 : 503);
  }
  invalidatePartnerFinances();
  return Response.json({ saved: true }, { headers: partnerResponseHeaders });
}
