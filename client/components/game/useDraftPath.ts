import { useEffect, useState } from "react";
import type { GapEndpoint } from "@/lib/networkGaps";
import { fetchMapboxDirections } from "@/lib/mapboxDirections";
import { coordinate } from "./mapLayers";

export function useDraftPath(stops: GapEndpoint[], drawing: boolean) {
  const [result, setResult] = useState<{
    stops: GapEndpoint[];
    legSeconds?: number[];
    path?: [number, number][];
  }>();
  const token = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN;
  const enabled =
    !!token && token !== "test-token" && drawing && stops.length >= 2;
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const { geometry, legSeconds } = await fetchMapboxDirections(
          stops.map(coordinate),
          "driving",
          AbortSignal.timeout(5000),
        );
        if (!cancelled) setResult({ stops, path: geometry, legSeconds });
      } catch {
        if (!cancelled) setResult({ stops });
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [stops, enabled]);
  return {
    pending: enabled && result?.stops !== stops,
    legSeconds: result?.stops === stops ? result.legSeconds : undefined,
    path: result?.stops === stops ? result.path : undefined,
  };
}
