import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin-authorization";
import { serverSupabase } from "@/lib/supabase/server";
import { adminSupabase } from "@/lib/supabase/admin";

const headers = { "Cache-Control": "private, no-store, max-age=0" };
const error = (text: string, status: number) => Response.json({ error: text }, { status, headers });
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const client = await serverSupabase();
  const auth = await authorizeAdmin(client);
  if (auth.status !== "authorized") return error("Không có quyền truy cập.", auth.status === "unauthenticated" ? 401 : auth.status === "forbidden" ? 403 : 503);
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) return error("Thiệp không hợp lệ.", 400);
  const admin = adminSupabase();
  if (!admin || !client) return error("Dịch vụ dữ liệu không khả dụng.", 503);
  try {
    const result = await admin.from("invitations").select("wedding_slug,status,published_at").eq("id", id.data).maybeSingle();
    if (result.error) throw result.error;
    if (!result.data) return error("Không tìm thấy thiệp.", 404);
    const item = z.object({ wedding_slug: z.string().nullable(), status: z.enum(["draft", "published"]), published_at: z.string().nullable() }).parse(result.data);
    if (item.status !== "published" || !item.wedding_slug || !item.published_at) return Response.json({ path: null }, { headers });
    const lookup = await client.rpc("get_published_invitation", { candidate: item.wedding_slug });
    if (lookup.error) throw lookup.error;
    const value: unknown = lookup.data;
    const accessible = typeof value === "object" && value !== null && "snapshot" in value && typeof value.snapshot === "object" && value.snapshot !== null && "template_id" in value && typeof value.template_id === "string";
    return Response.json({ path: accessible ? `/w/${encodeURIComponent(item.wedding_slug)}` : null }, { headers });
  } catch (failure) {
    console.error("[admin invitation access] lookup failed", failure);
    return error("Không kiểm tra được quyền truy cập thiệp.", 503);
  }
}
