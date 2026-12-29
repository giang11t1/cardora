import { extractGoogleMapsUrl, googleMapsDestination, isGoogleMapsUrl, mapMessages } from "./google-maps.ts";

export async function resolveGoogleMapsLocation(input: string, fetcher: typeof fetch = fetch) {
  const mapsUrl = extractGoogleMapsUrl(input);
  let url = new URL(mapsUrl);
  const signal = AbortSignal.timeout(6000);
  if (["maps.app.goo.gl", "goo.gl"].includes(url.hostname)) {
    for (let redirects = 0; ; redirects++) {
      let response = await fetcher(url, { method: "HEAD", redirect: "manual", signal, cache: "no-store" });
      if ([405, 501].includes(response.status)) {
        await response.body?.cancel();
        response = await fetcher(url, { method: "GET", redirect: "manual", signal, cache: "no-store" });
      }
      const location = response.headers.get("location");
      await response.body?.cancel();
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        if (!location || redirects >= 3) throw new Error(mapMessages.failed);
        const next = new URL(location, url);
        if (!isGoogleMapsUrl(next.href)) throw new Error(mapMessages.failed);
        url = next;
      } else {
        if (!response.ok || ["maps.app.goo.gl", "goo.gl"].includes(url.hostname)) throw new Error(mapMessages.failed);
        break;
      }
    }
  }
  return { mapsUrl, resolvedMapsUrl: url.href, ...googleMapsDestination(url) };
}

export async function resolveGoogleMapsLink(input: string, fetcher: typeof fetch = fetch): Promise<string> {
  return (await resolveGoogleMapsLocation(input, fetcher)).embedUrl;
}
