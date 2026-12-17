import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { connection } from "next/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { musicColumns, musicId, musicRow } from "@/lib/music-library-server";

export async function GET(request: Request) {
  await connection();
  const headers = { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" };
  const params = new URL(request.url).searchParams;
  const id = musicId.safeParse(params.get("id"));
  if (!id.success || [...params.keys()].length !== 1) return new Response(null, { status: 404, headers });
  const admin = adminSupabase();
  if (!admin) return new Response(null, { status: 503, headers });
  const result = await admin.from("music_library_tracks").select(musicColumns).eq("id", id.data).maybeSingle();
  if (result.error) {
    console.error("[music library] track lookup failed", result.error.code);
    return new Response(null, { status: 503, headers });
  }
  const parsed = musicRow.safeParse(result.data);
  if (!parsed.success || !parsed.data.active || !parsed.data.rights_confirmed_at) return new Response(null, { status: 404, headers });
  let blob: Blob;
  if (parsed.data.object_path) {
    const downloaded = await admin.storage.from("music-library").download(parsed.data.object_path);
    if (downloaded.error || !downloaded.data) {
      console.error("[music library] audio download failed", downloaded.error?.status);
      return new Response(null, { status: 503, headers });
    }
    blob = downloaded.data;
  } else if (parsed.data.builtin_path) {
    try { blob = new Blob([new Uint8Array(await readFile(join(process.cwd(), "public/music/demo/ngay-chung-doi.wav")))], { type: "audio/wav" }); }
    catch (error) { console.error("[music library] built-in audio unavailable", error); return new Response(null, { status: 503, headers }); }
  } else return new Response(null, { status: 404, headers });
  const audioHeaders = { ...headers, "Content-Type": blob.type || "application/octet-stream", "Accept-Ranges": "bytes" };
  const range = request.headers.get("range");
  if (!range) return new Response(blob, { headers: audioHeaders });
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  const invalid = () => new Response(null, { status: 416, headers: { ...audioHeaders, "Content-Range": `bytes */${blob.size}` } });
  if (!match || (!match[1] && !match[2]) || !blob.size) return invalid();
  const first = match[1] ? Number(match[1]) : null;
  const last = match[2] ? Number(match[2]) : null;
  if ((first !== null && !Number.isSafeInteger(first)) || (last !== null && !Number.isSafeInteger(last))) return invalid();
  const start = first ?? Math.max(0, blob.size - (last ?? 0));
  const end = first === null ? blob.size - 1 : Math.min(last ?? blob.size - 1, blob.size - 1);
  if (start > end || start >= blob.size) return invalid();
  return new Response(blob.slice(start, end + 1, blob.type), { status: 206, headers: {
    ...audioHeaders, "Content-Range": `bytes ${start}-${end}/${blob.size}`, "Content-Length": String(end - start + 1),
  } });
}
