"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { VenueMap } from "@/components/wedding/modules/WeddingVenues";
import { T } from "@/components/i18n/LocaleProvider";
import { immediateReunionMap, resolveReunionMap, reunionMapSource, type ReunionLocation, type ReunionMap } from "@/lib/reunion-maps";
import { mapMessages } from "@/lib/google-maps";

function useReunionMap(location: ReunionLocation) {
  const source = reunionMapSource(location);
  const { mapsUrl, address, embedUrl, resolvedMapsUrl, mapSource } = location;
  const [resolved, setResolved] = useState<{ source: string; map?: ReunionMap | null; error?: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  let immediate: ReunionMap | null = null, error = "";
  try { immediate = immediateReunionMap(location); }
  catch (failure) { error = failure instanceof Error ? failure.message : mapMessages.invalid; }
  const pending = !!source && !immediate && !error;
  useEffect(() => {
    if (!pending) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void resolveReunionMap({ mapsUrl, address, embedUrl, resolvedMapsUrl, mapSource }, controller.signal).then((map) => {
        if (!controller.signal.aborted) setResolved({ source, map });
      }).catch((failure: unknown) => {
        if (!controller.signal.aborted) setResolved({ source, error: failure instanceof Error ? failure.message : mapMessages.failed });
      });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [source, pending, attempt, mapsUrl, address, embedUrl, resolvedMapsUrl, mapSource]);
  const result = resolved?.source === source ? resolved : null;
  return { map: immediate ?? result?.map, error: error || result?.error, loading: pending && !result,
    retry: () => { setResolved(null); setAttempt((value) => value + 1); } };
}

export function ReunionMapSettings({ location, onResolved }: { location: ReunionLocation; onResolved: (map: ReunionMap) => void }) {
  const { map, error, loading, retry } = useReunionMap(location);
  const callback = useRef(onResolved);
  useLayoutEffect(() => { callback.current = onResolved; });
  const embedUrl = map?.embedUrl, resolvedMapsUrl = map?.resolvedMapsUrl, mapSource = map?.mapSource;
  useEffect(() => {
    if (embedUrl && mapSource && (location.embedUrl !== embedUrl || location.mapSource !== mapSource || location.resolvedMapsUrl !== resolvedMapsUrl)) {
      callback.current({ embedUrl, mapSource, resolvedMapsUrl: resolvedMapsUrl ?? "" });
    }
  }, [embedUrl, resolvedMapsUrl, mapSource, location.embedUrl, location.mapSource, location.resolvedMapsUrl]);
  return <div>
    {loading && <p role="status"><T text={mapMessages.loading} /></p>}
    {map && <p role="status"><T text={mapMessages.success} /></p>}
    {error && <p role="alert"><T text={error} /> <button type="button" onClick={retry}><T text="Thử tải lại bản đồ" /></button></p>}
  </div>;
}

export function ReunionVenueMap({ location }: { location: ReunionLocation }) {
  const { map, error, loading, retry } = useReunionMap(location);
  return <>
    {map && <VenueMap key={map.embedUrl} event={{ title: location.name, venue: location.address, embedUrl: map.embedUrl }} />}
    {loading && <p role="status"><T text={mapMessages.loading} /></p>}
    {error && <p role="status"><T text={error} /> <button type="button" onClick={retry}><T text="Thử tải lại bản đồ" /></button></p>}
  </>;
}
