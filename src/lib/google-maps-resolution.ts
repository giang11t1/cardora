import { isGoogleMapsUrl } from "./wedding-modules.ts";

const invalidMessage = "Không xác định được địa điểm từ liên kết. Hãy dùng URL nhúng Google Maps thủ công.";

export async function resolveGoogleMapsLink(input: string, fetcher: typeof fetch = fetch): Promise<string> {
  if (input.length > 8000 || !isGoogleMapsUrl(input)) throw new Error("Chỉ nhận liên kết HTTPS Google Maps hợp lệ.");
  let url = new URL(input);
  const signal = AbortSignal.timeout(6000);
  for (let redirects = 0; url.hostname === "maps.app.goo.gl"; redirects++) {
    if (redirects >= 3 || !/^\/[A-Za-z0-9_-]+$/.test(url.pathname)) throw new Error(invalidMessage);
    const response = await fetcher(url, { method: "HEAD", redirect: "manual", signal, cache: "no-store" });
    const location = response.headers.get("location");
    if (response.status < 300 || response.status >= 400 || !location) throw new Error(invalidMessage);
    const next = new URL(location, url);
    if (!isGoogleMapsUrl(next.href)) throw new Error("Liên kết chuyển hướng đến địa chỉ không được hỗ trợ.");
    url = next;
  }
  const coordinates = url.href.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  let query = "";
  if (coordinates && Math.abs(Number(coordinates[1])) <= 90 && Math.abs(Number(coordinates[2])) <= 180) {
    query = `${coordinates[1]},${coordinates[2]}`;
  } else {
    const place = url.pathname.match(/^\/maps\/place\/([^/]+)/);
    if (place) {
      try { query = decodeURIComponent(place[1]).replace(/\+/g, " ").trim(); } catch { throw new Error(invalidMessage); }
      if (/^@|^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/.test(query)) query = "";
    }
    if (!query && /^\/maps\/search\/?$/.test(url.pathname)) query = url.searchParams.get("query")?.trim() ?? "";
  }
  if (!query || query.length > 500 || /[<>\u0000-\u001f]/.test(query)) throw new Error(invalidMessage);
  const embed = new URL("https://maps.google.com/maps");
  embed.searchParams.set("q", query);
  embed.searchParams.set("output", "embed");
  return embed.href;
}
