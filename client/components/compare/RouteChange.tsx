"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { routeName } from "@/lib/gtfsCompare/diff";
import { describeAdjustment, describeReroute, describeRoute, plural, signed } from "@/lib/gtfsCompare/describe";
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
        <span className="block truncate font-medium text-[var(--landing-ink)]">{routeName(route)}</span>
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

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h4 className="text-sm font-medium text-[var(--landing-ink)]">{title}</h4>
      <div className="mt-1.5 space-y-2.5 text-sm text-[var(--landing-muted)]">{children}</div>
    </section>
  );
}

function Times({ label, times }: { label: string; times: string[] }) {
  return (
    <div>
      <p>{label}</p>
      <ul className="mt-0.5 flex flex-wrap gap-x-3.5 gap-y-0.5 tabular-nums text-[var(--landing-ink)]">
        {times.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>
    </div>
  );
}

function RouteDetails({ d }: { d: RouteDayDiff }) {
  const time = displayGtfsTime;
  const both = d.oldTrips > 0 && d.newTrips > 0;
  const spans = [
    both && d.oldFirst !== d.newFirst && `First trip leaves at ${time(d.newFirst!)}, was ${time(d.oldFirst!)}.`,
    both && d.oldLast !== d.newLast && `Last trip leaves at ${time(d.newLast!)}, was ${time(d.oldLast!)}.`,
  ].filter((s) => typeof s === "string");

  // Thirty trips that all arrive two minutes later are one change, not thirty.
  const adjusted = new Map<string, { ends: string; what: string; times: string[] }>();
  for (const group of d.adjusted) {
    const ends = `${group.from} to ${group.to}`;
    for (const trip of group.items) {
      const what = describeAdjustment(trip);
      const entry = adjusted.get(ends + what) ?? { ends, what, times: [] };
      entry.times.push(time(trip.departure));
      adjusted.set(ends + what, entry);
    }
  }

  return (
    <div className="space-y-5 pb-6 pt-1 sm:pl-14">
      {spans.length > 0 && <p className="text-sm text-[var(--landing-ink)]">{spans.join(" ")}</p>}
      {d.stopsAdded.length > 0 && (
        <Section title={d.oldTrips === 0 ? "Stops" : "Stops gained"}>
          <p>{d.stopsAdded.join(", ")}</p>
        </Section>
      )}
      {d.stopsRemoved.length > 0 && (
        <Section title={d.newTrips === 0 ? "Stops it served" : "Stops lost"}>
          <p>{d.stopsRemoved.join(", ")}</p>
        </Section>
      )}
      {d.rerouted.length > 0 && (
        <Section title="Rerouted">
          {d.rerouted.map((g, i) => <Times key={i} label={describeReroute(g)} times={g.items.map(time)} />)}
        </Section>
      )}
      {d.added.length > 0 && (
        <Section title="Trips added">
          {d.added.map((g, i) => <Times key={i} label={`${g.from} to ${g.to}`} times={g.items.map(time)} />)}
        </Section>
      )}
      {d.removed.length > 0 && (
        <Section title="Trips removed">
          {d.removed.map((g, i) => <Times key={i} label={`${g.from} to ${g.to}`} times={g.items.map(time)} />)}
        </Section>
      )}
      {d.retimed.length > 0 && (
        <Section title="Trips retimed">
          {d.retimed.map((g, i) => (
            <Times key={i} label={`${g.from} to ${g.to}`} times={g.items.map((t) => `${time(t.from)} → ${time(t.to)}`)} />
          ))}
        </Section>
      )}
      {adjusted.size > 0 && (
        <Section title="Same departure, different trip">
          {[...adjusted.values()].map((g, i) => (
            <Times key={i} label={`${g.ends}. ${g.what}, on ${plural(g.times.length, "trip")}:`} times={g.times} />
          ))}
        </Section>
      )}
    </div>
  );
}
