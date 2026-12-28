import { buildShapeCache, positionAtFrac } from "../simulation";

type Coord = [number, number];
type Visit = [arrival: number, departure: number, vertex: number];
export interface Weekday {
  date: string;
  lines: Record<string, { route: string; type: 2 | 3; path: Coord[] }>;
  trips: [string, Visit[]][];
}
/** The timetable without trips on the given paths. */
export function withoutLines(day: Weekday, paths: Set<string>): Weekday {
  if (!paths.size) return day;
  return {
    ...day,
    lines: Object.fromEntries(
      Object.entries(day.lines).filter(([id]) => !paths.has(id)),
    ),
    trips: day.trips.filter(([id]) => !paths.has(id)),
  };
}
export interface ScheduledVehicle {
  pos: Coord;
  bearing: number;
  routeType: 2 | 3;
}
export function scheduledFleet(day: Weekday) {
  const paths = new Map(
    Object.entries(day.lines).map(([id, line]) => [
      id,
      buildShapeCache(line.path),
    ]),
  );
  return function vehiclesAt(time: number) {
    const vehicles: ScheduledVehicle[] = [];
    for (const [id, stops] of day.trips) {
      if (time < stops[0][1] || time >= stops[stops.length - 1][0]) continue;
      const line = day.lines[id];
      const cache = paths.get(id)!;
      if (!cache.total) continue;
      for (let i = 1; i < stops.length; i++) {
        const [arrival, , end] = stops[i];
        if (time >= arrival) continue;
        const [, departure, start] = stops[i - 1];
        const progress =
          Math.max(0, time - departure) / Math.max(1, arrival - departure);
        const from = cache.cumDists[start],
          to = cache.cumDists[end];
        const fraction = (from + (to - from) * progress) / cache.total;
        const pos = positionAtFrac(line.path, cache, fraction);
        const ahead = positionAtFrac(
          line.path,
          cache,
          Math.min(1, fraction + 0.00015),
        );
        const bearing =
          (Math.atan2(
            (ahead[0] - pos[0]) * Math.cos((pos[1] * Math.PI) / 180),
            ahead[1] - pos[1],
          ) *
            180) /
          Math.PI;
        vehicles.push({ pos, bearing, routeType: line.type });
        break;
      }
    }
    return vehicles;
  };
}
