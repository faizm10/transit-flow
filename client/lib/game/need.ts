import type { StartingNetwork } from "./career";
import { departures, type Service } from "./economy";
import type { GapEndpoint } from "../networkGaps";
import { busStops } from "./lines";
import { goService } from "./goLines";
import { ttcCalls } from "./ttc";
import population from "./population.json";
import locations from "./busStops.json";

const people: Record<string, number> = population;
const visits = new Map(locations.map((stop) => [stop.code, stop.calls]));
export const residents = (code: string) => people[code] ?? 0;
export const weekdayCalls = (code: string) => visits.get(code) ?? 0;
export type Metric = "Off" | "Need" | "Homes" | "Service";
export interface Zone {
  stop: GapEndpoint;
  population: number;
  calls: number;
  score: number;
  level: "High" | "Medium" | "Lower";
}

function nearby(a: GapEndpoint, b: GapEndpoint) {
  return ((a.lat - b.lat) * 111) ** 2 + ((a.lon - b.lon) * 80) ** 2 <= 0.25;
}

// Each census area contributes to at most one stop. An hourly two-way
// service (32 daily calls) halves that stop's uncovered-population score.
export function needZones(
  network: StartingNetwork,
  lines: Service[],
  ttc = false,
): Zone[] {
  const zones: Zone[] = [];
  for (const stop of busStops) {
    const population = residents(stop.code);

    let calls = network === "go" ? weekdayCalls(stop.code) : 0;
    if (ttc) calls += ttcCalls(stop.code);
    for (const line of lines) {
      if (line.stops.some((s) => nearby(s, stop))) calls += departures(line);
      // An edited GO line replaces its own visits.
      const base = line.go && goService(line.go);
      if (base && base.stops.some((s) => nearby(s, stop)))
        calls -= departures(base);
    }
    calls = Math.max(0, calls);
    const score = population / (1 + calls / 32);
    const level = score >= 8000 ? "High" : score >= 3500 ? "Medium" : "Lower";
    zones.push({ stop, population, calls, score, level });
  }
  return zones.sort((a, b) => b.score - a.score);
}

export function displayZones(zones: Zone[], metric: Metric) {
  if (metric === "Off") return [];
  if (metric === "Need") return zones.filter((z) => z.score >= 1000);
  return zones
    .map((zone) => ({
      ...zone,
      score: metric === "Homes" ? zone.population : zone.calls * 90,
    }))
    .filter((z) => z.score > 0)
    .sort((a, b) => b.score - a.score);
}

export function zoneText(zone: Zone) {
  return (
    zone.population.toLocaleString("en-CA") +
    " nearby residents · " +
    zone.calls +
    " weekday visits"
  );
}
