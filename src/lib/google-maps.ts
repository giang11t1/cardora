const googleDomains = ["google.com", "google.com.vn", "google.co.uk", "google.com.au", "google.ca", "google.de", "google.fr", "google.co.jp", "google.co.in", "google.com.sg"];

export const mapMessages = {
  loading: "Đang cập nhật bản đồ...",
  success: "Đã cập nhật bản đồ",
  invalid: "Liên kết Google Maps không hợp lệ.",
  failed: "Không thể tải bản đồ từ liên kết này. Vui lòng kiểm tra và thử lại.",
} as const;

export function isGoogleMapsUrl(value: string, embed = false): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash || value.length > 8000) return false;
    if (embed) {
      if (!["www.google.com", "maps.google.com"].includes(url.hostname)) return false;
      if (url.pathname === "/maps/embed") return !!url.searchParams.get("pb") && !url.searchParams.has("key");
      return url.pathname === "/maps" &&
        ((url.searchParams.getAll("q").length === 1 && !!url.searchParams.get("q")?.trim() && !url.searchParams.has("cid")) ||
          (url.searchParams.getAll("cid").length === 1 && /^\d{1,30}$/.test(url.searchParams.get("cid") ?? "") && !url.searchParams.has("q"))) &&
        url.searchParams.getAll("output").length === 1 && url.searchParams.get("output") === "embed" &&
        [...url.searchParams.keys()].every((key) => ["q", "cid", "output"].includes(key));
    }
    if (url.hostname === "maps.app.goo.gl") return /^\/[A-Za-z0-9_-]+\/?$/.test(url.pathname);
    if (url.hostname === "goo.gl") return /^\/maps\/[A-Za-z0-9_-]+\/?$/.test(url.pathname);
    return googleDomains.some((domain) =>
      ((url.hostname === domain || url.hostname === `www.${domain}`) && /^\/maps(?:\/|$)/.test(url.pathname)) ||
      (url.hostname === `maps.${domain}` && (url.pathname === "/" || /^\/maps(?:\/|$)/.test(url.pathname))));
  } catch { return false; }
}

export function extractGoogleMapsUrl(input: string): string {
  if (input.length > 8000) throw new Error(mapMessages.invalid);
  const text = input.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, "").trim();
  const candidates = text.match(/https?:\/\/[^\s<>"“”]+/gi) ?? [];
  const urls = candidates.map((candidate) => {
    let url = candidate;
    if (url.endsWith(")") && (url.match(/\)/g)?.length ?? 0) > (url.match(/\(/g)?.length ?? 0)) url = url.slice(0, -1);
    return url;
  });
  if (urls.length !== 1 || !isGoogleMapsUrl(urls[0])) throw new Error(mapMessages.invalid);
  return urls[0];
}

function coordinates(value: string) {
  const match = value.trim().match(/^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const latitude = Number(match[1]), longitude = Number(match[2]);
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) throw new Error(mapMessages.failed);
  return { latitude, longitude };
}

export function googleMapsDestination(url: URL) {
  if (isGoogleMapsUrl(url.href, true)) return { embedUrl: url.href, latitude: null, longitude: null };
  let query = "", cid = "";
  const params = url.searchParams;
  for (const key of ["q", "query", "cid", "ludocid", "destination", "daddr", "query_place_id", "destination_place_id"]) {
    if (params.getAll(key).length > 1) throw new Error(mapMessages.failed);
  }
  const direction = /^\/maps\/dir(?:\/|$)/.test(url.pathname) || params.has("daddr");
  const locationData = `${decodeURIComponent(url.pathname)}${params.get("data") ?? ""}`;
  const points = [...locationData.matchAll(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g)];
  const point = points.at(-1);
  const placeId = params.get(direction ? "destination_place_id" : "query_place_id");
  if (placeId) query = `place_id:${placeId}`;
  else if (direction) {
    query = params.get("destination") || params.get("daddr") || "";
    if (!query && point) query = `${point[1]},${point[2]}`;
    if (!query) {
      const segments = url.pathname.slice("/maps/dir/".length).split("/").filter(Boolean);
      const destination = segments.filter((part) => !part.startsWith("@") && !part.startsWith("data=")).at(-1);
      if (destination) query = decodeURIComponent(destination).replace(/\+/g, " ");
    }
  } else {
    // !3d/!4d identify a place; @lat,lng and ll only describe the camera.
    if (point) query = `${point[1]},${point[2]}`;
    else {
      cid = params.get("cid") || params.get("ludocid") || "";
      query = params.get("query") || params.get("q") || "";
      const feature = locationData.match(/!1s0x[0-9a-f]+:0x([0-9a-f]+)/i);
      if (!cid && feature) cid = BigInt(`0x${feature[1]}`).toString();
      const structuredPlaceId = locationData.match(/!1s(ChI[A-Za-z0-9_-]+)/);
      if (!cid && structuredPlaceId) query = `place_id:${structuredPlaceId[1]}`;
      if (!cid && !query) {
        const place = url.pathname.match(/^\/maps\/(?:place|search)\/([^/]+)/);
        if (place && !place[1].startsWith("@")) query = decodeURIComponent(place[1]).replace(/\+/g, " ");
      }
    }
  }
  query = query.trim();
  if (cid && !/^\d{1,30}$/.test(cid)) throw new Error(mapMessages.failed);
  if ((!query && !cid) || query.length > 500 || /[<>\u0000-\u001f]/.test(query) || query.startsWith("@")) throw new Error(mapMessages.failed);
  const destinationCoordinates = !cid && query ? coordinates(query) : null;
  const embed = new URL("https://maps.google.com/maps");
  embed.searchParams.set(cid ? "cid" : "q", cid || query);
  embed.searchParams.set("output", "embed");
  return { embedUrl: embed.href, latitude: destinationCoordinates?.latitude ?? null, longitude: destinationCoordinates?.longitude ?? null };
}
