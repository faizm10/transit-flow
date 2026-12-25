"use client";

import { useId, useMemo, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { routeName } from "@/lib/gtfsCompare/diff";
import { describeRoute, signed } from "@/lib/gtfsCompare/describe";
import {
  CHANGE_KINDS, groupByHour, groupByPlace,
  type ChangeKind, type DirectionChanges, type PlaceChanges, type TripChange,
} from "@/lib/gtfsCompare/places";
import type { DayType, RouteDayDiff, RouteDiff } from "@/lib/gtfsCompare/types";
import { displayGtfsTime } from "@/lib/gtfs/spec";

/** Black or white, whichever reads better on the route's own colour. */
function textOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? "#000" : "#fff";
}

const deltaColor = (n: number) =>
  n > 0 ? "text-[var(--landing-accent)]" : n < 0 ? "text-[var(--landing-red)]" : "text-[var(--landing-muted)]";

export function RouteChange({ route, day }: { route: RouteDiff; day: DayType }) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const d = route.days[day];
  const delta = d.newTrips - d.oldTrips;
  const hasDetails = d.changed;

  const summary = (
    <>
      <span
        className="grid h-7 min-w-10 shrink-0 place-items-center rounded-full bg-[var(--landing-inverse)] px-2 text-xs font-semibold text-[var(--landing-inverse-fg)]"
        style={route.color ? { backgroundColor: route.color, color: textOn(route.color) } : undefined}
      >
        {(route.shortName || "–").slice(0, 6)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium leading-snug text-[var(--landing-ink)]">{routeName(route)}</span>
        <span className="block text-sm text-[var(--landing-muted)]">{describeRoute(route, day)}</span>
      </span>
      <span className="shrink-0 text-right tabular-nums">
        <span className={`block font-medium ${deltaColor(delta)}`}>{delta === 0 ? "Same" : signed(delta)}</span>
        <span className="block text-sm text-[var(--landing-muted)]">
          <span className="sr-only">Trips: </span>
          {d.oldTrips} <span aria-hidden>→</span>
          <span className="sr-only">to</span> {d.newTrips}
        </span>
      </span>
      <ChevronDown
        aria-hidden
        className={`size-4 shrink-0 text-[var(--landing-faint)] transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""} ${hasDetails ? "" : "invisible"}`}
      />
    </>
  );
  const rowClass = "flex w-full items-center gap-3 py-3.5 text-left sm:gap-4";

  return (
    <li>
      {hasDetails ? (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={detailsId}
          onClick={() => setOpen((o) => !o)}
          className={`${rowClass} cursor-pointer rounded-md outline-offset-2 transition-colors hover:bg-[var(--landing-paper-2)] focus-visible:outline-2 focus-visible:outline-[var(--landing-accent)]`}
        >
          {summary}
        </button>
      ) : (
        <div className={rowClass}>{summary}</div>
      )}
      <div id={detailsId} hidden={!open || !hasDetails}>
        {open && hasDetails && <RouteDetails d={d} />}
      </div>
    </li>
  );
}

// ── Details ─────────────────────────────────────────────────────────────────

/** Few enough that a button to reveal the times would only be in the way. */
const ALWAYS_SHOW_TIMES = 6;

const KIND_COLOR: Record<ChangeKind, string> = {
  added: "text-[var(--landing-accent)]",
  removed: "text-[var(--landing-red)]",
  retimed: "text-[var(--landing-fg)]",
  rerouted: "text-[var(--landing-fg)]",
  adjusted: "text-[var(--landing-fg)]",
};

/** Longer stop lists, as on a brand new route, stay folded. */
const MAX_LISTED_STOPS = 6;

const time = displayGtfsTime;

function StopNames({ names }: { names: string[] }) {
  if (names.length <= MAX_LISTED_STOPS) return names.join(", ");
  return (
    <details>
      <summary className="cursor-pointer rounded outline-offset-2 pointer-coarse:py-3 focus-visible:outline-2 focus-visible:outline-[var(--landing-accent)]">
        {names.length} stops
      </summary>
      <ul className="mt-2 gap-x-6 space-y-1 sm:columns-2">
        {names.map((name) => <li key={name} className="break-inside-avoid">{name}</li>)}
      </ul>
    </details>
  );
}

function RouteDetails({ d }: { d: RouteDayDiff }) {
  const places = useMemo(() => groupByPlace(d), [d]);
  const total = places.reduce((n, p) => n + p.directions.reduce((m, x) => m + x.changes.length, 0), 0);
  const alwaysShow = total <= ALWAYS_SHOW_TIMES;
  const [showTimes, setShowTimes] = useState(false);

  const both = d.oldTrips > 0 && d.newTrips > 0;
  const facts: [string, ReactNode][] = [];
  if (both && d.oldFirst !== d.newFirst) facts.push(["First trip", `${time(d.newFirst!)}, was ${time(d.oldFirst!)}`]);
  if (both && d.oldLast !== d.newLast) facts.push(["Last trip", `${time(d.newLast!)}, was ${time(d.oldLast!)}`]);
  if (d.stopsAdded.length > 0) facts.push([d.oldTrips === 0 ? "Stops" : "Stops gained", <StopNames key="added" names={d.stopsAdded} />]);
  if (d.stopsRemoved.length > 0) facts.push([d.newTrips === 0 ? "Stops it served" : "Stops lost", <StopNames key="removed" names={d.stopsRemoved} />]);

  return (
    <div className="pb-10 pt-4 text-sm sm:pl-14">
      {facts.length > 0 && (
        <dl className="mb-7 space-y-1.5">
          {facts.map(([label, value]) => (
            <div key={label} className="sm:flex sm:gap-4">
              <dt className="shrink-0 text-[var(--landing-muted)] sm:w-28">{label}</dt>
              <dd className="min-w-0 flex-1 text-[var(--landing-fg)]">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <ul className="space-y-7">
        {places.map((place) => (
          <Place key={place.ends.join("|")} place={place} showTimes={alwaysShow || showTimes} />
        ))}
      </ul>
      {!alwaysShow && (
        <Button variant="outline" size="sm" className="mt-7 pointer-coarse:min-h-11" aria-expanded={showTimes} onClick={() => setShowTimes((s) => !s)}>
          {showTimes ? "Hide times" : "Show times"}
        </Button>
      )}
    </div>
  );
}

function Place({ place, showTimes }: { place: PlaceChanges; showTimes: boolean }) {
  const [a, b] = place.ends;
  const isLoop = a === b;
  const isTwoWay = place.directions.length === 2;
  return (
    <li>
      <h4 className="text-base font-medium leading-snug text-[var(--landing-ink)]">
        {isLoop ? `${a} loop` : (
          <>
            {a} <span aria-hidden className="text-[var(--landing-faint)]">{isTwoWay ? "⇄" : "→"}</span>
            <span className="sr-only">{isTwoWay ? "and" : "to"}</span> {b}
          </>
        )}
      </h4>
      <ul className={showTimes ? "mt-2 space-y-4" : "mt-1.5 space-y-1.5"}>
        {place.directions.map((direction) => (
          <Direction
            key={direction.to}
            direction={direction}
            label={isTwoWay ? `To ${direction.to}` : null}
            showTimes={showTimes}
          />
        ))}
      </ul>
    </li>
  );
}

function Direction({ direction, label, showTimes }: {
  direction: DirectionChanges;
  label: string | null;
  showTimes: boolean;
}) {
  const { changes } = direction;
  const first = time(changes[0].time);
  const last = time(changes[changes.length - 1].time);
  const counts = CHANGE_KINDS.map((kind) => ({ kind, n: changes.filter((c) => c.kind === kind).length })).filter((c) => c.n > 0);

  // Trips sharing a note are explained once, under the times.
  const notes = new Map<string, number[]>();
  for (const c of changes) if (c.note) notes.set(c.note, [...(notes.get(c.note) ?? []), c.time]);

  return (
    <li>
      <div className="flex flex-wrap items-baseline gap-x-4">
        {label && <span className="w-full text-[var(--landing-fg)] sm:w-64">{label}</span>}
        <span className="min-w-0 flex-1">
          {counts.map(({ kind, n }, i) => (
            <span key={kind}>
              {i > 0 && ", "}
              <span className={`whitespace-nowrap ${KIND_COLOR[kind]}`}>{n} {kind}</span>
            </span>
          ))}
        </span>
        <span className="shrink-0 tabular-nums text-[var(--landing-muted)]">{first === last ? first : `${first} to ${last}`}</span>
      </div>
      {showTimes && (
        <>
          <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1.5 tabular-nums">
            {groupByHour(changes).map((hour) => (
              <li key={hour[0].time} className="border-l border-[var(--landing-border-2)] pl-3">
                <ul className="flex flex-wrap gap-x-2.5">
                  {hour.map((change, i) => <li key={i}><ChangeTime change={change} /></li>)}
                </ul>
              </li>
            ))}
          </ul>
          {[...notes].map(([note, times]) => (
            <p key={note} className="mt-1.5 text-[var(--landing-muted)]">
              * {notes.size > 1 && <span className="tabular-nums">{times.map(time).join(", ")}: </span>}
              {note}
            </p>
          ))}
        </>
      )}
    </li>
  );
}

function ChangeTime({ change }: { change: TripChange }) {
  const { kind } = change;
  if (kind === "retimed") {
    return (
      <span className="whitespace-nowrap">
        <span className="text-[var(--landing-muted)]">{time(change.oldTime!)}</span>
        <span aria-hidden className="text-[var(--landing-faint)]"> → </span>
        <span className="sr-only">moved to</span>
        <span className={KIND_COLOR.retimed}>{time(change.time)}</span>
      </span>
    );
  }
  const mark = { added: "+", removed: "−", rerouted: "", adjusted: "" }[kind];
  return (
    <span className={`whitespace-nowrap ${KIND_COLOR[kind]}`}>
      <span className="sr-only">{kind} </span>
      <span aria-hidden>{mark}</span>
      <span className={kind === "removed" ? "line-through" : undefined}>{time(change.time)}</span>
      {change.note && <span aria-hidden>*</span>}
    </span>
  );
}
