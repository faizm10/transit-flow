import { useEffect, useState } from "react";
import type { GapEndpoint } from "@/lib/networkGaps";
import { fetchMapboxDirections } from "@/lib/mapboxDirections";
import { coordinate } from "./mapLayers";

export function useDraftPath(stops: GapEndpoint[], drawing: boolean) {
  // Renaming stops does not change the route or require another paid request.
  const key = JSON.stringify(stops.map(coordinate));
  const [result, setResult] = useState<{
    key: string;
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
          JSON.parse(key),
          "driving",
          AbortSignal.timeout(5000),
        );
        if (!cancelled) setResult({ key, path: geometry, legSeconds });
      } catch {
        if (!cancelled) setResult({ key });
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [key, enabled]);
  return {
    pending: enabled && result?.key !== key,
    legSeconds: enabled && result?.key === key ? result.legSeconds : undefined,
    path: enabled && result?.key === key ? result.path : undefined,
  };
}
