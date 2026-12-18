import { connection } from "next/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { serverSupabase } from "@/lib/supabase/server";

const headers = { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" };

export async function GET(request: Request) {
  await connection();
  const path = new URL(request.url).searchParams.get("path");
  if (!path || !/^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp|mp3|wav|ogg|m4a)$/.test(path)) {
    return new Response(null, { status: 404, headers });
  }
  const client = await serverSupabase();
  const admin = adminSupabase();
  if (!client || !admin) return new Response(null, { status: 503, headers });
  const { data: allowed, error } = await client.rpc("is_published_invitation_asset", { object_name: path });
  if (error) {
    console.error("[public invitation asset] authorization failed", { code: error.code });
    return new Response(null, { status: 503, headers });
  }
  if (allowed !== true) return new Response(null, { status: 404, headers });
  if (/\.(?:jpg|png|webp)$/.test(path)) {
    const { data, error: signedError } = await admin.storage.from("invitation-assets").createSignedUrl(path, 300);
    if (signedError || !data) {
      console.error("[public invitation asset] signing failed", { status: signedError?.status });
      return new Response(null, { status: 503, headers });
    }
    return new Response(null, { status: 307, headers: { ...headers, Location: data.signedUrl } });
  }
  const { data, error: downloadError } = await admin.storage.from("invitation-assets").download(path);
  if (downloadError || !data) {
    console.error("[public invitation asset] download failed", { status: downloadError?.status });
    return new Response(null, { status: 503, headers });
  }
  const contentHeaders = { ...headers, "Content-Type": data.type || "application/octet-stream", "Accept-Ranges": "bytes" };
  const range = request.headers.get("range");
  if (!range) return new Response(data, { headers: contentHeaders });
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  const invalid = () => new Response(null, { status: 416, headers: { ...contentHeaders, "Content-Range": `bytes */${data.size}` } });
  if (!match || (!match[1] && !match[2]) || data.size === 0) return invalid();
  const startValue = match[1] ? Number(match[1]) : null;
  const endValue = match[2] ? Number(match[2]) : null;
  if ((startValue !== null && !Number.isSafeInteger(startValue)) || (endValue !== null && !Number.isSafeInteger(endValue))) return invalid();
  const start = startValue ?? Math.max(0, data.size - (endValue ?? 0));
  const end = startValue === null ? data.size - 1 : Math.min(endValue ?? data.size - 1, data.size - 1);
  if (start >= data.size || start > end) return invalid();
  return new Response(data.slice(start, end + 1, data.type), {
    status: 206,
    headers: { ...contentHeaders, "Content-Range": `bytes ${start}-${end}/${data.size}`, "Content-Length": String(end - start + 1) },
  });
}
