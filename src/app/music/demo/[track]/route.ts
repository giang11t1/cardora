import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { connection } from "next/server";
import { musicLibrary } from "@/config/music-library";

export async function GET(request: Request, { params }: { params: Promise<{ track: string }> }) {
  await connection();
  const { track } = await params;
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  if (!musicLibrary.some((item) => item.audioUrl === `/music/demo/${track}` &&
    (item.publication === "allowed" || (process.env.NODE_ENV === "development" && item.publication === "demo-only")))) {
    return new Response(null, { status: 404, headers });
  }
  let bytes: Buffer;
  try {
    bytes = await readFile(join(process.cwd(), "private", "demo-music", track));
  } catch (error) {
    console.error("[demo music] Cannot read local demo audio", error);
    return new Response(null, { status: 503, headers });
  }
  const contentHeaders = { ...headers, "Content-Type": "audio/mpeg", "Accept-Ranges": "bytes" };
  const range = request.headers.get("range");
  if (!range) return new Response(new Uint8Array(bytes), { headers: contentHeaders });
  const match = /^bytes=(\d+)-(\d*)$/.exec(range);
  if (!match) return new Response(null, { status: 416, headers: { ...contentHeaders, "Content-Range": `bytes */${bytes.length}` } });
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), bytes.length - 1) : bytes.length - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= bytes.length) {
    return new Response(null, { status: 416, headers: { ...contentHeaders, "Content-Range": `bytes */${bytes.length}` } });
  }
  return new Response(new Uint8Array(bytes.subarray(start, end + 1)), { status: 206, headers: {
    ...contentHeaders, "Content-Range": `bytes ${start}-${end}/${bytes.length}`, "Content-Length": String(end - start + 1),
  } });
}
