import { haversineM } from "../journey/network";
import type { GapEndpoint } from "../networkGaps";
import type { Service } from "./economy";
import busStops from "./busStops.json";
import { catchment, trainStations } from "./places";
import data from "./goLines.json";

type Coord = [number, number];
interface GoLine {
  route: string;
  name: string;
  type: number;
  /** Even interval with the same daily service as GO's weekday timetable. */
  headway: number;
  trips: number;
  total: number;
  /** Timetable paths these trips use. Other branches keep running. */
  shapes: string[];
  stops: string[];
  /** Path vertex for each stop. */
  at: number[];
  seconds: number[];
  path: Coord[];
}
export const maxGoStops = 60;
export const goLines = data as unknown as GoLine[];
const byRoute = new Map(goLines.map((line) => [line.route, line]));
export const isGoLine = (route: string) => byRoute.has(route);

const known = new Map<string, GapEndpoint>(
  [...busStops, ...trainStations].map(({ code, name, lat, lon }) => [
    code,
    { code, name, lat, lon },
  ]),
);

const km = (a: GapEndpoint, b: GapEndpoint) => haversineM(a, b) / 1000;
const apart = (a: Coord, b: Coord) =>
  Math.hypot((a[0] - b[0]) * 80, (a[1] - b[1]) * 111);

/** Daily trips from the residents near a line's stops. */
export function catchmentDemand(stops: GapEndpoint[], train: boolean) {
  return demandFrom(catchment(stops, train ? 2 : 1), train);
}
function demandFrom(people: number, train: boolean) {
  return Math.min(
    90000,
    Math.round((train ? 800 : 150) + people * (train ? 0.13 : 0.06)),
  );
}

// Residents near a stop the player adds may already have other GO service
// there. This line attracts only its share of the departures.
function editedDemand(line: GoLine, stops: GapEndpoint[]) {
  const train = line.type === 2;
  const radius = train ? 2 : 1;
  const original = new Set(line.stops);
  const counted = stops.filter((s) => original.has(s.code));
  let people = catchment(counted, radius);
  for (const stop of stops) {
    if (original.has(stop.code)) continue;
    let others = 0;
    for (const other of goLines) {
      if (other === line || other.type !== line.type) continue;
      if (other.stops.some((code) => km(known.get(code)!, stop) <= 0.5))
        others += 1 / other.headway;
    }
    const before = catchment(counted, radius);
    counted.push(stop);
    const share = 1 / (1 + others * line.headway);
    people += (catchment(counted, radius) - before) * share;
  }
  return demandFrom(people, train);
}

interface Track {
  /** Distance along the path at each vertex. */
  length: number[];
  /** Distance and timetable seconds at each GO stop, in order. */
  marks: { code: string; at: number; time: number }[];
}
const tracks = new Map<string, Track>();
function trackFor(line: GoLine) {
  const found = tracks.get(line.route);
  if (found) return found;
  const length = [0];
  for (let i = 1; i < line.path.length; i++)
    length.push(length[i - 1] + apart(line.path[i - 1], line.path[i]));
  let time = 0;
  const marks = line.stops.map((code, i) => {
    if (i) time += line.seconds[i - 1];
    return { code, at: length[line.at[i]], time };
  });
  const track = { length, marks };
  tracks.set(line.route, track);
  return track;
}

/** Where a stop sits on GO's route, or null if it isn't on it. */
function locate(line: GoLine, stop: GapEndpoint) {
  const { length, marks } = trackFor(line);
  const mark = marks.find((m) => m.code === stop.code);
  if (mark) return { at: mark.at, time: mark.time, existing: true };
  const point: Coord = [stop.lon, stop.lat];
  let best = line.type === 2 ? 0.5 : 0.2,
    at = -1;
  for (let i = 1; i < line.path.length; i++) {
    const [a, b] = [line.path[i - 1], line.path[i]];
    const dx = (b[0] - a[0]) * 80,
      dy = (b[1] - a[1]) * 111;
    const along = Math.max(
      0,
      Math.min(
        1,
        ((point[0] - a[0]) * 80 * dx + (point[1] - a[1]) * 111 * dy) /
          (dx * dx + dy * dy || 1),
      ),
    );
    const near: Coord = [
      a[0] + along * (b[0] - a[0]),
      a[1] + along * (b[1] - a[1]),
    ];
    const d = apart(point, near);
    if (d < best) {
      best = d;
      at = length[i - 1] + along * (length[i] - length[i - 1]);
    }
  }
  if (at < 0) return null;
  const next = marks.findIndex((m) => m.at >= at);
  const b = marks[Math.max(1, next)],
    a = marks[Math.max(1, next) - 1];
  const share = b.at > a.at ? (at - a.at) / (b.at - a.at) : 0;
  return { at, time: a.time + share * (b.time - a.time), existing: false };
}

/** Whether GO's own track already links two stops on a train line. */
export function onGoTrack(route: string, a: GapEndpoint, b: GapEndpoint) {
  const line = byRoute.get(route);
  return !!line && !!locate(line, a) && !!locate(line, b);
}

// A stretch of the path, in the direction of travel.
function between(line: GoLine, from: number, to: number): Coord[] {
  const { length } = trackFor(line);
  const point = (at: number): Coord => {
    const i = Math.max(
      1,
      length.findIndex((d) => d >= at),
    );
    const span = length[i] - length[i - 1];
    const share = span ? (at - length[i - 1]) / span : 0;
    const [a, b] = [line.path[i - 1], line.path[i]];
    return [a[0] + share * (b[0] - a[0]), a[1] + share * (b[1] - a[1])];
  };
  const [low, high] = from < to ? [from, to] : [to, from];
  const inside = line.path.filter(
    (_, i) => length[i] > low && length[i] < high,
  );
  if (from > to) inside.reverse();
  return [point(from), ...inside, point(to)];
}

const services = new Map<string, Service>();
/** GO's own service, in the same terms as a player's line. */
export function goService(route: string): Service {
  const found = services.get(route);
  if (found) return found;
  const line = byRoute.get(route)!;
  const service = build(
    line,
    line.stops.map((code) => known.get(code)!),
    line.headway,
    line.seconds,
    line.path,
  );
  services.set(route, service);
  return service;
}

function build(
  line: GoLine,
  stops: GapEndpoint[],
  headway: number,
  legSeconds: number[],
  path: Coord[],
): Service {
  const train = line.type === 2;
  return {
    id: "go-" + line.route,
    go: line.route,
    name: train ? line.name + " line" : line.route + " " + line.name,
    stops,
    legSeconds,
    path,
    vehicle: train ? "rail" : "coach",
    minutes: Math.ceil(legSeconds.reduce((a, b) => a + b, 0) / 60),
    headway,
    // Both sides of the comparison use the same residents model.
    demand: editedDemand(line, stops),
    transfers: 0,
    comparison: null,
    diversion: 0,
    tollKm: 0,
    terminal: false,
    priority: false,
  };
}

/** The part of an edited bus line that leaves GO's route and needs roads. */
export function detour(route: string, stops: GapEndpoint[]) {
  const line = byRoute.get(route)!;
  const off = stops.map((stop) => !locate(line, stop));
  const legs = stops.slice(1).map((_, i) => off[i] || off[i + 1]);
  const from = legs.indexOf(true);
  return from < 0 ? null : { from, to: legs.lastIndexOf(true) + 1 };
}

/** Road directions for the stops in `detour`. */
export interface Roads {
  path?: Coord[];
  legSeconds?: number[];
}
export function editGoLine(
  route: string,
  stops: GapEndpoint[],
  headway: number,
  roads: Roads = {},
): Service | null {
  const line = byRoute.get(route);
  if (
    !line ||
    stops.length < 2 ||
    stops.length > maxGoStops ||
    new Set(stops.map((s) => s.code)).size !== stops.length ||
    stops.some((s) => !s.name.trim())
  )
    return null;
  const base = goService(route);
  if (sameStops(base.stops, stops)) return { ...base, headway };
  const train = line.type === 2;
  const { marks } = trackFor(line);
  const places = stops.map((stop) => locate(line, stop));
  const window = train ? null : detour(route, stops);
  const path: Coord[] = [];
  const seconds = stops.slice(1).map((stop, i) => {
    const a = places[i],
      b = places[i + 1];
    if (a && b) {
      path.push(...between(line, a.at, b.at));
      const travel = Math.abs(b.time - a.time);
      const [low, high] = [Math.min(a.at, b.at), Math.max(a.at, b.at)];
      const skipped = marks.filter((m) => m.at > low && m.at < high).length;
      // A stop takes a minute. Skipping can't save over a third of a leg.
      const saved = Math.min(travel / 3, 60 * skipped);
      return Math.max(30, Math.round(travel - saved + (b.existing ? 0 : 60)));
    }
    path.push([stops[i].lon, stops[i].lat], [stop.lon, stop.lat]);
    const road = window && roads.legSeconds?.[i - window.from];
    if (road) return Math.max(30, Math.round(road * 1.12)) + (i ? 60 : 0);
    const direct = km(stops[i], stop);
    return Math.ceil(train ? direct * 48 : direct * 1.3 * 80) + 60;
  });
  if (window && roads.path) {
    const before = legsPath(line, places.slice(0, window.from + 1));
    const after = legsPath(line, places.slice(window.to));
    path.splice(0, path.length, ...before, ...roads.path, ...after);
  }
  return build(line, stops, headway, seconds, path);
}
function legsPath(line: GoLine, places: ReturnType<typeof locate>[]) {
  return places.slice(1).flatMap((b, i) => between(line, places[i]!.at, b!.at));
}

const sameStops = (a: GapEndpoint[], b: GapEndpoint[]) =>
  a.length === b.length && a.every((s, i) => s.code === b[i].code);

/**
 * Trip time to compare with GO's. Only stops on both versions count, so
 * dropping a distant terminal doesn't look like a faster trip for everyone.
 */
export function comparableMinutes(service: Service) {
  if (!service.go || !service.legSeconds) return service.minutes;
  const base = goService(service.go);
  const { marks } = trackFor(byRoute.get(service.go)!);
  const times = new Map(marks.map((m) => [m.code, m.time]));
  let elapsed = 0;
  const shared: { now: number; before: number }[] = [];
  service.stops.forEach((stop, i) => {
    if (i) elapsed += service.legSeconds![i - 1];
    const before = times.get(stop.code);
    if (before !== undefined) shared.push({ now: elapsed, before });
  });
  if (shared.length < 2) return service.minutes;
  const [first, last] = [shared[0], shared[shared.length - 1]];
  const before = Math.abs(last.before - first.before);
  return before
    ? (base.minutes * (last.now - first.now)) / before
    : service.minutes;
}

/** Whether the player changed anything from GO's service. */
export function changed(service: Service) {
  if (!service.go) return true;
  const base = goService(service.go);
  return (
    service.headway !== base.headway ||
    service.vehicle !== base.vehicle ||
    !sameStops(service.stops, base.stops)
  );
}

/** Put a new stop where it adds the least distance to the line. */
export function insertStop(stops: GapEndpoint[], stop: GapEndpoint) {
  let best = Infinity,
    index = stops.length;
  for (let i = 0; i <= stops.length; i++) {
    const before = stops[i - 1],
      after = stops[i];
    const added =
      (before ? km(before, stop) : 0) +
      (after ? km(stop, after) : 0) -
      (before && after ? km(before, after) : 0);
    if (added < best) {
      best = added;
      index = i;
    }
  }
  return [...stops.slice(0, index), stop, ...stops.slice(index)];
}

/** Timetable paths replaced by the player's edits. */
export function replacedShapes(routes: string[]) {
  return new Set(routes.flatMap((route) => byRoute.get(route)?.shapes ?? []));
}
