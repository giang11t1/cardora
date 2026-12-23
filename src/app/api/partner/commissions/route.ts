import { serverSupabase } from "@/lib/supabase/server";
import { authorizePartnerOwner } from "@/lib/partner-authorization";
import { readPartnerCommissionData } from "@/lib/partner-commissions";
import { partnerError, partnerResponseHeaders } from "@/lib/partner-http";

export async function GET() {
  const access = await authorizePartnerOwner(await serverSupabase());
  if (access.status !== "authorized") return partnerError("Không có quyền xem hoa hồng.",
    access.status === "unauthenticated" ? 401 : access.status === "unavailable" ? 503 : 403);
  try {
    return Response.json(await readPartnerCommissionData(access.client, access.partner.id), { headers: partnerResponseHeaders });
  } catch {
    return partnerError("Không tải được hoa hồng. Hãy thử lại.", 503);
  }
}
