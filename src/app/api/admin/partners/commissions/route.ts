import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { authorizeAdmin } from "@/lib/admin-authorization";
import { readPartnerCommissionData } from "@/lib/partner-commissions";
import { partnerError, partnerResponseHeaders, readPartnerRequest } from "@/lib/partner-http";
import { invalidatePartnerFinances } from "@/lib/partner-financial-cache";

const rate = z.number().int().min(0).max(10000);
const changeSchema = z.union([
  z.object({ partnerId: z.string().uuid(), rateBps: rate.nullable() }).strict(),
  z.object({ defaultRateBps: rate }).strict(),
  z.object({ creditId: z.string().uuid(), reason: z.string().trim().min(1).max(1000) }).strict(),
]);
async function authorize() {
  const client = await serverSupabase();
  const access = await authorizeAdmin(client);
  return client && access.status === "authorized" ? { client } : { error: partnerError("Không có quyền quản lý hoa hồng.",
    access.status === "unauthenticated" ? 401 : access.status === "forbidden" ? 403 : 503) };
}
export async function GET(request: Request) {
  const access = await authorize();
  if ("error" in access) return access.error;
  const id = z.string().uuid().safeParse(new URL(request.url).searchParams.get("partnerId"));
  if (!id.success) return partnerError("Chọn đối tác hợp lệ.", 400);
  try {
    return Response.json(await readPartnerCommissionData(access.client, id.data), { headers: partnerResponseHeaders });
  } catch { return partnerError("Không tải được hoa hồng. Hãy thử lại.", 503); }
}
export async function POST(request: Request) {
  const parsed = await readPartnerRequest(request, changeSchema, "Tỷ lệ phải từ 0 đến 10000 điểm cơ bản.");
  if ("error" in parsed) return parsed.error;
  const access = await authorize();
  if ("error" in access) return access.error;
  const input = parsed.data;
  const result = "partnerId" in input
    ? await access.client.rpc("set_partner_commission_rate", { p_partner: input.partnerId, p_rate: input.rateBps })
    : "defaultRateBps" in input
      ? await access.client.rpc("set_default_partner_commission_rate", { p_rate: input.defaultRateBps })
      : await access.client.rpc("reverse_partner_commission", { p_credit: input.creditId, p_reason: input.reason });
  if (result.error) {
    console.error("[admin commissions] mutation failed", result.error.code);
    return partnerError("Không lưu được hoa hồng. Hãy thử lại.", result.error.code === "42501" ? 403 :
      ["22023", "P0002"].includes(result.error.code) ? 400 : 503);
  }
  invalidatePartnerFinances();
  return Response.json({ saved: true }, { headers: partnerResponseHeaders });
}
