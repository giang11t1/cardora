import { authorizeAdmin } from "@/lib/admin-authorization";
import { serverSupabase } from "@/lib/supabase/server";
import { archivePaymentRequest } from "@/lib/admin-payment-archive-request";

export async function POST(request: Request) {
  const auth = await authorizeAdmin(await serverSupabase());
  if (auth.status !== "authorized") return Response.json({ error: "Không có quyền truy cập." }, { status: auth.status === "unauthenticated" ? 401 : auth.status === "forbidden" ? 403 : 503, headers: { "Cache-Control": "private, no-store, max-age=0" } });
  let body: unknown;
  try {
    const reader = request.body?.getReader();
    if (!reader) throw new Error("Missing body");
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let text = "", size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) { await reader.cancel(); throw new Error("Body too large"); }
      text += decoder.decode(value, { stream: true });
    }
    body = JSON.parse(text + decoder.decode());
  } catch { return Response.json({ error: "Yêu cầu không hợp lệ." }, { status: 400, headers: { "Cache-Control": "private, no-store, max-age=0" } }); }
  const codes = typeof body === "object" && body !== null && "codes" in body ? body.codes : null;
  return archivePaymentRequest(request, auth.user.id, codes);
}
