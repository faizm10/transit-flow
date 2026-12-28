import {
  buildShapeCache,
  getActiveVehicles,
  type ActiveVehicle,
  type SimStop,
  type SimTrip,
} from "./simulation";

// Metrolinx fleet specs and modelling choices in docs/research/simulation.md.
export const fleet = {
  coach: { seats: 55, standing: 0 },
  double: { seats: 81, standing: 0 },
  rail: { seats: 1944, standing: 456 },
};
export type VehicleType = keyof typeof fleet;

export function randomStream(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export interface Incident {
  cause:
    | "Snow"
    | "Highway traffic"
    | "Breakdown"
    | "Signal fault"
    | "Event crowd"
    | "Rain";
  route: string;
  stop: SimStop;
  start: number;
  duration: number;
  delay: number;
  surge: number;
}

export function incidentsFor(trips: SimTrip[], seed: number): Incident[] {
  const draw = randomStream(seed);
  const events: Incident[] = [];
  function add(
    cause: Incident["cause"],
    delay: number,
    type?: number,
    evening = false,
  ) {
    const choices = trips.filter(
      (t) =>
        (!type || t.route_type === type) &&
        (!evening || t.departSec % 86400 >= 17 * 3600),
    );
    if (!choices.length) return;
    const trip = choices[Math.floor(draw() * choices.length)];
    const stop = trip.stops[Math.floor(draw() * (trip.stops.length - 1))];
    events.push({
      cause,
      route: trip.route_short_name,
      stop,
      start: stop.t - 180,
      duration: 1800 + Math.floor(draw() * 1800),
      delay: delay * 60,
      surge: evening ? 3 : 1,
    });
  }
  add(draw() < 0.5 ? "Snow" : "Rain", 4);
  add("Highway traffic", 8, 3);
  add("Signal fault", 6, 2);
  add("Breakdown", 12);
  add("Event crowd", 0, undefined, true);
  return events.sort((a, b) => a.start - b.start);
}

interface Group {
  at: number;
  dest: number;
  count: number;
  missed: boolean;
}
// Per origin, the AM, off-peak and PM share of arrivals and cumulative
// weights for the downstream stops in travel order.
export type StopDemand = { share: number; cumulative: number[] }[][];
interface Platform {
  demand?: StopDemand[number];
  stop: SimStop;
  route: string;
  groups: Group[];
  waiting: number;
  lastBoard: number;
  first: number;
  last: number;
  index: number;
  destinations: number;
  hourly: number;
}
export interface LiveVehicle extends ActiveVehicle {
  delay: number;
  load: number;
  seats: number;
  capacity: number;
  bearing: number;
}
export interface OperationsOptions {
  live: boolean;
  seed: number;
  incidents?: Incident[];
  demandByTerminus?: Record<string, StopDemand>;
  peakSlowdown?: number;
  weekend?: boolean;
  // Modelled arrivals per hour per direction, distributed across origin stops.
  hourly?: Record<string, number>;
  vehicles?: Record<string, VehicleType>;
}
export function createOperations(input: SimTrip[], options: OperationsOptions) {
  const trips = input
    .filter((t) => t.stops.length >= 2)
    .sort((a, b) => a.departSec - b.departSec);
  // Fast-forward never draws vehicles. Build geometry only when rendered.
  const caches = new Map<string, ReturnType<typeof buildShapeCache>>();
  const random = randomStream(options.seed);
  const incidents = options.live
    ? (options.incidents ?? incidentsFor(trips, options.seed))
    : [];
  const platforms = new Map<string, Platform>();
  const totals = {
    arrived: 0,
    waiting: 0,
    riding: 0,
    completed: 0,
    gaveUp: 0,
    carried: 0,
    waitSeconds: 0,
    leftBehind: 0,
    peak: 0,
    onTime: 0,
    finished: 0,
    boardings: 0,
  };
  let time = Math.min(0, (trips[0]?.departSec ?? 0) - 1800);
  function plan(trip: SimTrip) {
    const route = trip.route_short_name;
    const spec =
      fleet[
        options.vehicles?.[route] ?? (trip.route_type === 2 ? "rail" : "coach")
      ];
    const pattern = JSON.stringify([
      route,
      ...trip.stops.map((s) => s.stop_id ?? s.stop_name),
    ]);
    const queues = trip.stops.slice(0, -1).map((stop, i) => {
      const key = pattern + i;
      let q = platforms.get(key);
      if (!q) {
        const hourly =
          options.hourly?.[route] ?? (trip.route_type === 2 ? 650 : 72);
        const demand =
          options.demandByTerminus?.[trip.stops[0].stop_id ?? ""]?.[i];
        q = {
          stop,
          demand,
          route,
          groups: [],
          waiting: 0,
          lastBoard: -Infinity,
          first: stop.t - 1800,
          last: stop.t,
          index: i,
          destinations: trip.stops.length - i - 1,
          hourly: demand ? hourly : hourly / (trip.stops.length - 1),
        };
        platforms.set(key, q);
      }
      q.last = Math.max(q.last, stop.t);
      return q;
    });
    return {
      trip,
      route,
      queues,
      load: 0,
      seats: spec.seats,
      capacity: spec.seats + spec.standing,
      aboard: trip.stops.map(() => 0),
      delay: 0,
      traffic: 0,
      index: 0,
      applied: new Set<Incident>(),
    };
  }
  type Run = ReturnType<typeof plan>;
  const active = new Set<Run>();
  const next = new Map<Run, Run>();
  const calls = new Map<number, Run[]>();
  let nextCall = Infinity;
  function schedule(run: Run) {
    const due = run.trip.stops[run.index].t + run.delay;
    if (due > time && Number.isInteger(due)) nextCall = Math.min(nextCall, due);
    if (!calls.has(due)) calls.set(due, []);
    calls.get(due)!.push(run);
  }
  // Infer blocks where the derived feed has no vehicle IDs. Reuse only at
  // matching terminals, respecting scheduled turnaround and any recovery.
  const terminals = new Map<string, Run[]>();
  for (const trip of trips) {
    const run = plan(trip);
    const line = run.route + ":" + trip.route_type + ":";
    const available = terminals.get(line + trip.start_stop_name) ?? [];
    const i = available.findIndex(
      (prev) => prev.trip.arriveSec + 300 <= trip.departSec,
    );
    if (i < 0) schedule(run);
    else next.set(available.splice(i, 1)[0], run);
    const end = line + trip.end_stop_name;
    if (!terminals.has(end)) terminals.set(end, []);
    terminals.get(end)!.push(run);
  }
  function happening(event: Incident, route: string, stop: SimStop) {
    return (
      event.route === route &&
      event.stop.stop_name === stop.stop_name &&
      time >= event.start &&
      time < event.start + event.duration
    );
  }
  function arrivals(q: Platform) {
    if (time < q.first || (time > q.last && !q.waiting)) return;
    while (q.groups.length && time - q.groups[0].at >= 5400) {
      const g = q.groups.shift()!;
      q.waiting -= g.count;
      totals.waiting -= g.count;
      totals.gaveUp += g.count;
    }
    if (time > q.last) return;
    const hour = Math.floor(time / 3600) % 24;
    let factor =
      (hour >= 7 && hour < 10) || (hour >= 16 && hour < 19)
        ? 1.75
        : hour < 6 || hour >= 21
          ? 0.35
          : 0.65;
    if (options.weekend) factor = hour >= 10 && hour < 18 ? 1.3 : 0.7;
    for (const e of incidents)
      if (e.surge > 1 && happening(e, q.route, q.stop)) factor *= e.surge;
    const pattern =
      q.demand?.[
        options.weekend
          ? 1
          : hour >= 7 && hour < 10
            ? 0
            : hour >= 16 && hour < 19
              ? 2
              : 1
      ];
    const count = Math.floor(
      (q.hourly * factor * (pattern?.share ?? 1)) / 60 + random(),
    );
    if (!count) return;
    const draw = random();
    let offset = Math.floor(draw * q.destinations);
    if (pattern) {
      const cut = draw * pattern.cumulative.at(-1)!;
      offset = pattern.cumulative.findIndex((weight) => weight > cut);
    }
    q.groups.push({
      at: time,
      dest: q.index + 1 + offset,
      count,
      missed: false,
    });
    q.waiting += count;
    totals.waiting += count;
    totals.arrived += count;
  }
  function visit(run: Run) {
    const { trip, index, aboard } = run;
    const stop = trip.stops[index];
    const off = aboard[index];
    run.load -= off;
    totals.completed += off;
    totals.riding -= off;
    if (index === trip.stops.length - 1) {
      active.delete(run);
      totals.finished++;
      if (run.delay <= 300) totals.onTime++;
      const after = next.get(run);
      if (after) {
        after.delay = Math.max(0, time + 300 - after.trip.departSec);
        schedule(after);
      }
      return;
    }
    active.add(run);
    if (options.live) {
      const q = run.queues[index];
      let board = 0;
      for (const g of q.groups) {
        const n = Math.min(g.count, run.capacity - run.load);
        g.count -= n;
        run.load += n;
        board += n;
        aboard[g.dest] += n;
        totals.waitSeconds += (time - g.at) * n;
        if (g.count && !g.missed) {
          totals.leftBehind += g.count;
          g.missed = true;
        }
      }
      if (board) {
        q.groups = q.groups.filter((g) => g.count);
        q.waiting -= board;
        totals.waiting -= board;
        totals.carried += board;
        totals.riding += board;
        totals.boardings++;
        q.lastBoard = time;
      }
      totals.peak = Math.max(totals.peak, run.load / run.capacity);
      run.delay += Math.max(
        0,
        Math.ceil((board + off) / (trip.route_type === 2 ? 20 : 1)) - 20,
      );
      for (const e of incidents) {
        if (!run.applied.has(e) && happening(e, run.route, stop)) {
          run.applied.add(e);
          run.delay += e.delay;
        }
      }
    }
    const hour = (time / 3600) % 24;
    const peak = (hour >= 7 && hour < 10) || (hour >= 16 && hour < 19);
    const seconds = trip.stops[index + 1].t - stop.t;
    run.traffic =
      options.live && peak && trip.route_type === 3
        ? Math.round(seconds * (options.peakSlowdown ?? 0))
        : 0;
    run.delay += run.traffic;
    run.index++;
    schedule(run);
  }
  function advance(target: number) {
    // Fixed one-second grid. Empty ticks have no side effects.
    const end = Math.floor(target);
    while (time < end) {
      // No passenger draws or vehicle calls occur between these boundaries.
      const nextMinute = options.live
        ? (Math.floor(time / 60) + 1) * 60
        : Infinity;
      time = Math.min(end, nextMinute, nextCall);
      if (options.live && time % 60 === 0)
        for (const q of platforms.values()) arrivals(q);
      const due = calls.get(time);
      if (due) {
        for (const run of due) visit(run);
        calls.delete(time);
      }
      if (time >= nextCall) {
        // Small fleets have relatively sparse calls. Step through dense
        // timetables on the original one-second grid.
        nextCall = calls.size > 48 ? time + 1 : Infinity;
        if (calls.size <= 48)
          for (const t of calls.keys())
            if (t > time && Number.isInteger(t))
              nextCall = Math.min(nextCall, t);
      }
    }
  }
  function vehicles(at = time): LiveVehicle[] {
    const result: LiveVehicle[] = [];
    for (const r of active) {
      const a = r.trip.stops[r.index - 1],
        b = r.trip.stops[r.index];
      // A breakdown holds the bus at its stop. Traffic stretches motion
      // over the next segment, rather than parking the bus for the delay.
      const elapsed = Math.max(0, at - a.t - r.delay + r.traffic);
      const duration = b.t - a.t;
      const t = r.traffic
        ? a.t + (elapsed * duration) / (duration + r.traffic)
        : Math.max(a.t, at - r.delay);
      if (!caches.has(r.trip.trip_id))
        caches.set(r.trip.trip_id, buildShapeCache(r.trip.shape));
      const v = getActiveVehicles([r.trip], caches, t)[0];
      if (!v) continue;
      const ahead =
        getActiveVehicles([r.trip], caches, Math.min(b.t, t + 3))[0]?.pos ??
        v.pos;
      const parked = ahead[0] === v.pos[0] && ahead[1] === v.pos[1];
      const dx = parked ? b.lon - a.lon : ahead[0] - v.pos[0];
      const dy = parked ? b.lat - a.lat : ahead[1] - v.pos[1];
      result.push({
        ...v,
        nextStopName: b.stop_name,
        secsToNextStop: Math.max(0, b.t + r.delay - at),
        bearing:
          (Math.atan2(dx * Math.cos((a.lat * Math.PI) / 180), dy) * 180) /
          Math.PI,
        delay: r.delay,
        load: r.load,
        seats: r.seats,
        capacity: r.capacity,
      });
    }
    return result;
  }
  function results() {
    return {
      ...totals,
      averageWait: totals.carried
        ? totals.waitSeconds / totals.carried / 60
        : 0,
      onTimePct: totals.finished
        ? (100 * totals.onTime) / totals.finished
        : 100,
    };
  }
  return { advance, vehicles, results, incidents, platforms };
}
export type Operations = ReturnType<typeof createOperations>;
