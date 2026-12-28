import { haversineM } from "../journey/network";
import type { GapEndpoint } from "../networkGaps";
import type { Service } from "./economy";
import { goLines, goService } from "./goLines";

// Match the residential catchments used by customLine, in kilometres.
export const reach = (s: Service) => (s.vehicle === "rail" ? 2 : 1);

// Stop objects are replaced on edits and reused across simulated days.
const cache = new WeakMap<
  GapEndpoint[],
  WeakMap<GapEndpoint[], Map<number, number[]>>
>();

// How closely another line serves each pair of stops on this one. It is 1 for
// the same two places and falls to 0 once the catchments no longer touch.
function pairOverlap(line: Service, other: Service) {
  const radius = reach(line) + reach(other);
  let others = cache.get(line.stops);
  if (!others) cache.set(line.stops, (others = new WeakMap()));
  let radii = others.get(other.stops);
  if (!radii) others.set(other.stops, (radii = new Map()));
  const known = radii.get(radius);
  if (known) return known;

  const nearest = line.stops.map((stop) => {
    let index = -1,
      closeness = 0;
    other.stops.forEach((candidate, i) => {
      const near = 1 - haversineM(stop, candidate) / 1000 / radius;
      if (near > closeness) {
        closeness = near;
        index = i;
      }
    });
    return { index, closeness };
  });
  const pairs: number[] = [];
  for (let i = 0; i < nearest.length; i++) {
    for (let j = i + 1; j < nearest.length; j++) {
      const a = nearest[i],
        b = nearest[j];
      // One shared interchange can't replace a trip between two places.
      pairs.push(a.index === b.index ? 0 : a.closeness * b.closeness);
    }
  }
  radii.set(radius, pairs);
  return pairs;
}

// Riders choose between every departure on their corridor. Two hourly copies
// attract what one half-hourly line would, and split it between them.
// `outside` adds departures by other operators for each pair of stops.
export function sharedFrequency(
  line: Service,
  lines: Service[],
  outside?: number[],
) {
  const rivals: string[] = [];
  const pairs = (line.stops.length * (line.stops.length - 1)) / 2;
  const departures = new Array<number>(pairs).fill(1 / line.headway);
  // A GO line already splits its riders with the rest of GO's network.
  const others = line.go
    ? [
        ...lines,
        ...goLines
          .filter(({ route }) => !lines.some((s) => s.go === route))
          .map(({ route }) => goService(route)),
      ]
    : lines;
  for (const other of others) {
    if (other.id === line.id) continue;
    const overlap = pairOverlap(line, other);
    // To a new line, count only what the player added to GO's service.
    const base = other.go && !line.go ? goService(other.go) : null;
    const before = base && pairOverlap(line, base);
    let total = 0;
    for (let i = 0; i < pairs; i++) {
      const rate = overlap[i] / other.headway;
      const added =
        base && before ? Math.max(0, rate - before[i] / base.headway) : rate;
      departures[i] += added;
      if (added > 0) total += overlap[i];
    }
    if (total / pairs >= 0.1) rivals.push(other.name);
  }
  outside?.forEach((rate, i) => (departures[i] += rate));
  let frequency = 0;
  for (const rate of departures)
    frequency += (1 - Math.exp(-45 * rate)) / (rate * line.headway);
  return { frequency: frequency / pairs, rivals };
}
