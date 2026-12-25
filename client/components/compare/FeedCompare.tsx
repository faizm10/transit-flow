"use client";

import { useMemo, useRef, useState } from "react";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { RouteChange } from "@/components/compare/RouteChange";
import { StopChanges } from "@/components/compare/StopChanges";
import { useFeedCompare, type Comparison, type PendingFile, type Side } from "@/hooks/useFeedCompare";
import { isRouteChanged, routeName, sortByImpact } from "@/lib/gtfsCompare/diff";
import {
  agencyLabel, DAY_LABELS, describeRoute, formatDate, headline, plural, sharesAgency, totals,
} from "@/lib/gtfsCompare/describe";
import { DAY_TYPES, type DayType, type FeedSummary } from "@/lib/gtfsCompare/types";

const PAGE = 60;

/** Comfortable to tap on touch screens; compact with a mouse. */
const TAP = "pointer-coarse:min-h-11";
const SEGMENTS = "max-sm:w-full pointer-coarse:h-11";
const SEGMENT = "max-sm:flex-1 pointer-coarse:h-9";

export function FeedCompare() {
  const compare = useFeedCompare();
  const { feeds, comparison, pending, errors, loadFailed } = compare;
  const busy = pending.old !== null || pending.new !== null;
  // The controls above already show the new feeds; the results lag a moment.
  const stale = comparison !== null && (comparison.old !== feeds.old || comparison.new !== feeds.new);

  return (
    <>
      <div className="grid gap-6 sm:grid-cols-2 sm:gap-10">
        {(["old", "new"] as const).map((side) => (
          <FeedSide
            key={side}
            side={side}
            feed={feeds[side]}
            pending={pending[side]}
            error={errors[side]}
            onFile={(file) => compare.chooseFile(side, file)}
            onCancel={() => compare.cancel(side)}
          />
        ))}
      </div>
      <p className="mt-4 text-sm text-[var(--landing-muted)]">
        Compare any two GTFS zips. They&apos;re read in your browser and never uploaded.
        {compare.isCustom && (
          <Button variant="ghost" size="sm" className={`ml-1 ${TAP}`} onClick={() => void compare.loadGo()}>
            Back to GO Transit
          </Button>
        )}
      </p>

      {loadFailed && !busy ? (
        <div role="alert" className="py-20 text-center">
          <p className="text-[var(--landing-ink)]">The comparison couldn&apos;t be loaded.</p>
          <Button variant="outline" size="sm" className={`mt-3 ${TAP}`} onClick={() => void compare.loadGo()}>
            Try again
          </Button>
        </div>
      ) : comparison ? (
        <div
          aria-busy={busy || stale}
          className={`transition-opacity motion-reduce:transition-none ${busy || stale ? "opacity-45" : ""}`}
        >
          <Results comparison={comparison} onSwap={compare.swap} />
        </div>
      ) : (
        <div className="mt-14 space-y-4" role="status" aria-label="Loading comparison">
          <Skeleton width="70%" height={36} />
          <Skeleton width="100%" height={56} />
          <Skeleton width="100%" height={56} />
          <Skeleton width="100%" height={56} />
        </div>
      )}
    </>
  );
}

// ── Feed picker ─────────────────────────────────────────────────────────────

function FeedSide({ side, feed, pending, error, onFile, onCancel }: {
  side: Side;
  feed: FeedSummary | null;
  pending: PendingFile | null;
  error: string | null;
  onFile: (file: File) => void;
  onCancel: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const label = side === "old" ? "Before" : "After";

  return (
    <section
      aria-label={`${label} feed`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const file = e.dataTransfer.files[0];
        if (file) onFile(file);
      }}
      className={`-m-3 rounded-lg p-3 ${dragOver ? "bg-[var(--landing-wash)]" : ""}`}
    >
      <h2 className="text-sm text-[var(--landing-muted)]">{label}</h2>
      {pending ? (
        <div className="mt-1">
          <div className="flex items-center gap-3">
            <p className="min-w-0 flex-1 truncate font-medium text-[var(--landing-ink)]">{pending.fileName}</p>
            <Button variant="ghost" size="sm" className={TAP} aria-label={`Cancel reading ${pending.fileName}`} onClick={onCancel}>
              Cancel
            </Button>
          </div>
          <Progress className="mt-1.5" value={pending.pct ?? 0} max={100} aria-label={`Reading ${pending.fileName}`} />
          <p className="mt-1 text-sm tabular-nums text-[var(--landing-muted)]">
            {pending.pct === null ? "Waiting for the other file" : `Reading, ${pending.pct}%`}
          </p>
        </div>
      ) : (
        <div className="mt-1 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-medium text-[var(--landing-ink)]">{feed ? agencyLabel(feed) : "Loading…"}</p>
            <p className="text-sm text-[var(--landing-muted)]">
              {feed && `${formatDate(feed.start)} to ${formatDate(feed.end)}`}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className={TAP}
            aria-label={`Choose zip for the ${label.toLowerCase()} feed`}
            onClick={() => input.current?.click()}
          >
            Choose zip
          </Button>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-[var(--landing-red)]">{error}</p>}
      <input
        ref={input}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        aria-hidden
        tabIndex={-1}
        data-side={side}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = "";
        }}
      />
    </section>
  );
}

// ── Results ─────────────────────────────────────────────────────────────────

function Figure({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div>
      <dt className="text-sm text-[var(--landing-muted)]">{label}</dt>
      <dd className="mt-0.5">
        <span className="block text-2xl tabular-nums tracking-tight text-[var(--landing-ink)]">{value}</span>
        <span className="block text-sm tabular-nums text-[var(--landing-muted)]">{note}</span>
      </dd>
    </div>
  );
}

function Results({ comparison, onSwap }: { comparison: Comparison; onSwap: () => void }) {
  const { old: before, new: after, diff } = comparison;
  const [day, setDay] = useState<DayType>("weekday");
  const [view, setView] = useState("routes");
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);

  const q = query.trim().toLowerCase();
  const changed = useMemo(
    () => sortByImpact(diff.routes.filter((r) => isRouteChanged(r, day)), day),
    [diff, day]
  );
  const shown = useMemo(
    () =>
      changed.filter((r) => {
        if (!q) return true;
        const d = r.days[day];
        return [r.shortName, routeName(r), describeRoute(r, day), ...d.stopsAdded, ...d.stopsRemoved]
          .join(" ").toLowerCase().includes(q);
      }),
    [changed, q, day]
  );
  const unchanged = diff.routes.filter((r) => !isRouteChanged(r, day));
  const sum = totals(diff.routes, day);
  const { stops } = diff;
  const stopChanges = stops.added.length + stops.removed.length + stops.renamed.length + stops.moved.length;

  const dateNote = (feed: FeedSummary) => {
    const date = feed.dates[day];
    return date ? formatDate(date, { weekday: "short" }) : `no ${DAY_LABELS[day]} service`;
  };

  const warning = !sharesAgency(before, after) ? (
    <>These feeds are from different agencies, so most routes will look new or gone.</>
  ) : before.start > after.start ? (
    <>
      The “before” feed is newer than the “after” feed.
      <Button variant="ghost" size="sm" className={`ml-1 ${TAP}`} onClick={onSwap}>Swap them</Button>
    </>
  ) : null;

  if (diff.identical) {
    return (
      <div className="py-20 text-center">
        <h2 className="text-2xl tracking-tight text-[var(--landing-ink)]">No changes</h2>
        <p className="mt-1 text-[var(--landing-muted)]">
          Routes, stops and typical-day schedules are the same in both feeds.
        </p>
      </div>
    );
  }

  return (
    <div className="mt-12">
      {warning && <p role="status" className="mb-6 text-sm text-[var(--landing-amber)]">{warning}</p>}

      <SegmentedControl label="Day" size="sm" className={SEGMENTS} value={day} onChange={(v) => { setDay(v as DayType); setShowAll(false); }}>
        {DAY_TYPES.map((d) => <SegmentedControlItem key={d} className={SEGMENT} value={d} label={DAY_LABELS[d]} />)}
      </SegmentedControl>

      <h2 aria-live="polite" className="mt-5 max-w-2xl text-balance text-[1.75rem] leading-tight tracking-[-0.02em] text-[var(--landing-ink)]">
        {headline(diff.routes, day)}
      </h2>
      <p className="mt-2 text-sm text-[var(--landing-muted)]">
        A typical {DAY_LABELS[day].toLowerCase() === "weekday" ? "weekday" : DAY_LABELS[day]} from each feed: {dateNote(before)} and {dateNote(after)}.
      </p>

      <dl className="mt-8 grid grid-cols-3 gap-x-4 sm:gap-x-6">
        <Figure label="Trips" value={sum.newTrips.toLocaleString("en-CA")} note={`was ${sum.oldTrips.toLocaleString("en-CA")}`} />
        <Figure label="Routes" value={String(sum.changed)} note={`of ${diff.routes.length} changed`} />
        <Figure label="Stops" value={stops.newCount.toLocaleString("en-CA")} note={`${stops.added.length} added, ${stops.removed.length} removed`} />
      </dl>

      <div className="mt-10 flex flex-wrap items-center gap-3">
        <SegmentedControl label="Show" size="sm" className={SEGMENTS} value={view} onChange={setView}>
          <SegmentedControlItem className={SEGMENT} value="routes" label={`Routes ${changed.length}`} />
          <SegmentedControlItem className={SEGMENT} value="stops" label={`Stops ${stopChanges}`} />
        </SegmentedControl>
        <div className="w-full sm:max-w-64">
          <Input
            type="search"
            className={TAP}
            aria-label={view === "routes" ? "Search changed routes" : "Search changed stops"}
            placeholder="Search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {view === "stops" ? (
        <StopChanges stops={stops} query={query} />
      ) : (
        <>
          {shown.length > 0 ? (
            <ul className="mt-3">
              {(showAll ? shown : shown.slice(0, PAGE)).map((r) => <RouteChange key={`${r.status}-${r.id}`} route={r} day={day} />)}
            </ul>
          ) : (
            <p className="py-12 text-center text-[var(--landing-muted)]">
              {q ? `No changed routes match “${query.trim()}”.` : "No routes changed on this day."}
            </p>
          )}
          {!showAll && shown.length > PAGE && (
            <Button variant="outline" size="sm" className={`mt-3 ${TAP}`} onClick={() => setShowAll(true)}>
              {`Show all ${shown.length} routes`}
            </Button>
          )}
          {!q && unchanged.length > 0 && (
            <details className="mt-6 text-sm text-[var(--landing-muted)]">
              <summary className="cursor-pointer rounded outline-offset-2 pointer-coarse:py-3 focus-visible:outline-2 focus-visible:outline-[var(--landing-accent)]">
                {plural(unchanged.length, "route")} unchanged
              </summary>
              <p className="mt-2">{unchanged.map((r) => [r.shortName, r.longName].filter(Boolean).join(" ")).join(", ")}</p>
            </details>
          )}
        </>
      )}
    </div>
  );
}
