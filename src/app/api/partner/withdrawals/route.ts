import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { authorizePartnerOwner } from "@/lib/partner-authorization";
import { readPartnerWithdrawalData, withdrawalRequestSchema, withdrawalCancelSchema } from "@/lib/partner-withdrawals";
import { partnerError, partnerResponseHeaders, readPartnerRequest } from "@/lib/partner-http";
import { invalidatePartnerFinances } from "@/lib/partner-financial-cache";

function accessError(status: string) {
  return partnerError("Không có quyền quản lý rút tiền.", status === "unauthenticated" ? 401 : status === "unavailable" ? 503 : 403);
}
export async function GET() {
  const access = await authorizePartnerOwner(await serverSupabase());
  if (access.status !== "authorized") return accessError(access.status);
  try { return Response.json(await readPartnerWithdrawalData(access.client, access.partner.id), { headers: partnerResponseHeaders }); }
  catch { return partnerError("Không tải được dữ liệu rút tiền. Hãy thử lại.", 503); }
}
async function mutate(request: Request, cancel: boolean) {
  const parsed = cancel
    ? await readPartnerRequest(request, withdrawalCancelSchema, "Kiểm tra yêu cầu hủy rút tiền.")
    : await readPartnerRequest(request, withdrawalRequestSchema, "Nhập số tiền rút hợp lệ.");
  if ("error" in parsed) return parsed.error;
  const input = parsed.data;
  const access = await authorizePartnerOwner(await serverSupabase(), "partnerId" in input ? input.partnerId : undefined);
  if (access.status !== "authorized") return accessError(access.status);
  const result = "requestId" in input
    ? await access.client.rpc("cancel_partner_withdrawal", { p_request: input.requestId, p_reason: input.reason })
    : await access.client.rpc("create_partner_withdrawal", { p_partner: access.partner.id, p_amount: input.amount, p_key: input.idempotencyKey });
  const id = z.string().uuid().safeParse(result.data);
  if (result.error || !id.success) {
    console.error("[partner withdrawal] mutation failed", result.error?.code ?? "invalid_response");
    return partnerError(result.error?.code === "22023" ? "Số tiền không hợp lệ, vượt số dư hoặc thiếu tài khoản ngân hàng."
      : ["23505", "23514"].includes(result.error?.code ?? "") ? "Yêu cầu đã tồn tại hoặc không thể thay đổi trạng thái. Hãy tải lại."
        : "Không xác nhận được yêu cầu rút tiền. Hãy thử lại với cùng yêu cầu.",
      result.error?.code === "42501" ? 403 : result.error?.code === "P0002" ? 404 :
        result.error?.code === "22023" ? 400 : ["23505", "23514"].includes(result.error?.code ?? "") ? 409 : 503);
  }
  invalidatePartnerFinances();
  return Response.json({ requestId: id.data }, { headers: partnerResponseHeaders });
}
export async function POST(request: Request) { return mutate(request, false); }
export async function PATCH(request: Request) { return mutate(request, true); }
