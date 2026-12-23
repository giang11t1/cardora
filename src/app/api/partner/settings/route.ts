import { serverSupabase } from "@/lib/supabase/server";
import { authorizePartnerOwner } from "@/lib/partner-authorization";
import { partnerSchema, partnerSettingsSchema } from "@/lib/partner";
import { partnerError, partnerResponseHeaders, readPartnerRequest } from "@/lib/partner-http";

export async function POST(request: Request) {
  const input = await readPartnerRequest(request, partnerSettingsSchema, "Kiểm tra thông tin Studio trước khi lưu.");
  if ("error" in input) return input.error;
  const data = input.data;
  const access = await authorizePartnerOwner(await serverSupabase(), data.partnerId);
  if (access.status !== "authorized") return partnerError(
    access.status === "unavailable" ? "Dịch vụ đối tác không khả dụng. Hãy thử lại."
      : access.status === "unauthenticated" ? "Hãy đăng nhập." : "Không có quyền cập nhật Studio này.",
    access.status === "unavailable" ? 503 : access.status === "unauthenticated" ? 401 : 403,
  );
  const result = await access.client.rpc("update_partner_settings", {
    p_partner_id: access.partner.id, p_studio_name: data.studioName, p_contact_name: data.contactName,
    p_contact_email: data.email, p_contact_phone: data.phone, p_website_url: data.website,
  });
  const updated = partnerSchema.safeParse(result.data);
  if (result.error || !updated.success || updated.data.id !== access.partner.id || updated.data.status !== "active") {
    console.error("[partner settings] update failed", result.error?.code);
    return partnerError(result.error?.code === "42501" ? "Không có quyền cập nhật Studio này."
      : "Không xác nhận được thay đổi. Hãy tải lại hoặc thử lưu lại.",
    result.error?.code === "42501" ? 403 : ["22023", "23514"].includes(result.error?.code ?? "") ? 400 : 503);
  }
  return Response.json({ partner: updated.data }, { headers: partnerResponseHeaders });
}
