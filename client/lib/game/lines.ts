import { place, placed, catchment, trainStations } from "./places";
import type { CustomRoute } from "../gtfs";
import type { GapEndpoint } from "../networkGaps";
import gaps from "../../public/gotransit/derived/network_gaps.json";
import { buildCustomRouteTrips } from "../simulation";
import { lengthKm, proposed, runningTime, type Service } from "./economy";
import roads from "./roads.json";
import markets from "./markets.json";
import population from "./population.json";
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
const stations = new Map(trainStations.map((s) => [s.code, s]));
export function validStop(stop: GapEndpoint) {
  if (placed(stop))
    return (
      place(stop.lat, stop.lon, stop.name).code === stop.code &&
      !!stop.name.trim()
    );
  const known = byCode.get(stop.code) ?? stations.get(stop.code);
  return (
    !!known &&
    Math.abs(known.lat - stop.lat) < 0.005 &&
    Math.abs(known.lon - stop.lon) < 0.005
  );
}
export function serviceKey(s: Service) {
  return (s.vehicle === "rail" ? "train:" : "bus:") + marketId(s.stops);
}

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
export function customLine(
  stops: GapEndpoint[],
  roadSeconds?: number[],
  train = false,
): Service | null {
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
  if (!stops.every(validStop) || lengthKm(stops) < 0.001) return null;
  const direct =
    market?.direct ??
    (start && end && start.patterns.some((n) => end.patterns.includes(n)));
  const customArea =
    train || stops.some((s) => placed(s) || stations.has(s.code));
  const peopleNearby = catchment(stops, train ? 2 : 1);
  const base = customArea
    ? Math.min(
        90000,
        Math.round((train ? 800 : 150) + peopleNearby * (train ? 0.13 : 0.06)),
      )
    : market
      ? (market.flow * market.shareSum) / 100
      : activityDemand(Math.min(start!.calls, end!.calls));
  const people: Record<string, number> = population;
  const local = stops
    .slice(1, -1)
    .reduce((sum, s) => sum + (people[s.code] ?? 0), 0);
  // Allow for slower acceleration than cars, and one minute at each via.
  const legSeconds = train
    ? stops
        .slice(1)
        .map(
          (stop, i) => Math.ceil((lengthKm([stops[i], stop]) * 3600) / 75) + 60,
        )
    : roadSeconds?.length === stops.length - 1
      ? roadSeconds.map(
          (sec, i) => Math.max(30, Math.round(sec * 1.12)) + (i ? 60 : 0),
        )
      : undefined;
  const match = opportunities.find((s) => marketId(s.stops) === key);
  const sameStops =
    match &&
    match.stops.length === stops.length &&
    match.stops.every((s) => stops.some((stop) => stop.code === s.code));
  const demand =
    base +
    (sameStops || customArea
      ? 0
      : Math.min(0.35 * base, Math.round(local * 0.003)));
  return {
    id: (train ? "train-" : "") + stops.map((s) => s.code).join("."),
    name: [stops[0], stops[stops.length - 1]]
      .map((s) => s.name.replace(/ GO Bus$/, ""))
      .join(" ↔ "),
    stops,
    vehicle: train ? "rail" : "coach",
    ...(legSeconds ? { legSeconds } : {}),
    minutes: legSeconds
      ? Math.ceil(legSeconds.reduce((a, b) => a + b, 0) / 60)
      : Math.ceil((lengthKm(stops) * 1.3 * 60) / 45) + 2 * (stops.length - 2),
    headway: 60,
    demand,
    transfers: customArea ? 0 : (match?.transfers ?? 0),
    comparison: customArea ? null : (match?.comparison ?? null),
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
    const reverse = trip.stops[0].stop_id === stops.at(-1)?.id;
    if (reverse) {
      trip.departSec +=
        ((runningTime(s) + (s.terminal ? 6 : 10)) % s.headway) * 60;
      trip.start_time = new Date(trip.departSec * 1000)
        .toISOString()
        .slice(11, 16);
    }
    trip.arriveSec = trip.departSec + runningTime(s) * 60;
    // Keep each stop strictly later even where adjacent points project onto
    // the same vertex. Mirror road timing on the return trip.
    const legs = reverse ? s.legSeconds?.slice().reverse() : s.legSeconds;
    const total = legs?.reduce((a, b) => a + b, 0);
    trip.stops[0].t = trip.departSec;
    let elapsed = 0;
    for (let i = 1; i < trip.stops.length - 1; i++) {
      const stop = trip.stops[i];
      elapsed += legs?.[i - 1] ?? 0;
      const f = total ? elapsed / total : stop.shapeFrac;
      const target = trip.departSec + Math.round(f * runningTime(s) * 60);
      stop.t = Math.max(
        trip.stops[i - 1].t + 1,
        Math.min(target, trip.arriveSec - (trip.stops.length - 1 - i)),
      );
    }
    trip.stops[trip.stops.length - 1].t = trip.arriveSec;
    trip.end_time = new Date(trip.arriveSec * 1000).toISOString().slice(11, 16);
  }
  return trips.filter((t) => t.departSec < 22 * 3600);
}
