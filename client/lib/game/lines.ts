import type { CustomRoute } from "../gtfs";
import type { GapEndpoint } from "../networkGaps";
import gaps from "../../public/gotransit/derived/network_gaps.json";
import { buildCustomRouteTrips } from "../simulation";
import { lengthKm, proposed, runningTime, type Service } from "./economy";
import roads from "./roads.json";
import markets from "./markets.json";
import locations from "./busStops.json";

export const maxStops = 25;
export const opportunities = gaps.gaps.map(proposed);
export const busStops: GapEndpoint[] = locations.map(
  ({ name, lat, lon, code }) => ({ name, lat, lon, code }),
);
const byCode = new Map(locations.map((stop) => [stop.code, stop]));
export const busiestStops = [...busStops]
  .sort((a, b) => byCode.get(b.code)!.calls - byCode.get(a.code)!.calls)
  .slice(0, 6);
export const isBusStop = (code: string) => byCode.has(code);
export const isCustom = (s: Service) => s.id.includes(".");

// The five researched markets anchor the activity proxy for unstudied pairs.
const endpoints = opportunities.flatMap((s) => [s.stops[0], s.stops.at(-1)!]);
function median(values: number[]) {
  const ordered = [...values].sort((a, b) => a - b);
  const mid = Math.floor(ordered.length / 2);
  return ordered.length % 2
    ? ordered[mid]
    : (ordered[mid - 1] + ordered[mid]) / 2;
}
const calls = endpoints.map((s) => byCode.get(s.code)!.calls);
const referenceCalls = median(calls);
const demands = opportunities.map((s) => s.demand);
const typicalDemand = median(demands);
function activityDemand(low: number) {
  return Math.round(
    Math.min(
      Math.max(...demands),
      typicalDemand * Math.sqrt(low / referenceCalls),
    ),
  );
}
export function hasFlow(stops: GapEndpoint[]) {
  return Object.hasOwn(markets.matrix, marketId(stops));
}
export const palette = [
  "#087257",
  "#cb4d21",
  "#3154ae",
  "#a03267",
  "#7750ae",
  "#02768b",
];
export const rail: Service = {
  id: "barrie-infill",
  name: "Newmarket ↔ Downsview Park",
  minutes: 42,
  headway: 60,
  vehicle: "rail",
  stops: markets.rail,
  demand: (3215 + 1650) * 0.22,
  transfers: 0,
  comparison: 42,
  diversion: 0.7,
  priority: false,
  terminal: false,
  tollKm: 0,
};
export function marketId(stops: GapEndpoint[]) {
  return [stops[0].code, stops[stops.length - 1].code].sort().join(":");
}
export function customLine(stops: GapEndpoint[]): Service | null {
  if (
    stops.length < 2 ||
    stops.length > maxStops ||
    new Set(stops.map((s) => s.code)).size !== stops.length
  )
    return null;
  const key = marketId(stops);
  const market = markets.matrix[key as keyof typeof markets.matrix];
  const start = byCode.get(stops[0].code),
    end = byCode.get(stops.at(-1)!.code);
  if (!start || !end || !stops.every((s) => isBusStop(s.code))) return null;
  const direct =
    market?.direct ?? start.patterns.some((n) => end.patterns.includes(n));
  const demand = market
    ? (market.flow * market.shareSum) / 100
    : activityDemand(Math.min(start.calls, end.calls));
  const match = opportunities.find((s) => marketId(s.stops) === key);
  return {
    id: stops.map((s) => s.code).join("."),
    name: [stops[0], stops[stops.length - 1]]
      .map((s) => s.name.replace(/ GO Bus$/, ""))
      .join(" ↔ "),
    stops,
    vehicle: "coach",
    minutes:
      Math.ceil((lengthKm(stops) * 1.3 * 60) / 45) + 2 * (stops.length - 2),
    headway: 60,
    demand,
    transfers: match?.transfers ?? 0,
    comparison: match?.comparison ?? null,
    diversion: direct ? 0.75 : 0.25,
    terminal: false,
    priority: false,
    tollKm: 0,
  };
}
export function geometry(s: Service): [number, number][] {
  if (s.path) return s.path;
  const road = roads[s.id as keyof typeof roads];
  return road
    ? road.map(([lon, lat]) => [lon, lat])
    : s.stops.map((p) => [p.lon, p.lat]);
}
export function scheduled(s: Service, color: string) {
  const stops = s.stops.map((p, i) => ({ ...p, id: p.code, sequence: i + 1 }));
  const route: CustomRoute = {
    id: s.id,
    name: s.name,
    geometry: geometry(s),
    stops,
    type: s.vehicle === "rail" ? "train" : "bus",
    color,
    createdAt: "2026-12-27",
    schedule: {
      type: "banded",
      direction: "two-way",
      weekday: {
        active: true,
        bands: [
          {
            id: "day",
            label: "Daily",
            startHour: 6,
            startMin: 0,
            endHour: 22,
            endMin: 0,
            headwayMins: s.headway,
          },
        ],
      },
    },
  };
  const trips = buildCustomRouteTrips(route, "2027-01-06", {
    startSec: 0,
    endSec: 86400,
  });
  for (const trip of trips) {
    if (trip.stops[0].stop_id === stops.at(-1)?.id) {
      trip.departSec +=
        ((runningTime(s) + (s.terminal ? 6 : 10)) % s.headway) * 60;
      trip.start_time = new Date(trip.departSec * 1000)
        .toISOString()
        .slice(11, 16);
    }
    trip.arriveSec = trip.departSec + runningTime(s) * 60;
    for (const stop of trip.stops)
      stop.t =
        trip.departSec + Math.round(stop.shapeFrac * runningTime(s) * 60);
    trip.end_time = new Date(trip.arriveSec * 1000).toISOString().slice(11, 16);
  }
  return trips;
}
