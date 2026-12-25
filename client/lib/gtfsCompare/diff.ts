/**
 * What changed between two feed summaries, in terms a rider would recognise.
 *
 * IDs are the last resort for matching routes: GO, like many agencies, puts the
 * schedule period in the route ID, so comparing IDs would report every route as
 * removed and re-added on every release.
 */

import {
  DAY_TYPES,
  TRIP_FIELDS,
  type AdjustedTrip,
  type DayType,
  type DepartureGroup,
  type FeedDiff,
  type FeedSummary,
  type RouteDayDiff,
  type RouteDiff,
  type StopsDiff,
  type SummaryRoute,
  type SummaryStop,
} from "./types";

/** A trip that moved by no more than this is the same trip, not cancelled and replaced. */
const RETIMED_WITHIN_SECS = 15 * 60;
const MOVED_METERS = 50;
/** A stop re-issued under a new ID must keep its name and stay this close. */
const SAME_STOP_METERS = 250;
/** Same ID but a new name this far away: the ID was reused for another stop. */
const REUSED_ID_METERS = 1000;

const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

function metersBetween(a: SummaryStop, b: SummaryStop): number {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * 6371000;
}

// ── Matching ────────────────────────────────────────────────────────────────

/** Old stop index → new stop index. */
function matchStops(oldStops: SummaryStop[], newStops: SummaryStop[]): Map<number, number> {
  const matches = new Map<number, number>();
  const newById = new Map(newStops.map((s, i) => [s.id, i]));
  const taken = new Set<number>();
  oldStops.forEach((stop, i) => {
    const j = newById.get(stop.id);
    if (j === undefined) return;
    const other = newStops[j];
    if (normalize(other.name) !== normalize(stop.name) && metersBetween(stop, other) > REUSED_ID_METERS) return;
    matches.set(i, j);
    taken.add(j);
  });

  const freeByName = new Map<string, number[]>();
  newStops.forEach((stop, j) => {
    if (taken.has(j)) return;
    const name = normalize(stop.name);
    freeByName.set(name, [...(freeByName.get(name) ?? []), j]);
  });
  oldStops.forEach((stop, i) => {
    if (matches.has(i)) return;
    const nearest = (freeByName.get(normalize(stop.name)) ?? [])
      .filter((j) => !taken.has(j))
      .map((j) => ({ j, meters: metersBetween(stop, newStops[j]) }))
      .sort((a, b) => a.meters - b.meters)[0];
    if (!nearest || nearest.meters > SAME_STOP_METERS) return;
    matches.set(i, nearest.j);
    taken.add(nearest.j);
  });
  return matches;
}

/** Tried in order; each pairs up only keys that are unambiguous on both sides. */
const ROUTE_KEYS: ((r: SummaryRoute) => string)[] = [
  (r) => r.shortName && [r.agency, r.shortName, r.type, r.longName].join("\u0001"),
  (r) => r.shortName && [r.agency, r.shortName, r.type].join("\u0001"),
  (r) => r.shortName && [r.shortName, r.type].join("\u0001"),
  (r) => r.longName && [r.longName, r.type].join("\u0001"),
  (r) => r.id,
];

function matchRoutes(oldRoutes: SummaryRoute[], newRoutes: SummaryRoute[]): Map<SummaryRoute, SummaryRoute> {
  const matches = new Map<SummaryRoute, SummaryRoute>();
  let oldLeft = oldRoutes;
  let newLeft = newRoutes;
  for (const keyOf of ROUTE_KEYS) {
    const index = (routes: SummaryRoute[]) => {
      const byKey = new Map<string, SummaryRoute[]>();
      for (const route of routes) {
        const key = normalize(keyOf(route));
        if (key) byKey.set(key, [...(byKey.get(key) ?? []), route]);
      }
      return byKey;
    };
    const newByKey = index(newLeft);
    const matchedNew = new Set<SummaryRoute>();
    for (const [key, candidates] of index(oldLeft)) {
      const others = newByKey.get(key);
      if (candidates.length !== 1 || others?.length !== 1) continue;
      matches.set(candidates[0], others[0]);
      matchedNew.add(others[0]);
    }
    oldLeft = oldLeft.filter((r) => !matches.has(r));
    newLeft = newLeft.filter((r) => !matchedNew.has(r));
  }
  return matches;
}

// ── Departures ──────────────────────────────────────────────────────────────

interface Trip {
  departure: number;
  arrival: number;
  hash: number;
  /** Stops in the shared numbering, so both feeds can be compared directly. */
  stops: number[];
  stopsKey: string;
}

function tripsOf(route: SummaryRoute | null, day: DayType, shared: (stop: number) => number): Trip[] {
  if (!route) return [];
  const patterns = route.patterns.map((p) => {
    const stops = p.map(shared);
    return { stops, stopsKey: stops.join() };
  });
  const flat = route.trips[day];
  const trips: Trip[] = [];
  for (let i = 0; i < flat.length; i += TRIP_FIELDS) {
    trips.push({ ...patterns[flat[i]], departure: flat[i + 1], arrival: flat[i + 2], hash: flat[i + 3] });
  }
  return trips.sort((a, b) => a.departure - b.departure || a.arrival - b.arrival);
}

/** Remove and return pairs that agree on `keyOf`. */
function takePairs(oldTrips: Trip[], newTrips: Trip[], keyOf: (t: Trip) => string): {
  pairs: [Trip, Trip][];
  oldLeft: Trip[];
  newLeft: Trip[];
} {
  const waiting = new Map<string, Trip[]>();
  for (const trip of newTrips) {
    const list = waiting.get(keyOf(trip));
    if (list) list.push(trip);
    else waiting.set(keyOf(trip), [trip]);
  }
  const pairs: [Trip, Trip][] = [];
  const used = new Set<Trip>();
  const oldLeft = oldTrips.filter((trip) => {
    const match = waiting.get(keyOf(trip))?.shift();
    if (!match) return true;
    pairs.push([trip, match]);
    used.add(match);
    return false;
  });
  return { pairs, oldLeft, newLeft: newTrips.filter((t) => !used.has(t)) };
}

/** Pair trips whose `timeOf` is within the window, closest first. */
function takeNearby(oldTrips: Trip[], newTrips: Trip[], timeOf: (t: Trip) => number) {
  const byTime = (a: Trip, b: Trip) => timeOf(a) - timeOf(b);
  const olds = [...oldTrips].sort(byTime);
  const news = [...newTrips].sort(byTime);
  const candidates: { a: Trip; b: Trip; gap: number }[] = [];
  let start = 0;
  for (const a of olds) {
    while (start < news.length && timeOf(news[start]) < timeOf(a) - RETIMED_WITHIN_SECS) start++;
    for (let j = start; j < news.length; j++) {
      const gap = timeOf(news[j]) - timeOf(a);
      if (gap > RETIMED_WITHIN_SECS) break;
      candidates.push({ a, b: news[j], gap: Math.abs(gap) });
    }
  }
  candidates.sort((x, y) => x.gap - y.gap);
  const used = new Set<Trip>();
  const pairs: [Trip, Trip][] = [];
  for (const { a, b } of candidates) {
    if (used.has(a) || used.has(b)) continue;
    used.add(a).add(b);
    pairs.push([a, b]);
  }
  pairs.sort((x, y) => x[0].departure - y[0].departure);
  return {
    pairs,
    oldLeft: oldTrips.filter((t) => !used.has(t)),
    newLeft: newTrips.filter((t) => !used.has(t)),
  };
}

function groupBy<T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(keyOf(item));
    if (group) group.push(item);
    else groups.set(keyOf(item), [item]);
  }
  return groups;
}

function diffDay(oldTrips: Trip[], newTrips: Trip[], nameOf: (stop: number) => string): RouteDayDiff {
  // By name, so moving to the stop across the street is not a lost station.
  const namesOnlyIn = (stops: Iterable<number>, others: Iterable<number>) => {
    const known = new Set([...others].map(nameOf));
    return [...new Set([...stops].map(nameOf))].filter((name) => !known.has(name));
  };
  const originOf = (t: Trip) => nameOf(t.stops[0]);
  const destinationOf = (t: Trip) => nameOf(t.stops[t.stops.length - 1]);
  const endsOf = (t: Trip) => `${originOf(t)}\u0001${destinationOf(t)}`;
  const grouped = <T,>(entries: { trip: Trip; item: T }[]): DepartureGroup<T>[] =>
    [...groupBy(entries, (e) => endsOf(e.trip)).values()].map((group) => ({
      from: originOf(group[0].trip),
      to: destinationOf(group[0].trip),
      items: group.map((e) => e.item),
    }));

  // 1. Between the same two ends: unchanged, then same departure, then nearby.
  const adjustedPairs: [Trip, Trip][] = [];
  const retimedPairs: [Trip, Trip][] = [];
  let oldLeft: Trip[] = [];
  let newLeft: Trip[] = [];
  const oldByEnds = groupBy(oldTrips, endsOf);
  const newByEnds = groupBy(newTrips, endsOf);
  for (const key of new Set([...oldByEnds.keys(), ...newByEnds.keys()])) {
    const same = takePairs(oldByEnds.get(key) ?? [], newByEnds.get(key) ?? [], (t) => `${t.departure}|${t.hash}|${t.stopsKey}`);
    const sameDeparture = takePairs(same.oldLeft, same.newLeft, (t) => String(t.departure));
    const nearby = takeNearby(sameDeparture.oldLeft, sameDeparture.newLeft, (t) => t.departure);
    adjustedPairs.push(...sameDeparture.pairs);
    retimedPairs.push(...nearby.pairs);
    oldLeft.push(...nearby.oldLeft);
    newLeft.push(...nearby.newLeft);
  }

  // 2. Sharing one end at about the same time: the trip now goes elsewhere.
  const reroutedPairs: [Trip, Trip][] = [];
  for (const [endOf, timeOf] of [
    [originOf, (t: Trip) => t.departure],
    [destinationOf, (t: Trip) => t.arrival],
  ] as const) {
    const newByEnd = groupBy(newLeft, endOf);
    const stillOld: Trip[] = [];
    const usedNew = new Set<Trip>();
    for (const [end, trips] of groupBy(oldLeft, endOf)) {
      const nearby = takeNearby(trips, newByEnd.get(end) ?? [], timeOf);
      reroutedPairs.push(...nearby.pairs);
      for (const [, b] of nearby.pairs) usedNew.add(b);
      stillOld.push(...nearby.oldLeft);
    }
    oldLeft = stillOld;
    newLeft = newLeft.filter((t) => !usedNew.has(t));
  }

  // 3. Whatever is left really was added or removed.
  const byDeparture = (a: Trip, b: Trip) => a.departure - b.departure;
  const departures = (trips: Trip[]) =>
    grouped([...trips].sort(byDeparture).map((trip) => ({ trip, item: trip.departure })));
  const added = departures(newLeft);
  const removed = departures(oldLeft);
  const retimed = grouped(retimedPairs.map(([a, b]) => ({ trip: b, item: { from: a.departure, to: b.departure } })));
  const adjusted = grouped(
    adjustedPairs.map(([a, b]) => ({
      trip: b,
      item: {
        departure: a.departure,
        oldArrival: a.arrival,
        newArrival: b.arrival,
        stopsAdded: namesOnlyIn(b.stops, a.stops),
        stopsRemoved: namesOnlyIn(a.stops, b.stops),
      } satisfies AdjustedTrip,
    }))
  );
  const rerouted = [...groupBy(reroutedPairs, ([a, b]) => `${endsOf(a)}\u0001${endsOf(b)}`).values()].map((pairs) => ({
    oldFrom: originOf(pairs[0][0]),
    oldTo: destinationOf(pairs[0][0]),
    from: originOf(pairs[0][1]),
    to: destinationOf(pairs[0][1]),
    items: pairs.map(([, b]) => b.departure).sort((a, b) => a - b),
  }));

  const oldStops = new Set(oldTrips.flatMap((t) => t.stops));
  const newStops = new Set(newTrips.flatMap((t) => t.stops));

  return {
    changed: [added, removed, retimed, rerouted, adjusted].some((groups) => groups.length > 0),
    oldTrips: oldTrips.length,
    newTrips: newTrips.length,
    oldFirst: oldTrips[0]?.departure ?? null,
    newFirst: newTrips[0]?.departure ?? null,
    oldLast: oldTrips.at(-1)?.departure ?? null,
    newLast: newTrips.at(-1)?.departure ?? null,
    stopsAdded: namesOnlyIn(newStops, oldStops),
    stopsRemoved: namesOnlyIn(oldStops, newStops),
    rerouted,
    added,
    removed,
    retimed,
    adjusted,
  };
}

// ── Main ────────────────────────────────────────────────────────────────────

export function routeName(route: { id: string; shortName: string; longName: string }): string {
  return route.longName || route.shortName || route.id;
}

export function diffFeeds(oldFeed: FeedSummary, newFeed: FeedSummary): FeedDiff {
  // ── Stops ─────────────────────────────────────────────────────────────────
  const stopMatches = matchStops(oldFeed.stops, newFeed.stops);
  const matchedNew = new Set(stopMatches.values());
  const byName = (a: SummaryStop, b: SummaryStop) => a.name.localeCompare(b.name);
  const stops: StopsDiff = {
    oldCount: oldFeed.stops.length,
    newCount: newFeed.stops.length,
    added: newFeed.stops.filter((_, j) => !matchedNew.has(j)).sort(byName),
    removed: oldFeed.stops.filter((_, i) => !stopMatches.has(i)).sort(byName),
    renamed: [],
    moved: [],
  };
  for (const [i, j] of stopMatches) {
    const before = oldFeed.stops[i];
    const stop = newFeed.stops[j];
    if (normalize(before.name) !== normalize(stop.name)) stops.renamed.push({ stop, oldName: before.name });
    const meters = metersBetween(before, stop);
    if (meters > MOVED_METERS) stops.moved.push({ stop, meters: Math.round(meters) });
  }
  stops.renamed.sort((a, b) => byName(a.stop, b.stop));
  stops.moved.sort((a, b) => b.meters - a.meters);

  // Shared numbering: the new feed's index, with removed stops placed after it.
  const offset = newFeed.stops.length;
  const sharedOld = (i: number) => stopMatches.get(i) ?? offset + i;
  const sharedNew = (j: number) => j;
  const nameOf = (s: number) => (s < offset ? newFeed.stops[s] : oldFeed.stops[s - offset]).name;

  // ── Routes ────────────────────────────────────────────────────────────────
  const routeMatches = matchRoutes(oldFeed.routes, newFeed.routes);
  const continued = new Set(routeMatches.values());
  const compare = (before: SummaryRoute | null, after: SummaryRoute | null): RouteDiff => {
    const route = (after ?? before)!;
    const days = {} as RouteDiff["days"];
    for (const day of DAY_TYPES) {
      days[day] = diffDay(tripsOf(before, day, sharedOld), tripsOf(after, day, sharedNew), nameOf);
    }
    const renamed = before && after && normalize(routeName(before)) !== normalize(routeName(after));
    return {
      id: route.id,
      shortName: route.shortName,
      longName: route.longName,
      oldName: renamed ? routeName(before) : null,
      type: route.type,
      color: route.color,
      status: !before ? "added" : !after ? "removed" : "kept",
      days,
    };
  };
  const routes = [
    ...oldFeed.routes.map((r) => compare(r, routeMatches.get(r) ?? null)),
    ...newFeed.routes.filter((r) => !continued.has(r)).map((r) => compare(null, r)),
  ];

  return {
    identical:
      routes.every((r) => r.status === "kept" && !r.oldName && DAY_TYPES.every((d) => !r.days[d].changed)) &&
      stops.added.length + stops.removed.length + stops.renamed.length + stops.moved.length === 0,
    routes,
    stops,
  };
}

// ── Reading a diff ──────────────────────────────────────────────────────────

export const countItems = (groups: DepartureGroup<unknown>[]) => groups.reduce((n, g) => n + g.items.length, 0);

export function isRouteChanged(route: RouteDiff, day: DayType): boolean {
  return route.status !== "kept" || route.oldName !== null || route.days[day].changed;
}

/** New and discontinued routes first, then by how many departures were touched. */
export function sortByImpact(routes: RouteDiff[], day: DayType): RouteDiff[] {
  const weight = (r: RouteDiff) => {
    const d = r.days[day];
    // Gained and lost trips matter more than ones that shifted a few minutes.
    return (countItems(d.added) + countItems(d.removed)) * 10 + countItems(d.rerouted) * 5 + countItems(d.retimed) * 2 + countItems(d.adjusted);
  };
  const isNewOrGone = (r: RouteDiff) => Number(r.status !== "kept");
  return [...routes].sort(
    (a, b) =>
      isNewOrGone(b) - isNewOrGone(a) ||
      weight(b) - weight(a) ||
      a.shortName.localeCompare(b.shortName, undefined, { numeric: true })
  );
}
