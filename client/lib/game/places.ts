import type { GapEndpoint } from "../networkGaps";
import grid from "./residents.json";
import stations from "./stations.json";

export const trainStations: GapEndpoint[] = stations;
export const placed = (stop: GapEndpoint) => stop.code.startsWith("p_");

export function place(lat: number, lon: number, name: string): GapEndpoint {
  const y = Math.round(lat * 100000),
    x = Math.round(lon * 100000);
  return { code: "p_" + y + "_" + x, lat: y / 100000, lon: x / 100000, name };
}

const counts = new Map(grid.map(([x, y, n]) => [x * 10000 + y, n]));
// Use the same Census source as Need, including neighbourhoods with no GO
// service. Each populated cell can contribute only once to the same line.
export function catchment(stops: GapEndpoint[], radius: number) {
  const cells = new Set<number>();
  let people = 0;
  for (const stop of stops) {
    const x = stop.lon * 80,
      y = stop.lat * 111;
    for (let i = Math.ceil(x - radius); i <= x + radius; i++) {
      for (let j = Math.ceil(y - radius); j <= y + radius; j++) {
        if ((x - i) ** 2 + (y - j) ** 2 > radius ** 2) continue;
        const key = i * 10000 + j;
        if (cells.has(key)) continue;
        cells.add(key);
        people += counts.get(key) ?? 0;
      }
    }
  }
  return people;
}
