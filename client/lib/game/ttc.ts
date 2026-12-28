import type { GapEndpoint } from "../networkGaps";
import { haversineM } from "../journey/network";
import { dayType } from "./calendar";
import type { Service } from "./economy";
import { reach } from "./sharing";
import data from "./ttc.json";

interface Pattern {
  route: string;
  name: string;
  rapid: boolean;
  trips: number[];
  stops: number[];
  minutes: number[];
}
const patterns: Pattern[] = data.patterns;
const points = data.points.map(([x, y]) => ({ lon: x / 800, lat: y / 1110 }));
const visits: Record<string, number> = data.calls;
export const ttcCalls = (code: string) => visits[code] ?? 0;

const days = ["weekday", "saturday", "sunday"] as const;
const serviceMinutes = 16 * 60;

interface Competition {
  // For each day type and pair of stops, departures a minute divided by
  // 60 + TTC minutes. That is the same travel utility as the forecast.
  rates: number[][];
  routes: { label: string; weight: number }[];
}
// A TTC route near one of the line's stops, and where to board it.
interface Access {
  pattern: Pattern;
  at: number;
  closeness: number;
}
// The best way to reach a transfer point from one of the line's stops.
interface Leg {
  pattern: Pattern;
  minutes: number;
  closeness: number;
  appeal: number;
}

const oneWay = (p: Pattern, day: number) => p.trips[day] / serviceMinutes;
const name = (p: Pattern) =>
  p.rapid ? "Line " + p.route : p.route + " " + p.name;

// Stops within about 200 m, so riders can change at a corner or a station.
let transfers: number[][] | undefined;
function transferPoints() {
  if (transfers) return transfers;
  const cells = new Map(data.points.map(([x, y], i) => [x + ":" + y, i]));
  transfers = data.points.map(([x, y]) => {
    const near: number[] = [];
    for (let dx = -2; dx <= 2; dx++)
      for (let dy = -2; dy <= 2; dy++) {
        const i = cells.get(x + dx + ":" + (y + dy));
        if (i !== undefined && dx * dx + dy * dy <= 5) near.push(i);
      }
    return near;
  });
  return transfers;
}

function accessFrom(stop: GapEndpoint, radius: number) {
  const access: Access[] = [];
  for (const pattern of patterns) {
    // Riders walk further to rapid transit, as they do to a player's train.
    const limit = radius + (pattern.rapid ? 2 : 1);
    let at = -1,
      km = limit;
    pattern.stops.forEach((id, i) => {
      const point = points[id];
      const d = Math.hypot(
        (point.lon - stop.lon) * 80,
        (point.lat - stop.lat) * 111,
      );
      if (d < km) {
        km = d;
        at = i;
      }
    });
    if (at >= 0) access.push({ pattern, at, closeness: 1 - km / limit });
  }
  return access;
}

function firstLegs(access: Access[]) {
  const best = new Map<number, Leg>();
  for (const { pattern, at, closeness } of access) {
    pattern.stops.forEach((id, i) => {
      if (i === at) return;
      const minutes = Math.abs(pattern.minutes[i] - pattern.minutes[at]);
      const appeal = (closeness * oneWay(pattern, 0)) / (60 + minutes);
      for (const point of transferPoints()[id]) {
        if (appeal > (best.get(point)?.appeal ?? 0))
          best.set(point, { pattern, minutes, closeness, appeal });
      }
    });
  }
  return best;
}

// Changing takes five minutes and 10% of the appeal, matching the credit the
// forecast gives a player for removing a transfer.
function bestTransfer(legs: Map<number, Leg>, access: Access[]) {
  let best: { rates: number[]; labels: string[] } | null = null;
  for (const { pattern, at, closeness } of access) {
    pattern.stops.forEach((id, i) => {
      const first = legs.get(id);
      if (!first || i === at || first.pattern.route === pattern.route) return;
      const minutes =
        first.minutes + 5 + Math.abs(pattern.minutes[i] - pattern.minutes[at]);
      const scale = (first.closeness * closeness) / (60 + minutes) / 1.1;
      const rate = Math.min(oneWay(first.pattern, 0), oneWay(pattern, 0));
      if (best && scale * rate <= best.rates[0]) return;
      best = {
        rates: days.map(
          (_, day) =>
            scale * Math.min(oneWay(first.pattern, day), oneWay(pattern, day)),
        ),
        labels: [name(first.pattern), name(pattern)],
      };
    });
  }
  return best as { rates: number[]; labels: string[] } | null;
}

// Distances never change for the same stops, including on simulated days.
const cache = new WeakMap<GapEndpoint[], Map<number, Competition>>();
function competition(line: Service): Competition {
  const radius = reach(line);
  let known = cache.get(line.stops);
  if (!known) cache.set(line.stops, (known = new Map()));
  const found = known.get(radius);
  if (found) return found;

  const access = line.stops.map((stop) => accessFrom(stop, radius));
  const rates: number[][] = days.map(() => []);
  const weights = new Map<string, number>();
  const credit = (label: string, weight: number) =>
    weights.set(label, (weights.get(label) ?? 0) + weight);
  for (let i = 0; i < access.length; i++) {
    const legs = i + 1 < access.length ? firstLegs(access[i]) : new Map();
    const boarding = new Map(access[i].map((a) => [a.pattern, a]));
    for (let j = i + 1; j < access.length; j++) {
      const direct = days.map(() => 0);
      const labels = new Map<string, number>();
      for (const b of access[j]) {
        const a = boarding.get(b.pattern);
        if (!a || a.at === b.at) continue;
        const minutes = Math.abs(
          b.pattern.minutes[a.at] - b.pattern.minutes[b.at],
        );
        const appeal = (a.closeness * b.closeness) / (60 + minutes);
        // Patterns run one way. A headway covers each direction equally.
        days.forEach(
          (_, day) => (direct[day] += (appeal * oneWay(b.pattern, day)) / 2),
        );
        const label = name(b.pattern);
        labels.set(
          label,
          (labels.get(label) ?? 0) + (appeal * oneWay(b.pattern, 0)) / 2,
        );
      }
      const change = bestTransfer(legs, access[j]);
      const useChange = !!change && change.rates[0] > direct[0];
      days.forEach((_, day) =>
        rates[day].push(useChange ? change.rates[day] : direct[day]),
      );
      if (useChange)
        for (const label of change.labels) credit(label, change.rates[0]);
      else for (const [label, weight] of labels) credit(label, weight);
    }
  }
  const routes = [...weights]
    .map(([label, weight]) => ({ label, weight }))
    .sort((a, b) => b.weight - a.weight);
  const result = { rates, routes };
  known.set(radius, result);
  return result;
}

// Extra departures a minute that TTC riders could take instead of this line,
// for every pair of stops. A slower TTC trip counts for less.
export function ttcDepartures(line: Service, day: number) {
  const { rates } = competition(line);
  const today = rates[days.indexOf(dayType(day))];
  const { stops } = line;
  const legs =
    line.legSeconds ??
    stops.slice(1).map((stop, i) => haversineM(stops[i], stop));
  const total = legs.reduce((a, b) => a + b, 0) || 1;
  const result: number[] = [];
  for (let i = 0; i < stops.length; i++) {
    let covered = 0;
    for (let j = i + 1; j < stops.length; j++) {
      covered += legs[j - 1];
      const minutes = (line.minutes * covered) / total;
      result.push(today[result.length] * (60 + minutes));
    }
  }
  return result;
}

// The TTC routes that matter most to this line, busiest first.
export function ttcRivals(line: Service) {
  const { routes } = competition(line);
  const total = routes.reduce((sum, r) => sum + r.weight, 0);
  return routes
    .filter((r) => r.weight >= total * 0.1)
    .slice(0, 3)
    .map((r) => r.label);
}
