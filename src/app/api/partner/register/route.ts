import { serverSupabase } from "@/lib/supabase/server";
import { authorizePartnerSession } from "@/lib/partner-authorization";
import { partnerRegistrationSchema, partnerSchema } from "@/lib/partner";
import { partnerError, partnerResponseHeaders, readPartnerRequest } from "@/lib/partner-http";

export async function POST(request: Request) {
  const input = await readPartnerRequest(request, partnerRegistrationSchema);
  if ("error" in input) return input.error;
  const session = await authorizePartnerSession(await serverSupabase());
  if (session.status !== "authorized") return partnerError(session.status === "unauthenticated" ? "Hãy đăng nhập." : "Dịch vụ đối tác không khả dụng. Hãy thử lại.", session.status === "unauthenticated" ? 401 : 503);
  const data = input.data;
  const result = await session.client.rpc("register_partner", {
    p_studio_name: data.studioName, p_contact_name: data.contactName, p_contact_email: data.email,
    p_contact_phone: data.phone, p_website_url: data.website, p_accept_terms: data.acceptTerms,
  });
  const partner = partnerSchema.safeParse(result.data);
  if (result.error || !partner.success) {
    console.error("[partner registration] registration failed", result.error?.code);
    return partnerError("Không xác nhận được đơn đăng ký. Hãy thử lại; đơn hiện có sẽ được giữ nguyên.", 503);
  }
  return Response.json({ partner: partner.data }, { headers: partnerResponseHeaders });
}
