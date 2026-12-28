import type { GapEndpoint, NetworkGap } from "../networkGaps";
import { haversineM } from "../journey/network";
import type { VehicleType } from "../operations";
import { costs } from "./costs";
import { goService, onGoTrack } from "./goLines";
import { placed } from "./places";

export interface Service {
  id: string;
  /** The GO route this line changes. GO still pays for its own service. */
  go?: string;
  name: string;
  stops: GapEndpoint[];
  legSeconds?: number[];
  path?: [number, number][];
  vehicle: VehicleType;
  minutes: number;
  headway: number;
  demand: number;
  transfers: number;
  comparison: number | null;
  diversion: number;
  tollKm: number;
  terminal: boolean;
  priority: boolean;
}
export interface Assets {
  coach: number;
  double: number;
  rail: number;
  terminals: string[];
  priority: string[];
  stations: string[];
  track: string[];
}
export const minHeadway = 1;
export const maxHeadway = 240;
export function validFrequency(minutes: number) {
  return (
    Number.isInteger(minutes) && minutes >= minHeadway && minutes <= maxHeadway
  );
}
export function existingAssets(): Assets {
  return {
    coach: 0,
    double: 0,
    rail: 0,
    terminals: [],
    priority: [],
    stations: [],
    track: [],
  };
}
export function proposed(
  g: Pick<
    NetworkGap,
    | "id"
    | "headline"
    | "stops"
    | "headway"
    | "proposedMin"
    | "demand"
    | "current"
  >,
): Service {
  return {
    id: g.id,
    name: g.headline,
    stops: g.stops,
    vehicle: "coach",
    minutes: g.proposedMin,
    headway: g.headway,
    demand: g.demand,
    transfers: g.current.transfers,
    comparison: g.current.minutes,
    diversion: 0.25,
    tollKm: 0,
    terminal: false,
    priority: false,
  };
}
export function lengthKm(stops: GapEndpoint[]) {
  let km = 0;
  for (let i = 1; i < stops.length; i++)
    km += haversineM(stops[i - 1], stops[i]) / 1000;
  return km;
}
export function runningTime(s: Service) {
  return Math.ceil(s.minutes * (s.priority ? 0.88 : 1));
}
export function cycle(s: Service) {
  return 2 * (runningTime(s) + (s.terminal ? 6 : 10));
}
export function fleetNeeded(s: Service) {
  const scheduled = Math.ceil(cycle(s) / s.headway);
  const spares = Math.ceil(scheduled * 0.15);
  return { scheduled, spares, total: scheduled + spares };
}
// Count actual departures before the 22:00 cutoff. The first return is
// staggered by the time to reach and turn at the opposite terminal.
export function departures(s: Service) {
  const offset = (cycle(s) / 2) % s.headway;
  return Math.ceil(960 / s.headway) + Math.ceil((960 - offset) / s.headway);
}
export function serviceCost(s: Service) {
  const trips = departures(s);
  const hours = ((trips * cycle(s)) / 120) * 1.1;
  const rail = s.vehicle === "rail";
  const labour = Math.round(
    hours * (rail ? costs.trainHour.value : costs.busHour.value),
  );
  const access = Math.round(
    trips *
      (rail
        ? lengthKm(s.stops) * costs.track.value
        : s.tollKm * costs.toll.value),
  );
  return { hours, labour, access, total: labour + access };
}
// GO funds its own service. The player pays for anything beyond it on a line
// they change, and any savings stay with GO.
export function addedCost(s: Service) {
  const cost = serviceCost(s);
  if (!s.go) return cost;
  const base = serviceCost(goService(s.go));
  const labour = Math.max(0, cost.labour - base.labour);
  const access = Math.max(0, cost.access - base.access);
  return {
    hours: Math.max(0, cost.hours - base.hours),
    labour,
    access,
    total: labour + access,
  };
}
// Vehicles beyond those GO already runs on the line.
export function addedFleet(s: Service) {
  const { total } = fleetNeeded(s);
  if (!s.go) return total;
  const base = goService(s.go);
  return s.vehicle === base.vehicle
    ? Math.max(0, total - fleetNeeded(base).total)
    : total;
}
// What a train line still needs before it can open. GO's own stations are
// already there. Anything built stays with the player and can be shared.
export function construction(services: Service[], owned: Assets) {
  const stations = [...owned.stations],
    track = [...owned.track];
  let km = 0;
  for (const s of services) {
    if (s.vehicle !== "rail") continue;
    s.stops.forEach((stop, i) => {
      if (placed(stop) && !stations.includes(stop.code))
        stations.push(stop.code);
      if (!i || (s.go && onGoTrack(s.go, s.stops[i - 1], stop))) return;
      const segment = [s.stops[i - 1].code, stop.code].sort().join(":");
      if (track.includes(segment)) return;
      track.push(segment);
      km += lengthKm([s.stops[i - 1], stop]);
    });
  }
  const newStations = stations.length - owned.stations.length;
  const stationCost = newStations * costs.station.value;
  const trackCost = Math.round(km * costs.newTrack.value);
  return {
    stations,
    track,
    newStations,
    km,
    stationCost,
    trackCost,
    total: stationCost + trackCost,
  };
}
export const trainPrice = costs.locomotive.value + 12 * costs.coachRail.value;
export function investment(services: Service[], owned: Assets) {
  const building = construction(services, owned);
  const assets: Assets = {
    ...owned,
    stations: building.stations,
    track: building.track,
    terminals: [...owned.terminals],
    priority: [...owned.priority],
  };
  const needed = { coach: 0, double: 0, rail: 0 };
  let upgrades = 0;
  for (const s of services) {
    needed[s.vehicle] += addedFleet(s);
    if (s.terminal && !assets.terminals.includes(s.id)) {
      assets.terminals.push(s.id);
      upgrades += costs.terminal.value;
    }
    if (s.priority && !assets.priority.includes(s.id)) {
      assets.priority.push(s.id);
      upgrades += costs.priority.value;
    }
  }
  const purchased = { coach: 0, double: 0, rail: 0 };
  for (const type of ["coach", "double", "rail"] as const) {
    purchased[type] = Math.max(0, needed[type] - owned[type]);
    if (type !== "rail") assets[type] += purchased[type];
  }
  const buses =
    purchased.coach * costs.coach.value + purchased.double * costs.double.value;
  const rental = Math.round((purchased.rail * trainPrice) / (30 * 365));
  return {
    assets,
    purchased,
    upgrades,
    buses,
    building,
    rental,
    total: upgrades + buses + building.total,
  };
}
export function retention(reliability: number, peak: number, cut: boolean) {
  return Math.max(
    0.4,
    1 -
      (1 - reliability) * 0.6 -
      Math.max(0, peak - 0.8) * 0.9 -
      (cut ? 0.15 : 0),
  );
}
export function ridership(
  s: Service,
  fare: number,
  reliability: number,
  trust: number,
  frequency = 1 - Math.exp(-45 / s.headway),
) {
  const minutes = runningTime(s);
  const timeFactor =
    s.comparison === null
      ? 60 / (60 + minutes)
      : Math.min(1.4, s.comparison / (minutes + 30));
  const fareFactor = Math.exp(-0.075 * (fare - costs.fare.value));
  return Math.round(
    s.demand *
      frequency *
      timeFactor *
      (1 + 0.1 * s.transfers) *
      fareFactor *
      reliability *
      trust *
      (s.terminal ? 1.08 : 1),
  );
}
export function incremental(gross: number, diversion: number) {
  return Math.round(gross * (1 - diversion));
}
