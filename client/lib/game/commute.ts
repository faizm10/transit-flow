import type { GapEndpoint } from "../networkGaps";
import type { StopDemand } from "../operations";
import { catchment } from "./places";
import { residents, weekdayCalls } from "./need";

// A residential stop attracts outbound morning trips. A busy interchange
// attracts arrivals. Reverse those flows after work and mix them off-peak.
export function commute(stops: GapEndpoint[]): Record<string, StopDemand> {
  const weights = stops.map((stop) => ({
    homes:
      0.5 + Math.sqrt((residents(stop.code) || catchment([stop], 1)) / 10000),
    hub: 0.5 + Math.sqrt(weekdayCalls(stop.code) / 75),
  }));
  let total = 0;
  for (const from of weights)
    for (const to of weights) {
      if (from !== to) total += from.homes * to.hub;
    }
  const result: Record<string, StopDemand> = {};
  for (const reverse of [false, true]) {
    const order = reverse ? weights.slice().reverse() : weights;
    const key = reverse ? stops.at(-1)!.code : stops[0].code;
    result[key] = order.slice(0, -1).map((origin, i) => {
      let morning = 0,
        evening = 0;
      const am: number[] = [],
        pm: number[] = [],
        mid: number[] = [];
      for (const dest of order.slice(i + 1)) {
        morning += origin.homes * dest.hub;
        evening += dest.homes * origin.hub;
        am.push(morning);
        pm.push(evening);
        mid.push((morning + evening) / 2);
      }
      // Hourly demand is specified per direction. Together both directions
      // must sum to two, regardless of the number of stops in this line.
      return [am, mid, pm].map((cumulative) => ({
        cumulative,
        share: (2 * cumulative.at(-1)!) / total,
      }));
    });
  }
  return result;
}
