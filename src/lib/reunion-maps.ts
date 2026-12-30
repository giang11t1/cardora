import { extractGoogleMapsUrl, googleMapsDestination, isGoogleMapsUrl, mapMessages } from "./google-maps.ts";
import type { ReunionContent } from "./reunion-content";

export type ReunionLocation = ReunionContent["locations"][number];
type ReunionMapLocation = Pick<ReunionLocation, "mapsUrl" | "address" | "embedUrl" | "resolvedMapsUrl" | "mapSource">;
export type ReunionMap = { embedUrl: string; resolvedMapsUrl: string; mapSource: string };

export function reunionMapSource(location: Pick<ReunionLocation, "mapsUrl" | "address">): string {
  return location.mapsUrl.trim() || location.address.trim();
}

export function immediateReunionMap(location: ReunionMapLocation): ReunionMap | null {
  const mapSource = reunionMapSource(location);
  if (!mapSource) return null;
  if (location.mapSource === mapSource && location.embedUrl && isGoogleMapsUrl(location.embedUrl, true)) {
    return { embedUrl: location.embedUrl, resolvedMapsUrl: location.resolvedMapsUrl ?? "", mapSource };
  }
  let url: URL;
  if (location.mapsUrl.trim()) {
    url = new URL(extractGoogleMapsUrl(location.mapsUrl));
    if (["maps.app.goo.gl", "goo.gl"].includes(url.hostname)) return null;
  } else {
    url = new URL("https://www.google.com/maps");
    url.searchParams.set("q", location.address.trim());
  }
  return { embedUrl: googleMapsDestination(url).embedUrl, resolvedMapsUrl: url.href, mapSource };
}

export async function resolveReunionMap(location: ReunionMapLocation, signal: AbortSignal): Promise<ReunionMap | null> {
  const immediate = immediateReunionMap(location);
  if (immediate || !reunionMapSource(location)) return immediate;
  const response = await fetch("/api/maps/resolve", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: extractGoogleMapsUrl(location.mapsUrl) }), signal,
  });
  const result: unknown = await response.json();
  if (!response.ok || !result || typeof result !== "object" ||
    !("embedUrl" in result) || typeof result.embedUrl !== "string" || !isGoogleMapsUrl(result.embedUrl, true) ||
    !("resolvedMapsUrl" in result) || typeof result.resolvedMapsUrl !== "string" || !isGoogleMapsUrl(result.resolvedMapsUrl)) {
    throw new Error(mapMessages.failed);
  }
  return { embedUrl: result.embedUrl, resolvedMapsUrl: result.resolvedMapsUrl, mapSource: reunionMapSource(location) };
}
