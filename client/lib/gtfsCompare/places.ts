/**
 * A route's changes arranged by where they happen. The diff lists them by kind
 * of change, which repeats the same two places under every kind; people read a
 * route as "what happened between here and there".
 */

import { describeAdjustment } from "./describe";
import type { RouteDayDiff } from "./types";

export const CHANGE_KINDS = ["added", "removed", "retimed", "rerouted", "adjusted"] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

export interface TripChange {
  kind: ChangeKind;
  /** Departure, in seconds after midnight; the new one if it moved. */
  time: number;
  /** Previous departure, for retimed trips. */
  oldTime?: number;
  /** What else is different, for rerouted and adjusted trips. */
  note?: string;
}

export interface DirectionChanges {
  from: string;
  to: string;
  /** In departure order. */
  changes: TripChange[];
}

export interface PlaceChanges {
  /** The two ends; equal for a loop. */
  ends: [string, string];
  /** One or two, the most changed first. */
  directions: DirectionChanges[];
}

const size = (place: PlaceChanges) => place.directions.reduce((n, d) => n + d.changes.length, 0);

export function groupByPlace(d: RouteDayDiff): PlaceChanges[] {
  const places = new Map<string, PlaceChanges>();
  const add = (from: string, to: string, change: TripChange) => {
    const key = [from, to].sort().join("\u0001");
    let place = places.get(key);
    if (!place) places.set(key, (place = { ends: [from, to], directions: [] }));
    let direction = place.directions.find((x) => x.from === from && x.to === to);
    if (!direction) place.directions.push((direction = { from, to, changes: [] }));
    direction.changes.push(change);
  };

  for (const g of d.added) for (const time of g.items) add(g.from, g.to, { kind: "added", time });
  for (const g of d.removed) for (const time of g.items) add(g.from, g.to, { kind: "removed", time });
  for (const g of d.retimed) {
    for (const t of g.items) add(g.from, g.to, { kind: "retimed", time: t.to, oldTime: t.from });
  }
  for (const g of d.rerouted) {
    const was = [
      g.oldFrom !== g.from && `started at ${g.oldFrom}`,
      g.oldTo !== g.to && `ended at ${g.oldTo}`,
    ].filter(Boolean);
    for (const time of g.items) add(g.from, g.to, { kind: "rerouted", time, note: `Previously ${was.join(" and ")}` });
  }
  for (const g of d.adjusted) {
    for (const t of g.items) {
      add(g.from, g.to, { kind: "adjusted", time: t.departure, note: describeAdjustment(t) });
    }
  }

  const sorted = [...places.values()].sort((a, b) => size(b) - size(a));
  for (const place of sorted) {
    place.directions.sort((a, b) => b.changes.length - a.changes.length);
    place.ends = [place.directions[0].from, place.directions[0].to];
    for (const direction of place.directions) direction.changes.sort((a, b) => a.time - b.time);
  }
  return sorted;
}

/** Consecutive changes departing in the same hour, so long lists can be scanned. */
export function groupByHour(changes: TripChange[]): TripChange[][] {
  const hours = new Map<number, TripChange[]>();
  for (const change of changes) {
    const hour = Math.floor(change.time / 3600);
    const group = hours.get(hour);
    if (group) group.push(change);
    else hours.set(hour, [change]);
  }
  return [...hours.values()];
}
