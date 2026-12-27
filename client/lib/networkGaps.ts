/**
 * Underserved-corridor data produced offline by scripts/build_network_gaps.py
 * and served as a static file from public/gotransit/derived/network_gaps.json.
 */

export interface GapEndpoint {
  code: string;
  name: string;
  lat: number;
  lon: number;
}

export interface NetworkGap {
  id: string;
  headline: string;
  note: string;
  mode: "bus";
  stops: GapEndpoint[];
  current: { minutes: number; transfers: number };
  proposedMin: number;
  headway: number;
  annualCost: [number, number];
  demand: number;
  costPerRide: number;
  score: number;
  confidence: "low" | "medium" | "high";
  serves: string;
  sources: Record<string, string>;
}

export function gapPath(gap: NetworkGap): [number, number][] {
  return gap.stops.map(stop => [stop.lon, stop.lat]);
}

export interface NetworkGapsFile {
  asOf: string;
  weekday: string;
  count: number;
  gaps: NetworkGap[];
}

export async function fetchNetworkGaps(signal?: AbortSignal): Promise<NetworkGapsFile> {
  const res = await fetch("/gotransit/derived/network_gaps.json", { signal });
  if (!res.ok) throw new Error(`network_gaps.json ${res.status}`);
  return (await res.json()) as NetworkGapsFile;
}
