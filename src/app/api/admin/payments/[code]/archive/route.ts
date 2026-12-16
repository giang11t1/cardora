import { authorizeAdmin } from "@/lib/admin-authorization";
import { serverSupabase } from "@/lib/supabase/server";
import { archivePaymentRequest } from "@/lib/admin-payment-archive-request";

export async function POST(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const auth = await authorizeAdmin(await serverSupabase());
  if (auth.status !== "authorized") return Response.json({ error: "Không có quyền truy cập." }, { status: auth.status === "unauthenticated" ? 401 : auth.status === "forbidden" ? 403 : 503, headers: { "Cache-Control": "private, no-store, max-age=0" } });
  const code = (await params).code;
  return archivePaymentRequest(request, auth.user.id, /^\d{1,16}$/.test(code) ? [Number(code)] : null);
}
