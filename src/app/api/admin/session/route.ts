import { authorizeAdmin } from "@/lib/admin-authorization";
import { serverSupabase } from "@/lib/supabase/server";

export async function GET() {
  const result = await authorizeAdmin(await serverSupabase());
  const status = result.status === "authorized" ? 200 : result.status === "unauthenticated" ? 401 : result.status === "forbidden" ? 403 : 503;
  return Response.json({ authorized: result.status === "authorized" }, { status, headers: { "Cache-Control": "private, no-store, max-age=0" } });
}
