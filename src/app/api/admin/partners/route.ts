import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin-authorization";
import { serverSupabase } from "@/lib/supabase/server";
import { partnerReviewSchema, partnerSchema } from "@/lib/partner";
import { partnerError, partnerResponseHeaders, readPartnerRequest } from "@/lib/partner-http";

async function authorize() {
  const client = await serverSupabase();
  const auth = await authorizeAdmin(client);
  if (!client || auth.status !== "authorized") return { error: partnerError("Không có quyền quản lý đối tác.", auth.status === "unauthenticated" ? 401 : auth.status === "forbidden" ? 403 : 503) };
  return { client };
}
export async function GET(request: Request) {
  const auth = await authorize();
  if ("error" in auth) return auth.error;
  const page = z.coerce.number().int().min(1).max(100000).safeParse(new URL(request.url).searchParams.get("page") ?? 1);
  if (!page.success) return partnerError("Dữ liệu không hợp lệ.", 400);
  const result = await auth.client.from("partners").select("*", { count: "exact" }).order("created_at", { ascending: false }).order("id")
    .range((page.data - 1) * 25, page.data * 25 - 1);
  const partners = z.array(partnerSchema).safeParse(result.data);
  if (result.error || !partners.success || result.count === null) {
    console.error("[admin partners] list failed", result.error?.code);
    return partnerError("Không tải được đơn đối tác. Hãy kiểm tra cấu hình và thử lại.", 503);
  }
  return Response.json({ partners: partners.data, total: result.count }, { headers: partnerResponseHeaders });
}
export async function POST(request: Request) {
  const input = await readPartnerRequest(request, partnerReviewSchema);
  if ("error" in input) return input.error;
  const auth = await authorize();
  if ("error" in auth) return auth.error;
  const result = await auth.client.rpc("review_partner", { p_partner_id: input.data.partnerId, p_action: input.data.action, p_reason: input.data.reason });
  const partner = partnerSchema.safeParse(result.data);
  if (result.error || !partner.success) {
    console.error("[admin partners] review failed", result.error?.code);
    if (result.error?.code === "42501") return partnerError("Không có quyền quản lý đối tác.", 403);
    if (["22023", "P0002"].includes(result.error?.code ?? "")) return partnerError("Trạng thái đơn đã thay đổi. Hãy tải lại trước khi xử lý.", 409);
    return partnerError("Không xác nhận được quyết định. Hãy tải lại hoặc thử lại cùng thao tác.", 503);
  }
  return Response.json({ partner: partner.data }, { headers: partnerResponseHeaders });
}
