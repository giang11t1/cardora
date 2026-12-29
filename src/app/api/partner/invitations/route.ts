import { serverSupabase } from "@/lib/supabase/server";
import { authorizePartnerOwner } from "@/lib/partner-authorization";
import { partnerCustomerSchema, partnerInvitationRequestSchema } from "@/lib/partner-customers";
import { createPartnerInvitationContent } from "@/lib/partner-invitation-content";
import { getTemplate } from "@/lib/catalog";
import { partnerError, partnerResponseHeaders, readPartnerRequest } from "@/lib/partner-http";

export async function POST(request: Request) {
  const input = await readPartnerRequest(request, partnerInvitationRequestSchema, "Chọn khách hàng và mẫu thiệp hợp lệ.");
  if ("error" in input) return input.error;
  const access = await authorizePartnerOwner(await serverSupabase());
  if (access.status !== "authorized") return partnerError("Không có quyền tạo thiệp đối tác.", access.status === "unavailable" ? 503 : access.status === "unauthenticated" ? 401 : 403);
  const d = input.data;
  if (!getTemplate(d.template)) return partnerError("Mẫu thiệp không tồn tại.", 400);
  const read = await access.client.from("partner_customers").select("*").eq("partner_id", access.partner.id).eq("id", d.customerId).maybeSingle();
  const customer = partnerCustomerSchema.safeParse(read.data);
  if (read.error) {
    console.error("[partner invitations] customer read failed", read.error.code);
    return partnerError("Không tải được khách hàng. Hãy thử lại.", 503);
  }
  if (!customer.success || customer.data.partner_id !== access.partner.id || customer.data.id !== d.customerId)
    return partnerError("Không tìm thấy khách hàng.", 404);
  if ((d.template === "the-reunion") !== (customer.data.customer_type === "reunion"))
    return partnerError("Chưa có mẫu thiệp phù hợp với khách hàng này.", 400);
  const initial = createPartnerInvitationContent(d.template, d.invitationId, customer.data);
  const result = await access.client.rpc("create_partner_invitation", {
    p_partner_id: access.partner.id, p_customer_id: customer.data.id, p_invitation_id: d.invitationId,
    p_template: d.template, p_content: initial.content, p_theme: initial.theme,
  });
  if (result.error || result.data !== d.invitationId) {
    console.error("[partner invitations] creation failed", result.error?.code);
    return partnerError("Không tạo được thiệp. Hãy thử lại cùng thao tác.", result.error?.code === "42501" ? 403 : result.error?.code === "P0002" ? 409 : 503);
  }
  return Response.json({ invitationId: result.data }, { headers: partnerResponseHeaders });
}
