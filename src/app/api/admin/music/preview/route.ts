import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { authorizeAdmin } from "@/lib/admin-authorization";
import { serverSupabase } from "@/lib/supabase/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { musicColumns, musicId, musicRow } from "@/lib/music-library-server";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  const auth = await authorizeAdmin(await serverSupabase());
  if (auth.status !== "authorized") return new Response(null, { status: auth.status === "unauthenticated" ? 401 : auth.status === "forbidden" ? 403 : 503, headers });
  const id = musicId.safeParse(new URL(request.url).searchParams.get("id"));
  if (!id.success) return new Response(null, { status: 404, headers });
  const admin = adminSupabase();
  if (!admin) return new Response(null, { status: 503, headers });
  const result = await admin.from("music_library_tracks").select(musicColumns).eq("id", id.data).maybeSingle();
  if (result.error) { console.error("[admin music] preview lookup failed", result.error.code); return new Response(null, { status: 503, headers }); }
  const row = musicRow.safeParse(result.data);
  if (!row.success) return new Response(null, { status: 404, headers });
  if (row.data.object_path) {
    const file = await admin.storage.from("music-library").download(row.data.object_path);
    if (file.error || !file.data) { console.error("[admin music] preview download failed", file.error?.status); return new Response(null, { status: 503, headers }); }
    return new Response(file.data, { headers: { ...headers, "Content-Type": file.data.type || "application/octet-stream" } });
  }
  if (row.data.builtin_path) {
    try { return new Response(new Uint8Array(await readFile(join(process.cwd(), "public/music/demo/ngay-chung-doi.wav"))), { headers: { ...headers, "Content-Type": "audio/wav" } }); }
    catch (error) { console.error("[admin music] preview unavailable", error); return new Response(null, { status: 503, headers }); }
  }
  return new Response(null, { status: 404, headers });
}
