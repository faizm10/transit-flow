/**
 * Reduce a GTFS zip to a `FeedSummary`.
 *
 * Built to stay smooth on large feeds: only the files we need are inflated
 * (shapes.txt, often the second largest, is never touched), each is streamed
 * rather than loaded whole, and stop times are kept only for trips that run on
 * one of the three typical days. Runs in a worker in the browser, and in Node
 * for the bundled GO summaries and the tests.
 */

import { Inflate } from "fflate";
import { preflightGtfsArchive } from "../gtfs/preflight";
import { MAX_UNCOMPRESSED_BYTES, parseGtfsTime } from "../gtfs/spec";
import { StreamingCsv } from "../gtfs/streamingCsv";
import { readEntryDataRange, readZipIndex, type ZipEntry } from "../gtfs/zipIndex";
import { DAY_TYPES, type DayType, type FeedSummary, type SummaryRoute, type SummaryStop } from "./types";

/** Reads a named column from the current row; "" when absent. */
type Get = (column: string) => string;

const DAY_MS = 24 * 3600 * 1000;
/** Stops a nonsense end_date (say, year 9999) from expanding forever. */
const MAX_SERVICE_DAYS = 3660;
const WEEKDAY_COLUMNS = [
  "sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday",
];

// ── Reading ─────────────────────────────────────────────────────────────────

/** Inflate fallback for browsers without `DecompressionStream("deflate-raw")`. */
function inflateWithFflate(): TransformStream<Uint8Array, Uint8Array> {
  const inflate = new Inflate();
  return new TransformStream({
    start(controller) {
      inflate.ondata = (chunk) => controller.enqueue(chunk);
    },
    transform(chunk) {
      inflate.push(chunk);
    },
    flush() {
      inflate.push(new Uint8Array(0), true);
    },
  });
}

function inflater(): ReadableWritablePair<Uint8Array, Uint8Array> {
  try {
    return new DecompressionStream("deflate-raw") as unknown as ReadableWritablePair<Uint8Array, Uint8Array>;
  } catch {
    return inflateWithFflate();
  }
}

async function readRows(
  file: Blob,
  entry: ZipEntry,
  onRow: (get: Get) => void,
  onBytes: (compressedBytes: number) => void
): Promise<void> {
  const range = await readEntryDataRange(file, entry);
  if (!range || (entry.method !== 0 && entry.method !== 8)) {
    throw new Error(`Could not read ${entry.name} from this zip.`);
  }

  let fields: string[] = [];
  let columns: Map<string, number> | null = null;
  const get: Get = (column) => {
    const i = columns!.get(column);
    return i === undefined ? "" : (fields[i] ?? "").trim();
  };
  const csv: StreamingCsv = new StreamingCsv((row) => {
    columns ??= new Map(csv.header!.map((name, i) => [name, i]));
    fields = row;
    onRow(get);
  });

  const counted = (file.slice(range.start, range.end).stream() as ReadableStream<Uint8Array>).pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        onBytes(chunk.byteLength);
        controller.enqueue(chunk);
      },
    })
  );
  const reader = (entry.method === 8 ? counted.pipeThrough(inflater()) : counted).getReader();
  const decoder = new TextDecoder("utf-8");
  let inflated = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      inflated += value.byteLength;
      if (inflated > MAX_UNCOMPRESSED_BYTES) throw new Error("too large");
      csv.push(decoder.decode(value, { stream: true }));
    }
  } catch {
    throw new Error(`${entry.name} is damaged and could not be read.`);
  }
  csv.push(decoder.decode(), true);
}

// ── Dates ───────────────────────────────────────────────────────────────────

function toUtc(date: string): number {
  return Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8));
}

function fromUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10).replace(/-/g, "");
}

function dayTypeOf(date: string): DayType {
  const dow = new Date(toUtc(date)).getUTCDay();
  return dow === 0 ? "sunday" : dow === 6 ? "saturday" : "weekday";
}

/**
 * The most ordinary date of each type: the latest one carrying the most
 * common trip total. That sidesteps holidays and short seasonal bumps, which an
 * average or the first date in the feed would not. When no total repeats, the
 * date closest to the median wins.
 */
export function pickTypicalDates(tripsByDate: Map<string, number>): Record<DayType, string | null> {
  const picked: Record<DayType, string | null> = { weekday: null, saturday: null, sunday: null };
  for (const type of DAY_TYPES) {
    const dates = [...tripsByDate].filter(([d, n]) => n > 0 && dayTypeOf(d) === type).sort();
    if (dates.length === 0) continue;
    const totals = dates.map(([, n]) => n).sort((a, b) => a - b);
    const median = totals[Math.floor(totals.length / 2)];
    const frequency = new Map<number, number>();
    for (const n of totals) frequency.set(n, (frequency.get(n) ?? 0) + 1);
    const [typical] = [...frequency].sort(
      (a, b) => b[1] - a[1] || Math.abs(a[0] - median) - Math.abs(b[0] - median) || b[0] - a[0]
    )[0];
    picked[type] = dates.findLast(([, n]) => n === typical)![0];
  }
  return picked;
}

// ── Main ────────────────────────────────────────────────────────────────────

interface RawRoute {
  id: string;
  agency: string;
  shortName: string;
  longName: string;
  type: number;
  color: string;
  dates: Set<string>;
}

/**
 * Agencies re-issue a route under a new ID for each schedule period, so one
 * feed can list the same line twice. Fold those together, but keep routes apart
 * when they share a number, have different names and run on the same dates.
 */
function mergeRoutes(routes: RawRoute[]): RawRoute[][] {
  const byNumber = new Map<string, RawRoute[][]>();
  for (const route of routes) {
    const number = route.shortName || route.longName || route.id;
    const key = [route.agency, number, route.type].join("\u0001").toLowerCase();
    const groups = byNumber.get(key) ?? [];
    byNumber.set(key, groups);
    const same = groups.find((group) =>
      group.every(
        (other) =>
          other.longName.toLowerCase() === route.longName.toLowerCase() ||
          ![...route.dates].some((d) => other.dates.has(d))
      )
    );
    if (same) same.push(route);
    else groups.push([route]);
  }
  return [...byNumber.values()].flat();
}

export async function summarizeFeed(
  file: File,
  onProgress: (fraction: number) => void = () => {}
): Promise<FeedSummary> {
  const preflight = await preflightGtfsArchive(file);
  const problem = preflight.problems.find((p) => p.severity === "error");
  if (problem) throw new Error(problem.message);
  const index = await readZipIndex(file);
  if (!index.ok || !preflight.layout || preflight.layout.root === null) {
    throw new Error("This file could not be opened as a zip. Try downloading the feed again.");
  }

  const root = preflight.layout.root;
  const entryFor = (name: string) => index.entries.find((e) => e.name === root + name);
  const needed = [
    "agency.txt", "stops.txt", "routes.txt", "calendar.txt", "calendar_dates.txt",
    "trips.txt", "frequencies.txt", "stop_times.txt",
  ];
  const totalBytes = needed.reduce((sum, n) => sum + (entryFor(n)?.compressedSize ?? 0), 0) || 1;
  let readBytes = 0;
  const read = async (name: string, onRow: (get: Get) => void) => {
    const entry = entryFor(name);
    if (!entry) return;
    await readRows(file, entry, onRow, (n) => {
      readBytes += n;
      onProgress(Math.min(1, readBytes / totalBytes));
    });
  };

  // ── Agencies, stops, routes ───────────────────────────────────────────────
  const agencyNames = new Map<string, string>();
  await read("agency.txt", (get) => {
    const name = get("agency_name");
    if (name) agencyNames.set(get("agency_id"), name);
  });
  const agencies = [...new Set(agencyNames.values())];

  const rawStops = new Map<string, SummaryStop & { parent: string }>();
  await read("stops.txt", (get) => {
    const id = get("stop_id");
    if (!id) return;
    rawStops.set(id, {
      id,
      name: get("stop_name") || id,
      lat: Number(get("stop_lat")) || 0,
      lon: Number(get("stop_lon")) || 0,
      parent: get("parent_station"),
    });
  });

  const rawRoutes = new Map<string, RawRoute>();
  await read("routes.txt", (get) => {
    const id = get("route_id");
    if (!id) return;
    const color = get("route_color").replace(/^#/, "");
    const type = Number.parseInt(get("route_type"), 10);
    rawRoutes.set(id, {
      id,
      agency: agencyNames.get(get("agency_id")) ?? agencies[0] ?? "",
      shortName: get("route_short_name"),
      longName: get("route_long_name"),
      type: Number.isNaN(type) ? 3 : type,
      color: /^[0-9a-f]{6}$/i.test(color) ? `#${color.toLowerCase()}` : "",
      dates: new Set(),
    });
  });

  // ── Which dates each service runs ─────────────────────────────────────────
  const serviceDates = new Map<string, Set<string>>();
  const datesOf = (service: string) => {
    let dates = serviceDates.get(service);
    if (!dates) serviceDates.set(service, (dates = new Set()));
    return dates;
  };
  await read("calendar.txt", (get) => {
    const from = get("start_date");
    const to = get("end_date");
    if (!/^\d{8}$/.test(from) || !/^\d{8}$/.test(to)) return;
    const runs = WEEKDAY_COLUMNS.map((c) => get(c) === "1");
    const dates = datesOf(get("service_id"));
    const last = Math.min(toUtc(to), toUtc(from) + MAX_SERVICE_DAYS * DAY_MS);
    for (let t = toUtc(from); t <= last; t += DAY_MS) {
      if (runs[new Date(t).getUTCDay()]) dates.add(fromUtc(t));
    }
  });
  await read("calendar_dates.txt", (get) => {
    const date = get("date");
    if (!/^\d{8}$/.test(date)) return;
    if (get("exception_type") === "2") datesOf(get("service_id")).delete(date);
    else datesOf(get("service_id")).add(date);
  });

  // ── Trips ─────────────────────────────────────────────────────────────────
  const trips = new Map<string, { route: string; service: string }>();
  const tripsPerService = new Map<string, number>();
  const routeServices = new Map<string, Set<string>>();
  await read("trips.txt", (get) => {
    const id = get("trip_id");
    const route = get("route_id");
    const service = get("service_id");
    if (!id || !rawRoutes.has(route)) return;
    trips.set(id, { route, service });
    tripsPerService.set(service, (tripsPerService.get(service) ?? 0) + 1);
    const services = routeServices.get(route) ?? new Set();
    routeServices.set(route, services.add(service));
  });

  const tripsByDate = new Map<string, number>();
  for (const [service, count] of tripsPerService) {
    for (const date of serviceDates.get(service) ?? []) {
      tripsByDate.set(date, (tripsByDate.get(date) ?? 0) + count);
    }
  }
  if (tripsByDate.size === 0) {
    throw new Error("This feed has no trips on any date, so there is nothing to compare.");
  }
  for (const [route, services] of routeServices) {
    const dates = rawRoutes.get(route)!.dates;
    for (const service of services) for (const d of serviceDates.get(service) ?? []) dates.add(d);
  }

  const dates = pickTypicalDates(tripsByDate);
  const dayTypesOf = new Map<string, DayType[]>();
  for (const service of tripsPerService.keys()) {
    const on = serviceDates.get(service);
    const types = DAY_TYPES.filter((type) => dates[type] && on?.has(dates[type]));
    if (types.length > 0) dayTypesOf.set(service, types);
  }

  const headways = new Map<string, [start: number, end: number, every: number][]>();
  await read("frequencies.txt", (get) => {
    const start = parseGtfsTime(get("start_time"));
    const end = parseGtfsTime(get("end_time"));
    const every = Number(get("headway_secs"));
    if (start === null || end === null || !(every > 0)) return;
    const list = headways.get(get("trip_id")) ?? [];
    list.push([start, end, every]);
    headways.set(get("trip_id"), list);
  });

  // ── Stop times ────────────────────────────────────────────────────────────
  const stationOf = (id: string): string => {
    const parent = rawStops.get(id)?.parent;
    return parent && rawStops.has(parent) ? parent : id;
  };
  const stationIndex = new Map<string, number>();
  const stops: SummaryStop[] = [];
  const indexByStop = new Map<string, number>();
  /** Index of the station a stop belongs to; -1 when stops.txt lacks it. */
  const indexOf = (stopId: string): number => {
    const known = indexByStop.get(stopId);
    if (known !== undefined) return known;
    const id = stationOf(stopId);
    const stop = rawStops.get(id);
    let i = stop ? stationIndex.get(id) ?? -1 : -1;
    if (stop && i === -1) {
      i = stops.length;
      stationIndex.set(id, i);
      stops.push({ id, name: stop.name, lat: stop.lat, lon: stop.lon });
    }
    indexByStop.set(stopId, i);
    return i;
  };

  // trip → flat [sequence, stop, arrival, departure, …]; -1 marks a blank time.
  const calls = new Map<string, number[]>();
  await read("stop_times.txt", (get) => {
    const tripId = get("trip_id");
    const trip = trips.get(tripId);
    if (!trip) return;
    // The vehicle passes through without letting anyone on or off.
    if (get("pickup_type") === "1" && get("drop_off_type") === "1") return;
    const stop = indexOf(get("stop_id"));
    if (stop === -1 || !dayTypesOf.has(trip.service)) return;
    let rows = calls.get(tripId);
    if (!rows) calls.set(tripId, (rows = []));
    const arrival = parseGtfsTime(get("arrival_time"));
    const departure = parseGtfsTime(get("departure_time"));
    rows.push(Number(get("stop_sequence")), stop, arrival ?? departure ?? -1, departure ?? arrival ?? -1);
  });
  if (stops.length === 0) {
    throw new Error("This feed's stop times don't match its trips and stops, so it can't be compared.");
  }

  // ── Assemble ──────────────────────────────────────────────────────────────
  const active = [...rawRoutes.values()].filter((r) => r.dates.size > 0);
  const routeOf = new Map<string, { route: SummaryRoute; patternIds: Map<string, number> }>();
  const routes: SummaryRoute[] = [];
  for (const group of mergeRoutes(active)) {
    // The latest period carries the name riders will see going forward.
    const latest = group.reduce((a, b) => ([...b.dates].sort().at(-1)! > [...a.dates].sort().at(-1)! ? b : a));
    const route: SummaryRoute = {
      id: latest.id,
      agency: latest.agency,
      shortName: latest.shortName,
      longName: latest.longName,
      type: latest.type,
      color: latest.color,
      patterns: [],
      trips: { weekday: [], saturday: [], sunday: [] },
    };
    routes.push(route);
    const target = { route, patternIds: new Map<string, number>() };
    for (const raw of group) routeOf.set(raw.id, target);
  }

  for (const [tripId, rows] of calls) {
    const trip = trips.get(tripId)!;
    const { route, patternIds } = routeOf.get(trip.route)!;
    const order = Array.from({ length: rows.length / 4 }, (_, i) => i * 4).sort((a, b) => rows[a] - rows[b]);
    const first = rows[order[0] + 3];
    const last = rows[order[order.length - 1] + 2];
    if (order.length < 2 || first < 0 || last < 0) continue;

    // Platforms of one station can be consecutive calls; count the station once.
    const pattern = order.map((o) => rows[o + 1]).filter((s, i, all) => s !== all[i - 1]);
    const key = pattern.join();
    let patternId = patternIds.get(key);
    if (patternId === undefined) {
      patternId = route.patterns.push(pattern) - 1;
      patternIds.set(key, patternId);
    }

    // FNV-1a over times relative to departure: equal hashes, equal timings.
    let hash = 0x811c9dc5;
    for (const o of order) {
      for (const t of [rows[o + 2], rows[o + 3]]) {
        hash = Math.imul(hash ^ (t < 0 ? -1 : t - first), 0x01000193);
      }
    }

    const starts: number[] = [];
    const frequency = headways.get(tripId);
    if (!frequency) starts.push(first);
    else for (const [from, to, every] of frequency) for (let t = from; t < to; t += every) starts.push(t);

    for (const type of dayTypesOf.get(trip.service)!) {
      for (const start of starts) route.trips[type].push(patternId, start, start + last - first, hash);
    }
  }

  const allDates = [...tripsByDate.keys()].sort();
  onProgress(1);
  return {
    version: 1,
    agencies,
    start: allDates[0],
    end: allDates[allDates.length - 1],
    dates,
    stops,
    routes,
  };
}
