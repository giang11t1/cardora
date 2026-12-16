import { resolveGoogleMapsLink } from "@/lib/google-maps-resolution";

export async function POST(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  const length = Number(request.headers.get("content-length"));
  if (Number.isFinite(length) && length > 10000) return Response.json({ error: "Liên kết quá dài." }, { status: 413, headers });
  let body: unknown;
  try {
    const reader = request.body?.getReader();
    if (!reader) throw new Error("Missing body");
    const decoder = new TextDecoder();
    let text = "", size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 10000) { await reader.cancel(); return Response.json({ error: "Liên kết quá dài." }, { status: 413, headers }); }
      text += decoder.decode(value, { stream: true });
    }
    body = JSON.parse(text + decoder.decode());
  } catch { return Response.json({ error: "Dữ liệu không hợp lệ." }, { status: 400, headers }); }
  if (!body || typeof body !== "object" || !("url" in body) || typeof body.url !== "string" || body.url.length > 8000)
    return Response.json({ error: "Liên kết không hợp lệ." }, { status: 400, headers });
  try {
    return Response.json({ embedUrl: await resolveGoogleMapsLink(body.url) }, { headers });
  } catch (error) {
    const message = error instanceof Error && !["TimeoutError", "AbortError", "TypeError"].includes(error.name) ? error.message : "Không thể kiểm tra liên kết. Hãy thử lại hoặc nhập URL nhúng thủ công.";
    return Response.json({ error: message }, { status: 400, headers });
  }
}
