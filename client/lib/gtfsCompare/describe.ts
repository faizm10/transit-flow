/** Plain-language wording for a diff. Kept apart from the components so it can be tested. */

import { countItems, isRouteChanged } from "./diff";
import type { AdjustedTrip, DayType, FeedSummary, RouteDayDiff, RouteDiff } from "./types";

export const DAY_LABELS: Record<DayType, string> = { weekday: "Weekday", saturday: "Saturday", sunday: "Sunday" };

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-CA")} ${n === 1 ? one : many}`;

/** "+4", "−4" with a true minus sign, or "0". */
export const signed = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toLocaleString("en-CA");

export function formatDate(date: string, options: Intl.DateTimeFormatOptions = {}): string {
  const utc = Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8));
  return new Intl.DateTimeFormat("en-CA", {
    month: "short", day: "numeric", year: "numeric", timeZone: "UTC", ...options,
  }).format(new Date(utc));
}

export function agencyLabel(feed: FeedSummary): string {
  if (feed.agencies.length === 0) return "This feed";
  if (feed.agencies.length === 1) return feed.agencies[0];
  return `${feed.agencies[0]} and ${plural(feed.agencies.length - 1, "other agency", "other agencies")}`;
}

export const sharesAgency = (a: FeedSummary, b: FeedSummary) => {
  const names = new Set(a.agencies.map((n) => n.toLowerCase()));
  return b.agencies.some((n) => names.has(n.toLowerCase()));
};

export function totals(routes: RouteDiff[], day: DayType) {
  let oldTrips = 0;
  let newTrips = 0;
  let changed = 0;
  for (const route of routes) {
    oldTrips += route.days[day].oldTrips;
    newTrips += route.days[day].newTrips;
    if (isRouteChanged(route, day)) changed++;
  }
  return { oldTrips, newTrips, changed };
}

function nameList(routes: RouteDiff[], singular: string, many: string): string | null {
  if (routes.length === 0) return null;
  const labels = routes.map((r) => r.shortName || r.longName || r.id);
  if (labels.length === 1) return `route ${labels[0]} ${singular}`;
  if (labels.length === 2) return `routes ${labels[0]} and ${labels[1]} ${many}`;
  return `${labels.length} routes ${many}`;
}

/** The one sentence someone should leave with. */
export function headline(routes: RouteDiff[], day: DayType): string {
  const { oldTrips, newTrips, changed } = totals(routes, day);
  const delta = newTrips - oldTrips;
  const service = `${DAY_LABELS[day]} service`;
  const main =
    oldTrips === 0 && newTrips === 0 ? `Neither feed has ${service}`
    : oldTrips === 0 ? `${service} is new, with ${plural(newTrips, "trip")}`
    : newTrips === 0 ? `${service} is gone`
    : delta > 0 ? `${service} grows by ${plural(delta, "trip")}`
    : delta < 0 ? `${service} shrinks by ${plural(-delta, "trip")}`
    : changed === 0 ? `${service} is the same`
    : `${service} keeps the same number of trips, with changes on ${plural(changed, "route")}`;
  // Only routes that run on this day: a weekday-only route is not Saturday news.
  const extras = [
    nameList(routes.filter((r) => r.status === "added" && r.days[day].newTrips > 0), "is new", "are new"),
    nameList(routes.filter((r) => r.status === "removed" && r.days[day].oldTrips > 0), "is gone", "are gone"),
  ].filter((s) => s !== null);
  if (extras.length === 0) return `${main}.`;
  return extras.length === 1 ? `${main}, and ${extras[0]}.` : `${main}, ${extras[0]}, and ${extras[1]}.`;
}

/** One line under a route's name. */
export function describeRoute(route: RouteDiff, day: DayType): string {
  const d = route.days[day];
  const onDay = day === "weekday" ? "weekdays" : `${DAY_LABELS[day]}s`;
  const notToday = `not on ${onDay}`;
  if (route.status === "added") return d.newTrips === 0 ? `New route, ${notToday}` : "New route";
  if (route.status === "removed") return d.oldTrips === 0 ? `No longer runs (previously ${notToday})` : "No longer runs";
  const parts: string[] = [];
  if (route.oldName) parts.push(`renamed from ${route.oldName}`);
  if (d.oldTrips === 0 && d.newTrips > 0) parts.push(`now runs on ${onDay}`);
  else if (d.newTrips === 0 && d.oldTrips > 0) parts.push(`no longer runs on ${onDay}`);
  else {
    const counts: [number, string][] = [
      [countItems(d.added), "added"],
      [countItems(d.removed), "removed"],
      [countItems(d.rerouted), "rerouted"],
      [countItems(d.retimed), "retimed"],
      [countItems(d.adjusted), "adjusted along the way"],
    ];
    const [first, ...rest] = counts.filter(([n]) => n > 0);
    if (first) parts.push([`${plural(first[0], "trip")} ${first[1]}`, ...rest.map(([n, what]) => `${n} ${what}`)].join(", "));
  }
  const text = parts.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** What changed after departure; trips with the same wording are listed together. */
export function describeAdjustment(trip: AdjustedTrip): string {
  const minutes = Math.round((trip.newArrival - trip.oldArrival) / 60);
  const parts: string[] = [];
  if (minutes !== 0) parts.push(`arrives ${Math.abs(minutes)} min ${minutes > 0 ? "later" : "earlier"}`);
  if (trip.stopsAdded.length > 0) parts.push(`now stops at ${trip.stopsAdded.join(", ")}`);
  if (trip.stopsRemoved.length > 0) parts.push(`skips ${trip.stopsRemoved.join(", ")}`);
  const text = parts.join("; ") || "different times or stops along the way";
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function describeReroute(group: RouteDayDiff["rerouted"][number]): string {
  if (group.oldFrom === group.from) return `From ${group.from}, now ends at ${group.to} instead of ${group.oldTo}`;
  if (group.oldTo === group.to) return `To ${group.to}, now starts at ${group.from} instead of ${group.oldFrom}`;
  return `${group.from} to ${group.to}, was ${group.oldFrom} to ${group.oldTo}`;
}
