/**
 * Shapes shared by the feed comparison: a compact summary of one feed, and the
 * difference between two of them.
 *
 * A summary keeps three typical days instead of every date, because two
 * releases cover different date ranges and raw totals would mostly measure how
 * long each one is.
 */

export const DAY_TYPES = ["weekday", "saturday", "sunday"] as const;
export type DayType = (typeof DAY_TYPES)[number];

/** Numbers stored per trip in `SummaryRoute.trips`. */
export const TRIP_FIELDS = 4;

export interface SummaryStop {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

export interface SummaryRoute {
  id: string;
  agency: string;
  shortName: string;
  longName: string;
  type: number;
  color: string;
  /** Unique stop sequences, as indexes into `FeedSummary.stops`. */
  patterns: number[][];
  /**
   * Flat [pattern, departure, arrival, timesHash, …] per typical day, times in
   * seconds after midnight. Flat so a large feed is cheap to pass between threads.
   */
  trips: Record<DayType, number[]>;
}

export interface FeedSummary {
  version: 1;
  agencies: string[];
  /** First and last date with service, as YYYYMMDD. */
  start: string;
  end: string;
  /** The date standing in for each day type, or null if the feed never runs then. */
  dates: Record<DayType, string | null>;
  /** Stops at least one trip serves. Platforms are folded into their station. */
  stops: SummaryStop[];
  routes: SummaryRoute[];
}

/** Departures sharing the same first and last stop. */
export interface DepartureGroup<T> {
  from: string;
  to: string;
  items: T[];
}

/** Same departure time, but something after it changed. */
export interface AdjustedTrip {
  departure: number;
  oldArrival: number;
  newArrival: number;
  stopsAdded: string[];
  stopsRemoved: string[];
}

export interface RouteDayDiff {
  changed: boolean;
  oldTrips: number;
  newTrips: number;
  oldFirst: number | null;
  newFirst: number | null;
  oldLast: number | null;
  newLast: number | null;
  stopsAdded: string[];
  stopsRemoved: string[];
  /** Same trip as before, but starting or ending somewhere else. Items are departures. */
  rerouted: (DepartureGroup<number> & { oldFrom: string; oldTo: string })[];
  added: DepartureGroup<number>[];
  removed: DepartureGroup<number>[];
  retimed: DepartureGroup<{ from: number; to: number }>[];
  adjusted: DepartureGroup<AdjustedTrip>[];
}

export interface RouteDiff {
  id: string;
  shortName: string;
  longName: string;
  /** The previous name, when it changed. */
  oldName: string | null;
  type: number;
  color: string;
  status: "added" | "removed" | "kept";
  days: Record<DayType, RouteDayDiff>;
}

export interface StopsDiff {
  oldCount: number;
  newCount: number;
  added: SummaryStop[];
  removed: SummaryStop[];
  renamed: { stop: SummaryStop; oldName: string }[];
  moved: { stop: SummaryStop; meters: number }[];
}

export interface FeedDiff {
  /** Nothing differs on any day type, nor in routes or stops. */
  identical: boolean;
  routes: RouteDiff[];
  stops: StopsDiff;
}

export type CompareRequest =
  | { type: "summarize"; file: File }
  | { type: "diff"; oldFeed: FeedSummary; newFeed: FeedSummary };

export type CompareMessage =
  | { type: "progress"; pct: number }
  | { type: "summary"; summary: FeedSummary }
  | { type: "diff"; diff: FeedDiff }
  | { type: "error"; message: string };
