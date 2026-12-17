import { connection } from "next/server";
import { z } from "zod";
import { adminSupabase } from "@/lib/supabase/admin";
import { musicColumns, musicRow, publicTrack } from "@/lib/music-library-server";

export async function GET() {
  await connection();
  const headers = { "Cache-Control": "private, no-store, max-age=0" };
  const admin = adminSupabase();
  if (!admin) return Response.json({ error: "Thư viện nhạc không khả dụng." }, { status: 503, headers });
  const result = await admin.from("music_library_tracks").select(musicColumns).eq("active", true).not("rights_confirmed_at", "is", null);
  const rows = z.array(musicRow).safeParse(result.data);
  if (result.error || !rows.success) {
    console.error("[music library] cannot load active tracks", result.error?.code);
    return Response.json({ error: "Không tải được thư viện nhạc." }, { status: 503, headers });
  }
  return Response.json(rows.data.map(publicTrack), { headers });
}
