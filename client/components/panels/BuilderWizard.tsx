"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Train, Bus, Pencil, ArrowRight, ArrowLeft, Check,
  Plus, X, GripVertical, MapPin, Clock, Repeat, Move,
  Loader2, RotateCcw, Navigation, Crosshair, GitMerge,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  CustomRoute, CustomStop, CustomSchedule, CustomStation, ServiceBand, DaySchedule,
  RouteConnection, EnrichedRoute, CustomTimetableTrip,
} from "@/lib/gtfs";
import {
  FeederTrip, FeederStop, ResolvedTrip, ResolvedConn,
  matchFeederStop, feederTimesAtStop, resolveOutbound, resolveReturn,
} from "@/lib/connections";
import { CUSTOM_ROUTE_COLORS } from "@/lib/routeColors";
import { estimateTrainTravelSecsForPathLengthMeters } from "@/lib/trainRouteEstimate";
import { v4 as uuidv4 } from "uuid";

type Step = "type" | "draw" | "stops" | "schedule" | "review";

const STEP_TITLES = {
  type: "Choose a route type",
  draw: "Draw the track",
  stops: "Add stops",
  schedule: "Set service frequency",
  review: "Name and review",
} satisfies Record<Step, string>;

const ROUTE_COLOR_NAMES: Record<string, string> = {
  "#EF4444": "Red",
  "#F97316": "Orange",
  "#EAB308": "Yellow",
  "#22C55E": "Green",
  "#06B6D4": "Cyan",
  "#3B82F6": "Blue",
  "#8B5CF6": "Purple",
  "#EC4899": "Pink",
};

interface BuilderWizardProps {
  onSave: (route: CustomRoute) => void;
  onDrawRequest: () => void;
  /** Called when the wizard wants to enter drag-edit mode for a given geometry. */
  onEditRequest: (
    coords: [number, number][],
    onChange: (coords: [number, number][]) => void
  ) => void;
  /** Called when the wizard exits drag-edit mode. */
  onEditDone: () => void;
  /** Show a live preview of the route on the map. */
  onPreviewRoute: (coords: [number, number][], color: string) => void;
  /** Remove the map preview. */
  onClearPreview: () => void;
  onCancel: () => void;
  drawGeometry?: [number, number][];
  existingRoute?: CustomRoute;
  /** Fires whenever the user switches between bus and train mode. */
  onTrainModeChange?: (isTrain: boolean) => void;
  /** Pre-fill the stop list (e.g. the two endpoints of a Gap Finder corridor). Used only for a fresh route. */
  seedStops?: CustomStop[];
  /** Lock the route type and skip the "what are you building?" step (Gap Finder is bus-only). Fresh route only. */
  lockRouteType?: "bus" | "train";
  /** Custom stations available as searchable stops. */
  customStations?: CustomStation[];
  /** Map pin mode: user clicks the map to choose coordinates (same as Stations panel). */
  onStartPinMode?: (cb: (lat: number, lon: number) => void) => void;
  onStopPinMode?: () => void;
  /** If set, user can optionally persist a placed stop to the shared station library. */
  onSaveStation?: (station: Omit<CustomStation, "id" | "createdAt"> & { id?: string }) => void;
  /** Open the saved-stations panel (secondary entry from Create). */
  onOpenSavedStations?: () => void;
}

const ROUTE_TYPE_OPTIONS = [
  {
    type: "bus" as const,
    icon: Bus,
    label: "Bus route",
    description: "Snaps to the road network",
    color: "border-[var(--landing-border-2)] bg-[var(--landing-wash)]",
    iconColor: "text-[var(--landing-accent)]",
  },
  {
    type: "train" as const,
    icon: Train,
    label: "Train line",
    description: "Draw the exact line yourself",
    color: "border-[var(--landing-border-2)] bg-[var(--landing-wash)]",
    iconColor: "text-[var(--landing-accent)]",
  },
];

const FREQUENCY_PRESETS = [
  { label: "Every 10 min", interval: 10 },
  { label: "Every 15 min", interval: 15 },
  { label: "Every 30 min", interval: 30 },
  { label: "Every hour", interval: 60 },
];

/**
 * Rush-hour windows. Fixed so the schedule step stays simple — the user only
 * toggles peak on/off and picks how often buses run during it. Morning rush is
 * the inbound commute; afternoon rush is the trip home.
 */
const MORNING_PEAK = { startHour: 6, endHour: 9 };
const AFTERNOON_PEAK = { startHour: 16, endHour: 20 };
const PEAK_LABEL = "6–9 AM and 4–8 PM";
const DEFAULT_PEAK_INTERVAL = 10;

function hmToMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function minutesToHM(mins: number): { h: number; m: number } {
  return { h: Math.floor(mins / 60), m: mins % 60 };
}

/**
 * Split the service window into off-peak and rush-hour bands. Rush hours run at
 * `peakInterval`, everything else at `offPeakInterval`. Peak windows are clamped
 * to the service window, so a route that only runs 7 AM–7 PM still works.
 */
function buildPeakWeekdayBands(opts: {
  serviceStart: string;
  serviceEnd: string;
  peakInterval: number;
  offPeakInterval: number;
}): ServiceBand[] {
  const svcStart = hmToMinutes(opts.serviceStart);
  const svcEnd = hmToMinutes(opts.serviceEnd);
  if (svcEnd <= svcStart) return [];

  const clamp = (n: number) => Math.max(svcStart, Math.min(n, svcEnd));
  const peaks = [
    { start: clamp(MORNING_PEAK.startHour * 60), end: clamp(MORNING_PEAK.endHour * 60), label: "Morning peak" },
    { start: clamp(AFTERNOON_PEAK.startHour * 60), end: clamp(AFTERNOON_PEAK.endHour * 60), label: "Afternoon peak" },
  ]
    .filter((p) => p.end > p.start)
    .sort((a, b) => a.start - b.start);

  const bands: ServiceBand[] = [];
  const push = (start: number, end: number, label: string, headway: number) => {
    if (end <= start) return;
    const s = minutesToHM(start);
    const e = minutesToHM(end);
    bands.push({
      id: uuidv4(),
      label,
      startHour: s.h,
      startMin: s.m,
      endHour: e.h,
      endMin: e.m,
      headwayMins: headway,
    });
  };

  let cursor = svcStart;
  for (const p of peaks) {
    if (p.start > cursor) push(cursor, p.start, "Off-peak", opts.offPeakInterval);
    push(Math.max(p.start, cursor), p.end, p.label, opts.peakInterval);
    cursor = Math.max(cursor, p.end);
  }
  if (cursor < svcEnd) push(cursor, svcEnd, "Off-peak", opts.offPeakInterval);
  return bands;
}

/** One "All day" band, or [] when the window is empty/inverted. */
function singleBand(start: string, end: string, headwayMins: number): ServiceBand[] {
  const startMin = hmToMinutes(start);
  const endMin = hmToMinutes(end);
  if (endMin <= startMin) return [];
  const s = minutesToHM(startMin);
  const e = minutesToHM(endMin);
  return [{
    id: uuidv4(),
    label: "All day",
    startHour: s.h, startMin: s.m,
    endHour: e.h, endMin: e.m,
    headwayMins,
  }];
}

/** Weekday + weekend bands for one direction, honouring its peak toggle. */
function buildDirectionBands(p: {
  start: string;
  end: string;
  offPeakInterval: number;
  peakEnabled: boolean;
  peakInterval: number;
}): { weekday: ServiceBand[]; weekend: ServiceBand[] } {
  const weekday = p.peakEnabled
    ? buildPeakWeekdayBands({
        serviceStart: p.start,
        serviceEnd: p.end,
        peakInterval: p.peakInterval,
        offPeakInterval: p.offPeakInterval,
      })
    : singleBand(p.start, p.end, p.offPeakInterval);
  return { weekday, weekend: singleBand(p.start, p.end, p.offPeakInterval * 2) };
}

/** Recover the wizard's per-direction controls from a saved day's bands. */
function readBandSettings(day: DaySchedule | undefined): {
  start: string;
  end: string;
  offPeak: number;
  peak: number | null;
} | null {
  const bands = day?.bands ?? [];
  if (bands.length === 0) return null;
  const isPeak = (b: ServiceBand) => /peak/i.test(b.label) && !/off-peak/i.test(b.label);
  const peakBands = bands.filter(isPeak);
  const offPeakBands = bands.filter((b) => !isPeak(b));
  const fmt = (h: number, m: number) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  return {
    start: fmt(bands[0].startHour, bands[0].startMin),
    end: fmt(bands[bands.length - 1].endHour, bands[bands.length - 1].endMin),
    offPeak: offPeakBands.length
      ? Math.max(...offPeakBands.map((b) => b.headwayMins))
      : bands[0].headwayMins,
    peak: peakBands.length ? Math.min(...peakBands.map((b) => b.headwayMins)) : null,
  };
}

/** seconds-since-midnight → "6:00a" / "12:30p" */
function clockLabel(totalSec: number): string {
  const totalMin = Math.round(totalSec / 60);
  const h = Math.floor(totalMin / 60) % 24;
  const m = ((totalMin % 60) + 60) % 60;
  const suffix = h < 12 ? "a" : "p";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")}${suffix}`;
}

function hhmmToSec(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return (h ?? 0) * 3600 + (m ?? 0) * 60;
}

function secToHHMM(sec: number): string {
  const m = Math.round(sec / 60);
  return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(((m % 60) + 60) % 60).padStart(2, "0")}`;
}

/** Weekday service windows with their headway, honouring the peak toggle. */
function weekdaySegments(p: {
  serviceStart: string;
  serviceEnd: string;
  offPeakInterval: number;
  peakEnabled: boolean;
  peakInterval: number;
}): { startMin: number; endMin: number; headway: number; isPeak: boolean }[] {
  const startMin = hmToMinutes(p.serviceStart);
  const endMin = hmToMinutes(p.serviceEnd);
  if (endMin <= startMin) return [];
  if (!p.peakEnabled) {
    return [{ startMin, endMin, headway: p.offPeakInterval, isPeak: false }];
  }
  return buildPeakWeekdayBands({
    serviceStart: p.serviceStart,
    serviceEnd: p.serviceEnd,
    peakInterval: p.peakInterval,
    offPeakInterval: p.offPeakInterval,
  })
    .map((b) => ({
      startMin: b.startHour * 60 + b.startMin,
      endMin: b.endHour * 60 + b.endMin,
      headway: b.headwayMins,
      isPeak: /peak/i.test(b.label) && !/off-peak/i.test(b.label),
    }))
    .filter((s) => s.endMin > s.startMin);
}

/** Cumulative travel time (seconds) from the first stop to each stop. */
function stopOffsetsSec(stops: CustomStop[], totalDurationSec: number): number[] {
  if (stops.length < 2) return stops.map(() => 0);
  const legs: number[] = [];
  let total = 0;
  for (let i = 1; i < stops.length; i++) {
    const d = distanceM(
      [stops[i - 1].lon, stops[i - 1].lat],
      [stops[i].lon, stops[i].lat]
    );
    legs.push(d);
    total += d;
  }
  const offsets = [0];
  let acc = 0;
  for (const leg of legs) {
    acc += leg;
    offsets.push(total > 0 ? (acc / total) * totalDurationSec : 0);
  }
  return offsets;
}

interface DirectionConfig {
  start: string;
  end: string;
  offPeakInterval: number;
  peakEnabled: boolean;
  peakInterval: number;
}

/** A feeder-route direction that serves the interchange stop. */
interface ConnDirection {
  dirId: number;
  variantId: string;
  label: string;          // "Towards Union Station"
  feederStopId: string;
  feederStopName: string;
  /** Feeder times at the interchange, per service day (seconds since midnight). */
  times: { weekday: number[]; sat: number[]; sun: number[] };
}

type ConnDay = "weekday" | "sat" | "sun";
const CONN_DAYS: ConnDay[] = ["weekday", "sat", "sun"];

/** "Kitchener GO" → "Kitchener", "Union Station" → "Union Station" */
function cleanStopName(name: string): string {
  return name.replace(/\s+GO\s*(Bus|Station|Rail)?$/i, "").trim() || name;
}

/** Weekday departures (seconds since midnight) for one direction's config. */
function weekdayDepartures(cfg: DirectionConfig): { sec: number; isPeak: boolean }[] {
  const segments = weekdaySegments({
    serviceStart: cfg.start,
    serviceEnd: cfg.end,
    offPeakInterval: cfg.offPeakInterval,
    peakEnabled: cfg.peakEnabled,
    peakInterval: cfg.peakInterval,
  });
  const out: { sec: number; isPeak: boolean }[] = [];
  for (const s of segments) {
    for (let t = s.startMin; t < s.endMin; t += Math.max(1, s.headway)) {
      out.push({ sec: t * 60, isPeak: s.isPeak });
    }
  }
  out.sort((a, b) => a.sec - b.sec);
  return out.filter((d, i) => i === 0 || d.sec !== out[i - 1].sec);
}

interface TripRow {
  time: string;       // HH:MM at the first stop
  isPeak: boolean;
}

/** Departure list for a direction: manual overrides if present, else generated. */
function tripRowsFor(cfg: DirectionConfig, manual: string[] | null): TripRow[] {
  if (manual) {
    const peakByMin = new Map(weekdayDepartures(cfg).map((d) => [Math.round(d.sec / 60), d.isPeak]));
    return [...manual]
      .sort()
      .map((time) => ({ time, isPeak: peakByMin.get(Math.round(hhmmToSec(time) / 60)) ?? false }));
  }
  return weekdayDepartures(cfg).map((d) => ({ time: secToHHMM(d.sec), isPeak: d.isPeak }));
}

/** Timetable grid for one direction. Stops across the top, one row per trip. */
function TimetableGrid({
  orderedStops,
  rows,
  offsets,
  timed,
  editable,
  onEditTime,
  onRemove,
}: {
  orderedStops: CustomStop[];
  rows: TripRow[];
  offsets: number[];
  timed: boolean;
  editable?: boolean;
  onEditTime?: (index: number, value: string) => void;
  onRemove?: (index: number) => void;
}) {
  const restStops = orderedStops.slice(1);
  const headCell =
    "sticky top-0 z-20 bg-[var(--landing-elevated)] px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--landing-muted)] border-b-2 border-[var(--landing-border-2)]";
  return (
    <div className="min-w-full">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            <th className={`${headCell} left-0 z-30 min-w-[140px]`}>
              {orderedStops[0]?.name ?? "Departs"}
              <span className="ml-1 font-normal normal-case text-[var(--landing-faint)]">· departs</span>
            </th>
            {restStops.map((s) => (
              <th
                key={s.id}
                className={`${headCell} min-w-[110px] border-l border-[var(--landing-border)]`}
                title={s.name}
              >
                {s.name}
              </th>
            ))}
            {editable && <th className={`${headCell} w-10`} aria-label="Remove" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const sec = hhmmToSec(row.time);
            return (
              <tr
                key={i}
                className={
                  row.isPeak
                    ? "bg-[color-mix(in_oklab,var(--landing-accent)_9%,transparent)]"
                    : i % 2
                      ? "bg-[color-mix(in_oklab,var(--landing-wash)_45%,transparent)]"
                      : ""
                }
              >
                <td
                  className={`sticky left-0 z-10 px-4 py-2 font-mono tabular-nums border-t border-[var(--landing-border)] ${
                    row.isPeak
                      ? "bg-[color-mix(in_oklab,var(--landing-accent)_12%,var(--landing-elevated))] text-[var(--landing-accent)] font-semibold border-l-2 border-l-[var(--landing-accent)]"
                      : "bg-[var(--landing-elevated)] text-[var(--landing-ink)]"
                  }`}
                >
                  {editable ? (
                    <input
                      type="time"
                      value={row.time}
                      onChange={(e) => onEditTime?.(i, e.target.value)}
                      className="h-9 w-[140px] rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-bg)] px-2 text-sm text-[var(--landing-ink)] outline-none focus:ring-1 focus:ring-[var(--landing-accent)]/50"
                    />
                  ) : (
                    clockLabel(sec)
                  )}
                </td>
                {restStops.map((s, j) => (
                  <td
                    key={s.id}
                    className="whitespace-nowrap border-l border-t border-[var(--landing-border)] px-4 py-2 font-mono tabular-nums text-[var(--landing-muted)]"
                  >
                    {timed ? clockLabel(sec + offsets[j + 1]) : "·"}
                  </td>
                ))}
                {editable && (
                  <td className="border-t border-[var(--landing-border)] px-2 text-center">
                    <button
                      type="button"
                      onClick={() => onRemove?.(i)}
                      className="rounded-none p-1 text-[var(--landing-faint)] transition-colors hover:bg-[color-mix(in_oklab,var(--landing-red)_12%,transparent)] hover:text-[var(--landing-red)]"
                      title="Remove trip"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Inline summary card that opens the full timetable editor. */
function TimetablePreview({
  outbound,
  ret,
  twoWay,
  manualOutbound,
  manualReturn,
  onOpen,
}: {
  outbound: DirectionConfig;
  ret: DirectionConfig;
  twoWay: boolean;
  manualOutbound: string[] | null;
  manualReturn: string[] | null;
  onOpen: () => void;
}) {
  const outRows = tripRowsFor(outbound, manualOutbound);
  const retRows = twoWay ? tripRowsFor(ret, manualReturn) : [];
  const total = outRows.length + retRows.length;
  const edited = manualOutbound !== null || manualReturn !== null;
  const first = outRows[0]?.time;
  const last = outRows[outRows.length - 1]?.time;

  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full rounded-none border border-[var(--landing-border)] p-3 text-left transition-colors hover:border-[var(--landing-border-2)] hover:bg-[var(--landing-wash)]"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-[var(--landing-ink)]">
          Weekday timetable
          {edited && <span className="ml-1 text-xs font-normal text-[var(--landing-accent)]">· edited</span>}
        </span>
        <span className="text-xs font-medium text-[var(--landing-accent)]">View &amp; edit →</span>
      </div>
      {outRows.length === 0 ? (
        <p className="mt-1 text-xs text-[var(--landing-red)]">End time must be after the start time.</p>
      ) : (
        <p className="mt-1 text-xs text-[var(--landing-faint)]">
          ≈ {total} trips each weekday
          {first && last && ` · ${clockLabel(hhmmToSec(first))}–${clockLabel(hhmmToSec(last))}`}
          {!edited &&
            (outbound.peakEnabled
              ? ` · every ${outbound.offPeakInterval} min (${outbound.peakInterval} at rush hour)`
              : ` · every ${outbound.offPeakInterval} min`)}
        </p>
      )}
    </button>
  );
}

/** Full-screen timetable editor: outbound / return tabs, editable times. */
function ScheduleTimetableModal({
  open,
  onClose,
  stops,
  durationSec,
  twoWay,
  outbound,
  ret,
  manualOutbound,
  manualReturn,
  setManualOutbound,
  setManualReturn,
}: {
  open: boolean;
  onClose: () => void;
  stops: CustomStop[];
  durationSec: number | null;
  twoWay: boolean;
  outbound: DirectionConfig;
  ret: DirectionConfig;
  manualOutbound: string[] | null;
  manualReturn: string[] | null;
  setManualOutbound: (v: string[] | null) => void;
  setManualReturn: (v: string[] | null) => void;
}) {
  const [tab, setTab] = useState<"outbound" | "return">("outbound");

  if (!open) return null;

  const dir = tab === "return" && twoWay ? "return" : "outbound";
  const cfg = dir === "return" ? ret : outbound;
  const manual = dir === "return" ? manualReturn : manualOutbound;
  const setManual = dir === "return" ? setManualReturn : setManualOutbound;
  const rows = tripRowsFor(cfg, manual);
  const orderedStops = dir === "return" ? [...stops].reverse() : stops;
  const offsets = stopOffsetsSec(orderedStops, durationSec ?? 0);
  const timed = durationSec != null && stops.length >= 2;

  const current = () => rows.map((r) => r.time);
  const editTime = (i: number, value: string) => {
    const next = current();
    next[i] = value;
    setManual(next);
  };
  const removeRow = (i: number) => setManual(current().filter((_, j) => j !== i));
  const addRow = () => {
    const list = current();
    setManual([...list, list[list.length - 1] ?? "12:00"]);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-fit min-w-[min(640px,92vw)] max-w-[92vw] flex-col rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-elevated)] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--landing-border)] px-4 py-3">
          <div>
            <p className="font-[family-name:var(--font-hanken)] text-sm font-medium text-[var(--landing-ink)]">
              Weekday timetable
            </p>
            <p className="text-xs text-[var(--landing-faint)]">
              Edit any departure time, or add and remove trips
            </p>
          </div>
          <button onClick={onClose} className="text-[var(--landing-faint)] hover:text-[var(--landing-ink)]">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 border-b border-[var(--landing-border)] px-4 py-2">
          {twoWay ? (
            <div className="flex overflow-hidden rounded-none border border-[var(--landing-border-2)] text-xs">
              {(["outbound", "return"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setTab(v)}
                  className={`px-3 py-1 font-medium capitalize transition-colors ${
                    tab === v
                      ? "bg-[var(--landing-accent)] text-white"
                      : "text-[var(--landing-muted)] hover:bg-[var(--landing-wash)]"
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>
          ) : (
            <span className="text-xs text-[var(--landing-faint)]">One-way route</span>
          )}
          <div className="flex items-center gap-2">
            {manual !== null && (
              <button
                type="button"
                onClick={() => setManual(null)}
                className="text-xs font-medium text-[var(--landing-muted)] hover:text-[var(--landing-ink)]"
              >
                Reset to frequency
              </button>
            )}
            <button
              type="button"
              onClick={addRow}
              className="flex items-center gap-1 rounded-none border border-[var(--landing-border-2)] px-2 py-1 text-xs font-medium text-[var(--landing-ink)] hover:bg-[var(--landing-wash)]"
            >
              <Plus className="h-3 w-3" /> Add trip
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-4">
          {rows.length === 0 ? (
            <p className="text-sm text-[var(--landing-muted)]">
              No trips yet. Add one, or set a frequency in the schedule step.
            </p>
          ) : (
            <TimetableGrid
              orderedStops={orderedStops}
              rows={rows}
              offsets={offsets}
              timed={timed}
              editable
              onEditTime={editTime}
              onRemove={removeRow}
            />
          )}
          {!timed && (
            <p className="mt-3 text-xs text-[var(--landing-faint)]">
              Times at later stops are estimated from stop spacing and appear once the route is drawn.
            </p>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--landing-border)] px-4 py-3">
          <span className="text-xs text-[var(--landing-faint)]">
            {rows.length} {dir} trip{rows.length === 1 ? "" : "s"}
          </span>
          <Button className="rounded-none bg-[var(--landing-accent)] text-white hover:opacity-90" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function distanceM(a: [number, number], b: [number, number]): number {
  const radius = 6371000;
  const dLat = ((b[1] - a[1]) * Math.PI) / 180;
  const dLon = ((b[0] - a[0]) * Math.PI) / 180;
  const lat1 = (a[1] * Math.PI) / 180;
  const lat2 = (b[1] * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * radius * Math.asin(Math.sqrt(h));
}

function geometryDistanceKm(coords: [number, number][]): number | null {
  if (coords.length < 2) return null;
  let metres = 0;
  for (let i = 1; i < coords.length; i++) metres += distanceM(coords[i - 1], coords[i]);
  return Math.round(metres / 100) / 10;
}

/** Insertion index for a new stop that adds the least total detour. */
function bestInsertIndex(stops: CustomStop[], s: CustomStop): number {
  if (stops.length < 2) return stops.length;
  const at = (p: CustomStop): [number, number] => [p.lon, p.lat];
  const here = at(s);
  let best = stops.length;
  let bestCost = Infinity;
  for (let k = 0; k <= stops.length; k++) {
    let cost: number;
    if (k === 0) cost = distanceM(here, at(stops[0]));
    else if (k === stops.length) cost = distanceM(at(stops[stops.length - 1]), here);
    else {
      cost =
        distanceM(at(stops[k - 1]), here) +
        distanceM(here, at(stops[k])) -
        distanceM(at(stops[k - 1]), at(stops[k]));
    }
    if (cost < bestCost) {
      bestCost = cost;
      best = k;
    }
  }
  return best;
}

/**
 * Draggable stop list. Uses native HTML5 drag, so a plain click never starts a
 * reorder — you have to press and move. Reordering while hovering; commits on
 * drop.
 */
function StopList({
  stops,
  color,
  noun,
  disabled,
  onReorder,
  onRemove,
}: {
  stops: CustomStop[];
  color: string;
  noun: "stops" | "stations";
  disabled?: boolean;
  onReorder: (from: number, to: number) => void;
  onRemove: (id: string) => void;
}) {
  const dragIndexRef = useRef<number | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  const clearDrag = () => {
    dragIndexRef.current = null;
    setDragIndex(null);
    setOverIndex(null);
  };

  if (stops.length === 0) return null;

  return (
    <div className="flex flex-col gap-0.5">
      <p className="text-xs font-medium text-[var(--landing-muted)] mb-0.5">
        {stops.length} {noun}
        {stops.length > 2 && (
          <span className="ml-1.5 font-normal text-[var(--landing-faint)]">· drag to reorder</span>
        )}
      </p>
      {stops.map((s, i) => (
        <div
          key={s.id}
          draggable={!disabled}
          onDragStart={(e) => {
            if ((e.target as HTMLElement).closest("button")) {
              e.preventDefault();
              return;
            }
            dragIndexRef.current = i;
            setDragIndex(i);
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", s.id); // Firefox needs a payload
          }}
          onDragEnter={() => {
            const from = dragIndexRef.current;
            if (from !== null && from !== i) setOverIndex(i);
          }}
          onDragOver={(e) => {
            if (dragIndexRef.current !== null) e.preventDefault();
          }}
          onDrop={(e) => {
            e.preventDefault();
            const from = dragIndexRef.current;
            if (from !== null && from !== i) onReorder(from, i);
            clearDrag();
          }}
          onDragEnd={clearDrag}
          className={`flex items-center gap-2 rounded-none px-2 py-2 transition-colors ${
            dragIndex === i
              ? "opacity-40"
              : overIndex === i
                ? "bg-[var(--landing-wash)] ring-1 ring-[var(--landing-accent)]/30"
                : "hover:bg-[var(--landing-wash)]"
          }`}
        >
          <GripVertical
            className={`h-4 w-4 shrink-0 text-[var(--landing-faint)] ${
              disabled ? "" : "cursor-grab active:cursor-grabbing"
            }`}
          />
          <div
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-none text-[10px] font-semibold text-white"
            style={{ backgroundColor: color }}
          >
            {i + 1}
          </div>
          <span className="flex-1 truncate text-sm text-[var(--landing-ink)]">{s.name}</span>
          <button
            type="button"
            onClick={() => onRemove(s.id)}
            disabled={disabled}
            className="text-[var(--landing-faint)] transition-colors hover:text-[var(--landing-red)] disabled:opacity-40"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

/** Mapbox Directions allows up to 25 coordinates; match our stop-routing stride. */
function sampleCoordsForMapboxDirections(coords: [number, number][]): [number, number][] {
  if (coords.length <= 25) return coords;
  return coords.filter(
    (_, i) =>
      i === 0 ||
      i === coords.length - 1 ||
      i % Math.ceil(coords.length / 23) === 0
  );
}

async function fetchMapboxDrivingRoute(coords: [number, number][]): Promise<{
  geometry: [number, number][];
  distanceM: number;
  durationSecs: number;
}> {
  const token = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN;
  if (!token) throw new Error("Mapbox token missing");
  const sampled = sampleCoordsForMapboxDirections(coords);
  const coordStr = sampled.map(([lon, lat]) => `${lon},${lat}`).join(";");
  const url =
    `https://api.mapbox.com/directions/v5/mapbox/driving/${coordStr}` +
    `?access_token=${token}&geometries=geojson&overview=full`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Directions API ${res.status}`);
  const data = await res.json();
  const geometry = data.routes?.[0]?.geometry?.coordinates as [number, number][] | undefined;
  const distance = data.routes?.[0]?.distance as number | undefined;
  const duration = data.routes?.[0]?.duration as number | undefined;
  if (!geometry || geometry.length < 2) {
    throw new Error("No route found between these points");
  }
  return {
    geometry,
    distanceM: distance ?? 0,
    durationSecs: duration ?? 0,
  };
}

export default function BuilderWizard({
  onSave,
  onDrawRequest,
  onEditRequest,
  onEditDone,
  onPreviewRoute,
  onClearPreview,
  onCancel,
  drawGeometry,
  existingRoute,
  onTrainModeChange,
  seedStops,
  lockRouteType,
  customStations = [],
  onStartPinMode,
  onStopPinMode,
  onSaveStation,
  onOpenSavedStations,
}: BuilderWizardProps) {
  /** Fresh route with a locked type (from Gap Finder) — skip the type-picker step. */
  const typeLocked = !existingRoute && !!lockRouteType;
  const [step, setStep] = useState<Step>(
    existingRoute ? "review" : typeLocked ? "stops" : "type"
  );
  const [routeType, setRouteType] = useState<"bus" | "train">(
    existingRoute?.type ?? lockRouteType ?? "bus"
  );
  const [name, setName] = useState(existingRoute?.name ?? "");
  const [description, setDescription] = useState(existingRoute?.description ?? "");
  const [color, setColor] = useState(existingRoute?.color ?? CUSTOM_ROUTE_COLORS[0]);
  const [stops, setStops] = useState<CustomStop[]>(
    existingRoute?.stops ?? seedStops ?? []
  );
  const [stopQuery, setStopQuery] = useState("");
  const [stopResults, setStopResults] = useState<CustomStop[]>([]);
  const [searching, setSearching] = useState(false);
  // "banded" schedules behave like "frequency" inside the wizard
  const existingScheduleType = existingRoute?.schedule?.type;
  const [scheduleType, setScheduleType] = useState<"frequency" | "fixed" | "connection">(
    existingRoute?.schedule?.connection
      ? "connection"
      : existingScheduleType === "fixed"
        ? "fixed"
        : "frequency"
  );
  // A saved "banded" schedule is edited here in Frequency mode. Recover the
  // outbound and return controls from its bands.
  const savedSchedule = existingRoute?.schedule;
  const outboundSaved = savedSchedule?.type === "banded"
    ? readBandSettings(savedSchedule.weekday)
    : null;
  const returnSaved = savedSchedule?.type === "banded"
    ? readBandSettings(savedSchedule.returnWeekday)
    : null;

  const freqInit = savedSchedule?.frequency?.weekday?.interval ?? outboundSaved?.offPeak ?? 15;
  const startInit = savedSchedule?.frequency?.weekday?.start ?? outboundSaved?.start ?? "06:00";
  const endInit = savedSchedule?.frequency?.weekday?.end ?? outboundSaved?.end ?? "23:00";

  const [frequencyInterval, setFrequencyInterval] = useState(freqInit);
  const [serviceStart, setServiceStart] = useState(startInit);
  const [serviceEnd, setServiceEnd] = useState(endInit);

  // ── Peak-hours (produces a "banded" schedule on save) ────────────────────
  const [peakEnabled, setPeakEnabled] = useState((outboundSaved?.peak ?? null) !== null);
  const [peakInterval, setPeakInterval] = useState(outboundSaved?.peak ?? DEFAULT_PEAK_INTERVAL);

  const [fixedDepartures, setFixedDepartures] = useState<string[]>(
    existingRoute?.schedule?.fixedDepartures ?? []
  );
  const [newDeparture, setNewDeparture] = useState("");
  // Fixed-mode return direction
  const [returnEnabled, setReturnEnabled] = useState(
    (existingRoute?.schedule?.returnDepartures?.length ?? 0) > 0
  );
  const [returnDepartures, setReturnDepartures] = useState<string[]>(
    existingRoute?.schedule?.returnDepartures ?? []
  );
  const [newReturnDeparture, setNewReturnDeparture] = useState("");

  // ── Frequency-mode return direction: its own hours + frequency + peak ────
  const [twoWay, setTwoWay] = useState(
    savedSchedule && savedSchedule.type !== "fixed"
      ? savedSchedule.direction !== "one-way"
      : true // new routes run both ways by default
  );
  const [returnStart, setReturnStart] = useState(returnSaved?.start ?? startInit);
  const [returnEnd, setReturnEnd] = useState(returnSaved?.end ?? endInit);
  const [returnInterval, setReturnInterval] = useState(returnSaved?.offPeak ?? freqInit);
  const [returnPeakEnabled, setReturnPeakEnabled] = useState((returnSaved?.peak ?? null) !== null);
  const [returnPeakInterval, setReturnPeakInterval] = useState(returnSaved?.peak ?? DEFAULT_PEAK_INTERVAL);

  // Manual per-trip departure overrides from the timetable editor (HH:MM).
  // null = follow the frequency/peak settings; array = explicit times.
  const [manualOutbound, setManualOutbound] = useState<string[] | null>(
    savedSchedule?.type === "fixed" ? (savedSchedule.fixedDepartures ?? null) : null
  );
  const [manualReturn, setManualReturn] = useState<string[] | null>(
    savedSchedule?.type === "fixed" ? (savedSchedule.returnDepartures ?? null) : null
  );
  const [showTimetable, setShowTimetable] = useState(false);

  // ── Connection mode: derive departures from a feeder route ───────────────
  const savedConn = existingRoute?.schedule?.connection;
  const savedReturnConn = existingRoute?.schedule?.returnConnection;
  const [connGoRoutes, setConnGoRoutes] = useState<EnrichedRoute[]>([]);
  const [connRoutesLoading, setConnRoutesLoading] = useState(false);
  const [connQuery, setConnQuery] = useState("");
  const [connFeederId, setConnFeederId] = useState<string | null>(savedConn?.feederRouteId ?? null);
  const [connStopId, setConnStopId] = useState<string | null>(savedConn?.stopId ?? null);
  const [connHoldMins, setConnHoldMins] = useState(savedConn?.holdMins ?? 10);
  const [connReturnEnabled, setConnReturnEnabled] = useState(!!savedReturnConn);
  const [connBufferMins, setConnBufferMins] = useState(savedReturnConn?.bufferMins ?? savedConn?.bufferMins ?? 5);
  const [connResolving, setConnResolving] = useState(false);
  const [connError, setConnError] = useState<string | null>(null);
  // Directions of the feeder that actually serve the interchange stop.
  const [connDirs, setConnDirs] = useState<ConnDirection[]>([]);
  const [connDirId, setConnDirId] = useState<number | null>(savedConn?.feederDirectionId ?? null);

  function copyOutboundToReturn() {
    setReturnStart(serviceStart);
    setReturnEnd(serviceEnd);
    setReturnInterval(frequencyInterval);
    setReturnPeakEnabled(peakEnabled);
    setReturnPeakInterval(peakInterval);
  }

  // ── Route geometry state ──────────────────────────────────────────────────
  // For bus: computed from Directions API based on stops
  // For train: set from drawGeometry prop, then refined via edit
  const [routeGeometry, setRouteGeometry] = useState<[number, number][] | null>(
    existingRoute?.geometry ?? null
  );
  const [fetchingRoute, setFetchingRoute] = useState(false);
  const [routeDistanceKm, setRouteDistanceKm] = useState<number | null>(null);
  const [routeDurationSecs, setRouteDurationSecs] = useState<number | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routeWarnings, setRouteWarnings] = useState<string[]>([]);
  const [isEditing, setIsEditing] = useState(false);

  /** Rail + misc; bus stop-based fetch uses `lastBusStopDirectionsKeyRef` so edited geometry does not retrigger it. */
  const lastFetchKeyRef = useRef<string>("");
  /** Dedupes train drawGeometry → routeGeometry sync when the serialized line is unchanged. */
  const prevTrainDrawKeyRef = useRef<string>("");
  const lastBusStopDirectionsKeyRef = useRef<string>("");
  /** Latest line from Mapbox Draw (vertex edit). */
  const lastVertexEditCoordsRef = useRef<[number, number][] | null>(null);
  /** When true, finishing vertex edit re-runs driving directions through the edited handles. */
  const pendingSnapBusRouteAfterVertexEditRef = useRef(false);
  // Prevent re-seeding terminus stops if user clears them
  const stopsSeededRef = useRef(false);

  /** Bus: place a brand-new stop on the map (not from GTFS search). */
  const [placingBusStop, setPlacingBusStop] = useState(false);
  const [pendingBusStop, setPendingBusStop] = useState<{ lat: number; lon: number } | null>(null);
  const [pendingBusStopName, setPendingBusStopName] = useState("");
  const [savePlacedStopToLibrary, setSavePlacedStopToLibrary] = useState(false);

  // ── Train: place new station on map ──────────────────────────────────────
  const [placingTrainStation, setPlacingTrainStation] = useState(false);
  const [pendingTrainStation, setPendingTrainStation] = useState<{ lat: number; lon: number } | null>(null);
  const [pendingTrainStationName, setPendingTrainStationName] = useState("");
  const [saveTrainStationToLibrary, setSaveTrainStationToLibrary] = useState(true);
  // True when pin mode interrupted an active drawing session — resume after station placed/cancelled
  const resumeDrawAfterPinRef = useRef(false);

  // ── Snap drawn train geometry to actual rail network ─────────────────────
  const [isSnappingToRail, setIsSnappingToRail] = useState(false);
  const [snapRailError, setSnapRailError] = useState<string | null>(null);

  const snapGeometryToRail = useCallback(async (geometry: [number, number][]) => {
    if (geometry.length < 2) return;
    setIsSnappingToRail(true);
    setSnapRailError(null);
    try {
      // Use ~8 evenly-spaced waypoints from the drawn line as routing hints
      const step = Math.max(1, Math.floor((geometry.length - 1) / 7));
      const waypoints: [number, number][] = [];
      for (let i = 0; i < geometry.length; i += step) waypoints.push(geometry[i]);
      if (waypoints[waypoints.length - 1] !== geometry[geometry.length - 1]) {
        waypoints.push(geometry[geometry.length - 1]);
      }
      // drawGeometry is already [lon, lat] (Mapbox format) — same as the API's LngLat
      const res = await fetch("/api/rail/route", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ points: waypoints }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Rail routing failed");
      // API returns geometry as [lon, lat][] — same format the wizard stores
      const snapped: [number, number][] = data.geometry as [number, number][];
      setRouteGeometry(snapped);
      const km = geometryDistanceKm(snapped);
      setRouteDistanceKm(km);
      setRouteDurationSecs(data.travelSecs ?? (km != null ? estimateTrainTravelSecsForPathLengthMeters(km * 1000) : null));
      if (data.warnings?.length) setRouteWarnings(data.warnings);
    } catch (err) {
      setSnapRailError(err instanceof Error ? err.message : "Could not snap to rail network");
    } finally {
      setIsSnappingToRail(false);
    }
  }, []);

  function startPlaceTrainStationOnMap() {
    if (!onStartPinMode || isEditing || pendingTrainStation) return;
    // If the user is mid-draw (step=draw, no completed geometry yet), we need to
    // interrupt drawing. Map.tsx's startPinMode will stop MapboxDraw automatically.
    // Track this so we can restart drawing when they're done.
    resumeDrawAfterPinRef.current = step === "draw" && !routeGeometry;
    setPlacingTrainStation(true);
    onStartPinMode((lat, lon) => {
      setPendingTrainStation({ lat, lon });
      setPendingTrainStationName("");
      setSaveTrainStationToLibrary(true);
      onStopPinMode?.();
      setPlacingTrainStation(false);
    });
  }

  function cancelPlaceTrainStationOnMap() {
    setPlacingTrainStation(false);
    setPendingTrainStation(null);
    setPendingTrainStationName("");
    onStopPinMode?.();
    // Resume drawing if we interrupted it
    if (resumeDrawAfterPinRef.current) {
      resumeDrawAfterPinRef.current = false;
      onDrawRequest();
    }
  }

  function confirmPendingTrainStation() {
    if (!pendingTrainStation) return;
    const name = pendingTrainStationName.trim() || "New Station";
    const stop: CustomStop = {
      id: uuidv4(),
      name,
      lat: pendingTrainStation.lat,
      lon: pendingTrainStation.lon,
      sequence: stops.length + 1,
    };
    addStop(stop);
    if (saveTrainStationToLibrary && onSaveStation) {
      onSaveStation({
        name,
        lat: pendingTrainStation.lat,
        lon: pendingTrainStation.lon,
        type: "train",
        code: name.split(/\s+/).map((w: string) => w[0]).join("").slice(0, 4).toUpperCase(),
      });
    }
    setPendingTrainStation(null);
    setPendingTrainStationName("");
    // Resume drawing if we interrupted it
    if (resumeDrawAfterPinRef.current) {
      resumeDrawAfterPinRef.current = false;
      onDrawRequest();
    }
  }

  function busStopCodeFromName(name: string): string {
    const words = name.trim().split(/\s+/);
    if (words.length === 1) return name.slice(0, 4).toUpperCase();
    return words.map((w) => w[0]).join("").slice(0, 4).toUpperCase();
  }

  function startPlaceBusStopOnMap() {
    if (!onStartPinMode || isEditing || pendingBusStop) return;
    setPlacingBusStop(true);
    onStartPinMode((lat, lon) => {
      setPendingBusStop({ lat, lon });
      setPendingBusStopName("");
      setSavePlacedStopToLibrary(false);
      onStopPinMode?.();
      setPlacingBusStop(false);
    });
  }

  function cancelPlaceBusStopOnMap() {
    setPlacingBusStop(false);
    setPendingBusStop(null);
    setPendingBusStopName("");
    setSavePlacedStopToLibrary(false);
    onStopPinMode?.();
  }

  function confirmPendingBusStop() {
    if (!pendingBusStop) return;
    const name = pendingBusStopName.trim() || "Custom bus stop";
    const stop: CustomStop = {
      id: uuidv4(),
      name,
      lat: pendingBusStop.lat,
      lon: pendingBusStop.lon,
      sequence: stops.length + 1,
    };
    addStop(stop);
    if (savePlacedStopToLibrary && onSaveStation) {
      onSaveStation({
        name,
        lat: pendingBusStop.lat,
        lon: pendingBusStop.lon,
        type: "bus",
        code: busStopCodeFromName(name),
      });
    }
    setPendingBusStop(null);
    setPendingBusStopName("");
    setSavePlacedStopToLibrary(false);
  }

  // ── Notify parent when route type changes ────────────────────────────────
  useEffect(() => {
    onTrainModeChange?.(routeType === "train");
    return () => { onTrainModeChange?.(false); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeType]);

  // ── Train: geometry is your drawn line (or straight segments between stations if you never drew) ──
  useEffect(() => {
    if (routeType !== "train") return;

    const hasDraw = Boolean(drawGeometry && drawGeometry.length >= 2);
    if (!hasDraw) {
      prevTrainDrawKeyRef.current = "";
    }

    if (hasDraw && drawGeometry) {
      const drawKey = drawGeometry.map((p) => `${p[0]},${p[1]}`).join("|");
      if (drawKey !== prevTrainDrawKeyRef.current) {
        prevTrainDrawKeyRef.current = drawKey;
        setRouteGeometry(drawGeometry);
      }
      const km = geometryDistanceKm(drawGeometry);
      setRouteDistanceKm(km);
      setRouteDurationSecs(
        km != null ? estimateTrainTravelSecsForPathLengthMeters(km * 1000) : null
      );
      setRouteError(null);
      setRouteWarnings([]);
      lastFetchKeyRef.current = "";
      return;
    }

    if (stops.length < 2) {
      setRouteGeometry(null);
      setRouteDistanceKm(null);
      setRouteDurationSecs(null);
      setRouteError(null);
      setRouteWarnings([]);
      return;
    }

    const coords = stops.map((s) => [s.lon, s.lat] as [number, number]);
    const stopsKey = stops.map((s) => `${s.lon},${s.lat}`).join("|");
    if (stopsKey === lastFetchKeyRef.current) return;
    lastFetchKeyRef.current = stopsKey;

    setRouteGeometry(coords);
    const km = geometryDistanceKm(coords);
    setRouteDistanceKm(km);
    setRouteDurationSecs(
      km != null ? estimateTrainTravelSecsForPathLengthMeters(km * 1000) : null
    );
    setRouteError(null);
    setRouteWarnings([]);
  }, [drawGeometry, routeType, stops]);

  // ── Auto-fetch directions for bus when stops change ────────────────────────
  useEffect(() => {
    if (routeType !== "bus" || stops.length < 2) {
      if (routeType === "bus" && stops.length < 2) {
        setRouteGeometry(null);
        setRouteDistanceKm(null);
        setRouteDurationSecs(null);
        setRouteError(null);
        setRouteWarnings([]);
      }
      return;
    }

    const key = stops.map((s) => `${s.lon},${s.lat}`).join("|");
    if (key === lastBusStopDirectionsKeyRef.current) return;

    setFetchingRoute(true);
    setRouteError(null);

    const timer = setTimeout(async () => {
      try {
        const stopCoords = stops.map((s) => [s.lon, s.lat] as [number, number]);
        const { geometry, distanceM, durationSecs } = await fetchMapboxDrivingRoute(stopCoords);

        setRouteGeometry(geometry);
        setRouteDistanceKm(Math.round(distanceM / 100) / 10);
        setRouteDurationSecs(Math.round(durationSecs));
        setRouteWarnings([]);
        lastBusStopDirectionsKeyRef.current = key;
      } catch (err) {
        setRouteError(err instanceof Error ? err.message : "Route unavailable");
        setRouteGeometry(null);
        setRouteDistanceKm(null);
        setRouteDurationSecs(null);
        setRouteWarnings([]);
      } finally {
        setFetchingRoute(false);
      }
    }, 600);

    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stops, routeType]);

  // ── Auto-seed terminus stops when entering stops step for train ──────────
  useEffect(() => {
    if (
      step === "stops" &&
      routeType === "train" &&
      !stopsSeededRef.current &&
      stops.length === 0 &&
      routeGeometry && routeGeometry.length >= 2
    ) {
      stopsSeededRef.current = true;
      const first = routeGeometry[0];
      const last  = routeGeometry[routeGeometry.length - 1];
      setStops([
        { id: uuidv4(), name: "Terminal A", lat: first[1], lon: first[0], sequence: 1 },
        { id: uuidv4(), name: "Terminal B", lat: last[1],  lon: last[0],  sequence: 2 },
      ]);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // ── Sync route geometry to map preview ───────────────────────────────────
  useEffect(() => {
    if (routeGeometry && routeGeometry.length >= 2 && !isEditing) {
      onPreviewRoute(routeGeometry, color);
    } else if (!routeGeometry) {
      onClearPreview();
    }
  }, [routeGeometry, color, isEditing, onPreviewRoute, onClearPreview]);

  // ── Clear preview on unmount ──────────────────────────────────────────────
  useEffect(() => {
    return () => {
      onClearPreview();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Connection: load GO routes once when the mode is first used ──────────
  useEffect(() => {
    if (scheduleType !== "connection" || connGoRoutes.length > 0 || connRoutesLoading) return;
    setConnRoutesLoading(true);
    fetch("/api/routes")
      .then((r) => r.json())
      .then((data) => setConnGoRoutes(Array.isArray(data.routes) ? data.routes : data))
      .catch(() => setConnError("Could not load GO routes"))
      .finally(() => setConnRoutesLoading(false));
  }, [scheduleType, connGoRoutes.length, connRoutesLoading]);

  // ── Connection: default the interchange to this route's first stop ──────
  useEffect(() => {
    if (scheduleType === "connection" && !connStopId && stops.length > 0) {
      setConnStopId(stops[0].id);
    }
  }, [scheduleType, connStopId, stops]);

  // ── Connection: find which feeder directions serve the interchange stop ──
  const connFeeder = connGoRoutes.find((r) => r.route_id === connFeederId) ?? null;
  const connStop = stops.find((s) => s.id === connStopId) ?? null;
  useEffect(() => {
    if (scheduleType !== "connection" || !connFeeder || !connStop) {
      setConnDirs([]);
      return;
    }
    let cancelled = false;
    setConnResolving(true);
    setConnError(null);
    setConnDirs([]);

    // Representative next Monday / Saturday / Sunday for the feeder snapshot.
    const nextDow = (dow: number) => {
      const x = new Date();
      x.setDate(x.getDate() + ((dow - x.getDay() + 7) % 7 || 7));
      return x.toISOString().split("T")[0];
    };
    const dayDates: Record<ConnDay, string> = {
      weekday: nextDow(1),
      sat: nextDow(6),
      sun: nextDow(0),
    };
    const target = { name: connStop.name, lat: connStop.lat, lon: connStop.lon };
    const feederName = connFeeder.short_name;
    const stopLabel = connStop.name;

    (async () => {
      // Phase 1 — cheap stop-list lookup for every variant; keep the ones that
      // actually serve the interchange (by name or geo).
      const stopLists = await Promise.all(
        connFeeder.variants.map((v) =>
          fetch(`/api/variant-stops?variant_id=${encodeURIComponent(v.variant_id)}`)
            .then((r) => r.json())
            .then((data) =>
              ((data.stops ?? []) as { stop_id: string; stop_name: string; stop_lat: number; stop_lon: number }[])
                .map((s) => ({ stopId: s.stop_id, stopName: s.stop_name, lat: s.stop_lat, lon: s.stop_lon })),
            )
            .catch(() => [] as FeederStop[])
            .then((feederStops) => ({ v, match: matchFeederStop(feederStops, target) })),
        ),
      );
      if (cancelled) return;

      const serving = stopLists.filter((x) => x.match);
      if (serving.length === 0) {
        setConnDirs([]);
        setConnError(`${feederName} doesn't stop at ${stopLabel}.`);
        setConnResolving(false);
        return;
      }

      // One variant per direction — the full-line run (most stops, then most trips).
      const byDir = new Map<number, (typeof serving)[number]>();
      for (const x of serving) {
        const cur = byDir.get(x.v.direction_id);
        if (!cur || x.v.trip_count > cur.v.trip_count) byDir.set(x.v.direction_id, x);
      }
      const winners = [...byDir.values()];

      // Phase 2 — real times for the winning variant per direction, per day.
      const withTimes = await Promise.all(
        winners.map(async ({ v, match }) => {
          const perDay = await Promise.all(
            CONN_DAYS.map((day) =>
              fetch(`/api/variant-schedule?variant_id=${encodeURIComponent(v.variant_id)}&date=${dayDates[day]}`)
                .then((r) => r.json())
                .then((data) => ({ day, trips: (data.trips ?? []) as FeederTrip[] }))
                .catch(() => ({ day, trips: [] as FeederTrip[] })),
            ),
          );
          return { v, match: match!, perDay };
        }),
      );
      if (cancelled) return;

      const dirs: ConnDirection[] = [];
      for (const { v, match, perDay } of withTimes) {
        const times = { weekday: [] as number[], sat: [] as number[], sun: [] as number[] };
        let terminal = v.label;
        for (const { day, trips } of perDay) {
          if (trips.length === 0) continue;
          times[day] = feederTimesAtStop(trips, match.stopId);
          const sample = trips.reduce((a, b) => (b.stops.length > a.stops.length ? b : a), trips[0]);
          terminal = sample?.stops[sample.stops.length - 1]?.stopName ?? terminal;
        }
        if (times.weekday.length + times.sat.length + times.sun.length === 0) continue;
        dirs.push({
          dirId: v.direction_id,
          variantId: v.variant_id,
          label: `Towards ${cleanStopName(terminal)}`,
          feederStopId: match.stopId,
          feederStopName: match.stopName,
          times,
        });
      }
      dirs.sort((a, b) => a.dirId - b.dirId);
      setConnDirs(dirs);
      if (dirs.length === 0) {
        setConnError(`${feederName} has no weekday trips through ${stopLabel}.`);
      } else if (connDirId == null || !dirs.some((x) => x.dirId === connDirId)) {
        setConnDirId(dirs[0].dirId);
      }
      setConnResolving(false);
    })().catch(() => {
      if (!cancelled) {
        setConnError("Could not load the feeder schedule");
        setConnResolving(false);
      }
    });

    return () => { cancelled = true; };
  // connDirId intentionally omitted — selecting a direction shouldn't refetch
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scheduleType, connFeeder, connStop]);

  // ── Resolve the selected direction's feeder times → trips (pure) ────────
  const connSelectedDir = connDirs.find((x) => x.dirId === connDirId) ?? connDirs[0] ?? null;
  const connInterchangeIdx = connStop ? stops.findIndex((s) => s.id === connStop.id) : -1;
  const connOffsets = stopOffsetsSec(stops, routeDurationSecs ?? 0);
  const connInterchangeOffset = connInterchangeIdx >= 0 ? connOffsets[connInterchangeIdx] : 0;
  const connDur = routeDurationSecs ?? 0;

  function connTripsFromResolved(rows: ResolvedTrip[], dir: "outbound" | "return"): CustomTimetableTrip[] {
    const ordered = dir === "return" ? [...stops].reverse() : stops;
    const first = ordered[0];
    if (!first) return [];
    return rows.map((r, i) => {
      const stopTimes = [
        { stopId: first.id, stopName: first.name, arrivalSec: Math.round(r.firstStopSec) },
      ];
      if (connStop && connStop.id !== first.id) {
        stopTimes.push({ stopId: connStop.id, stopName: connStop.name, arrivalSec: Math.round(r.interchangeSec) });
      }
      return {
        id: `conn-${dir}-${i}-${secToHHMM(r.firstStopSec)}`,
        departureSec: Math.round(r.firstStopSec),
        stopTimes,
      };
    });
  }

  const connResolved = connSelectedDir
    ? CONN_DAYS.reduce((acc, day) => {
        acc[day] = {
          out: resolveOutbound(connSelectedDir.times[day], connHoldMins, connInterchangeOffset),
          ret: connReturnEnabled
            ? resolveReturn(connSelectedDir.times[day], connDur, connBufferMins, connInterchangeOffset)
            : { trips: [], missed: 0 },
        };
        return acc;
      }, {} as Record<ConnDay, { out: ResolvedConn; ret: ResolvedConn }>)
    : null;

  const connOutCount = connResolved?.weekday.out.trips.length ?? 0;
  const connReturnCount = connResolved?.weekday.ret.trips.length ?? 0;
  const connMissedReturns = connResolved
    ? CONN_DAYS.reduce((n, d) => n + connResolved[d].ret.missed, 0)
    : 0;
  const connWeekendMissing =
    connSelectedDir != null &&
    (connSelectedDir.times.sat.length === 0 || connSelectedDir.times.sun.length === 0);

  // ── Edit handlers ─────────────────────────────────────────────────────────
  function handleEditRequest() {
    if (!routeGeometry) return;
    pendingSnapBusRouteAfterVertexEditRef.current =
      routeType === "bus" && stops.length >= 2;
    setIsEditing(true);
    onEditRequest(routeGeometry, (newCoords) => {
      lastVertexEditCoordsRef.current = newCoords;
      setRouteGeometry(newCoords);
      if (routeType === "train" && newCoords.length >= 2) {
        const km = geometryDistanceKm(newCoords);
        setRouteDistanceKm(km);
        setRouteDurationSecs(
          km != null ? estimateTrainTravelSecsForPathLengthMeters(km * 1000) : null
        );
      }
    });
  }

  function handleEditDone() {
    const snapBusRoadsAfterEdit = pendingSnapBusRouteAfterVertexEditRef.current;
    pendingSnapBusRouteAfterVertexEditRef.current = false;

    setIsEditing(false);
    onEditDone();

    const waypointLine = lastVertexEditCoordsRef.current;
    if (
      routeType === "bus" &&
      snapBusRoadsAfterEdit &&
      stops.length >= 2 &&
      waypointLine &&
      waypointLine.length >= 2
    ) {
      void (async () => {
        setFetchingRoute(true);
        setRouteError(null);
        try {
          const { geometry, distanceM, durationSecs } =
            await fetchMapboxDrivingRoute(waypointLine);
          lastVertexEditCoordsRef.current = geometry;
          setRouteGeometry(geometry);
          setRouteDistanceKm(Math.round(distanceM / 100) / 10);
          setRouteDurationSecs(Math.round(durationSecs));
          setRouteWarnings([]);
        } catch (err) {
          setRouteError(err instanceof Error ? err.message : "Could not remap to roads");
        } finally {
          setFetchingRoute(false);
        }
      })();
    }
  }

  // ── Stop search (GTFS + custom stations) ────────────────────────────────
  const searchStops = useCallback(async (q: string) => {
    if (q.length < 2) { setStopResults([]); return; }
    const lq = q.toLowerCase();

    // Immediately show matching custom stations (no latency)
    const stationMatches: CustomStop[] = customStations
      .filter((s) => s.name.toLowerCase().includes(lq))
      .map((s, i) => ({
        id: `station:${s.id}`,
        name: s.name,
        lat: s.lat,
        lon: s.lon,
        sequence: stops.length + 1 + i,
      }));

    if (stationMatches.length > 0) setStopResults(stationMatches);

    setSearching(true);
    try {
      const res = await fetch(`/api/stops?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      const gtfsStops: CustomStop[] = (data.stops ?? []).map((s: { stop_id: string; stop_name: string; lat: number; lon: number }, i: number) => ({
        id: s.stop_id,
        name: s.stop_name,
        lat: s.lat,
        lon: s.lon,
        sequence: stops.length + 1 + i,
      }));
      // Merge: custom stations first, then GTFS (dedup by name)
      const seen = new Set(stationMatches.map((s) => s.name.toLowerCase()));
      setStopResults([
        ...stationMatches,
        ...gtfsStops.filter((s) => !seen.has(s.name.toLowerCase())),
      ]);
    } catch {
      setStopResults(stationMatches);
    } finally {
      setSearching(false);
    }
  }, [stops.length, customStations]);

  function addStop(s: CustomStop) {
    setStops((prev) => {
      const k = bestInsertIndex(prev, s);
      const next = [...prev];
      next.splice(k, 0, { ...s, sequence: k + 1 });
      return next.map((x, i) => ({ ...x, sequence: i + 1 }));
    });
    setStopQuery("");
    setStopResults([]);
    lastFetchKeyRef.current = "";
    lastBusStopDirectionsKeyRef.current = "";
  }

  function removeStop(id: string) {
    setStops((prev) =>
      prev.filter((s) => s.id !== id).map((s, i) => ({ ...s, sequence: i + 1 }))
    );
    lastFetchKeyRef.current = "";
    lastBusStopDirectionsKeyRef.current = "";
  }

  function reorderStops(from: number, to: number) {
    setStops((prev) => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next.map((s, i) => ({ ...s, sequence: i + 1 }));
    });
    lastFetchKeyRef.current = "";
    lastBusStopDirectionsKeyRef.current = "";
  }

  function buildSchedule(): CustomSchedule {
    if (scheduleType === "fixed") {
      return {
        type: "fixed",
        fixedDepartures,
        ...(returnEnabled && returnDepartures.length > 0 ? { returnDepartures } : {}),
        direction: returnEnabled ? "two-way" : "one-way",
      };
    }

    if (scheduleType === "connection" && connFeeder && connStop && connSelectedDir && connResolved) {
      const now = new Date().toISOString();
      const base: RouteConnection = {
        feederRouteId: connFeeder.route_id,
        feederRouteShortName: connFeeder.short_name,
        feederRouteLongName: connFeeder.long_name,
        feederVariantId: connSelectedDir.variantId,
        feederDirectionId: connSelectedDir.dirId,
        feederIsRail: connFeeder.is_rail,
        stopId: connStop.id,
        stopName: connStop.name,
        feederStopId: connSelectedDir.feederStopId,
        holdMins: connHoldMins,
        generatedAt: now,
        resolvedCount: connOutCount,
      };
      const twoWayConn = connReturnEnabled && connReturnCount > 0;
      const dayKey: Record<ConnDay, "weekday" | "saturday" | "sunday"> = {
        weekday: "weekday", sat: "saturday", sun: "sunday",
      };
      const timetableByDay: NonNullable<CustomSchedule["timetableByDay"]> = {};
      for (const day of CONN_DAYS) {
        const outTrips = connTripsFromResolved(connResolved[day].out.trips, "outbound");
        if (outTrips.length === 0) continue;
        timetableByDay[dayKey[day]] = {
          outbound: outTrips,
          ...(twoWayConn
            ? { return: connTripsFromResolved(connResolved[day].ret.trips, "return") }
            : {}),
        };
      }
      return {
        type: "timetable",
        timetableByDay,
        connection: base,
        ...(twoWayConn
          ? { returnConnection: { ...base, bufferMins: connBufferMins, resolvedCount: connReturnCount } }
          : {}),
        direction: twoWayConn ? "two-way" : "one-way",
      };
    }
    const outboundCfg: DirectionConfig = {
      start: serviceStart,
      end: serviceEnd,
      offPeakInterval: frequencyInterval,
      peakEnabled,
      peakInterval,
    };
    const returnCfg: DirectionConfig = {
      start: returnStart,
      end: returnEnd,
      offPeakInterval: returnInterval,
      peakEnabled: returnPeakEnabled,
      peakInterval: returnPeakInterval,
    };

    // Manual per-trip edits from the timetable editor → explicit fixed schedule.
    if (manualOutbound?.length || manualReturn?.length) {
      const outList = manualOutbound?.length
        ? [...manualOutbound].sort()
        : weekdayDepartures(outboundCfg).map((d) => secToHHMM(d.sec));
      const retList = manualReturn?.length
        ? [...manualReturn].sort()
        : weekdayDepartures(returnCfg).map((d) => secToHHMM(d.sec));
      return {
        type: "fixed",
        fixedDepartures: outList,
        ...(twoWay ? { returnDepartures: retList } : {}),
        direction: twoWay ? "two-way" : "one-way",
      };
    }

    const outbound = buildDirectionBands(outboundCfg);
    const ret = buildDirectionBands(returnCfg);

    return {
      type: "banded",
      weekday: { active: true, bands: outbound.weekday },
      saturday: { active: true, bands: outbound.weekend },
      sunday: { active: true, bands: outbound.weekend },
      ...(twoWay
        ? {
            returnWeekday: { active: true, bands: ret.weekday },
            returnSaturday: { active: true, bands: ret.weekend },
            returnSunday: { active: true, bands: ret.weekend },
          }
        : {}),
      direction: twoWay ? "two-way" : "one-way",
    };
  }

  function handleSave() {
    const route: CustomRoute = {
      id: existingRoute?.id ?? uuidv4(),
      name: name.trim() || `${routeType === "train" ? "Train" : "Bus"} Route`,
      color,
      type: routeType,
      description: description || undefined,
      stops,
      geometry: routeGeometry ?? drawGeometry,
      schedule: buildSchedule(),
      createdAt: existingRoute?.createdAt ?? new Date().toISOString(),
    };
    onSave(route);
  }

  function handleCancel() {
    pendingSnapBusRouteAfterVertexEditRef.current = false;
    if (isEditing) onEditDone();
    onClearPreview();
    onCancel();
  }

  const allSteps: Step[] = routeType === "train"
    ? ["type", "draw", "stops", "schedule", "review"]
    : ["type", "stops", "schedule", "review"];
  const steps: Step[] = typeLocked
    ? allSteps.filter((s) => s !== "type")
    : allSteps;
  const stepIndex = steps.indexOf(step);

  // ── Step renderer ────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col h-full">
      <ScheduleTimetableModal
        open={showTimetable && scheduleType === "frequency"}
        onClose={() => setShowTimetable(false)}
        stops={stops}
        durationSec={routeDurationSecs}
        twoWay={twoWay}
        outbound={{
          start: serviceStart,
          end: serviceEnd,
          offPeakInterval: frequencyInterval,
          peakEnabled,
          peakInterval,
        }}
        ret={{
          start: returnStart,
          end: returnEnd,
          offPeakInterval: returnInterval,
          peakEnabled: returnPeakEnabled,
          peakInterval: returnPeakInterval,
        }}
        manualOutbound={manualOutbound}
        manualReturn={manualReturn}
        setManualOutbound={setManualOutbound}
        setManualReturn={setManualReturn}
      />
      {/* Header */}
      <div className="px-4 pt-4 pb-3 border-b border-[var(--landing-border)] flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-[family-name:var(--font-hanken)] font-medium text-[var(--landing-ink)] text-base">Design a route</h2>
          <p className="text-xs text-[var(--landing-faint)] mt-0.5">
            <span className="font-[family-name:var(--landing-mono)] uppercase tracking-[0.08em]">Step {stepIndex + 1} / {steps.length}</span> · {STEP_TITLES[step]}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {onOpenSavedStations && (
            <button
              type="button"
              onClick={onOpenSavedStations}
              className="text-xs font-medium text-[var(--landing-muted)] underline-offset-2 hover:text-[var(--landing-ink)] hover:underline"
            >
              Saved stations
            </button>
          )}
          <button type="button" aria-label="Close route design" onClick={handleCancel} className="text-[var(--landing-faint)] hover:text-[var(--landing-ink)] transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Progress bar */}
      <div className="h-1 bg-[var(--landing-wash)]">
        <div
          className="h-full bg-[var(--landing-accent)] transition-all duration-300"
          style={{ width: `${((stepIndex + 1) / steps.length) * 100}%` }}
        />
      </div>

      {/* Step content */}
      <div className="flex-1 overflow-y-auto px-4 py-4">

        {/* ── Step 1: Route type ──────────────────────────────────────────── */}
        {step === "type" && (
          <div className="flex flex-col gap-3">
            <p className="font-[family-name:var(--landing-mono)] text-[0.6875rem] font-medium uppercase tracking-[0.1em] text-[var(--landing-faint)] mb-1">Route type</p>
            {ROUTE_TYPE_OPTIONS.map(({ type, icon: Icon, label, description: desc, color: c, iconColor }) => (
              <button
                key={type}
                className={`w-full flex items-center gap-3 rounded-none border p-4 text-left transition-all ${
                  routeType === type
                    ? `${c} border-current`
                    : "border-[var(--landing-border)] bg-[var(--landing-elevated)] hover:border-[var(--landing-border-2)]"
                }`}
                onClick={() => {
                  setRouteType(type);
                  if (type === "train") {
                    setStep("draw");
                    onDrawRequest();
                  } else {
                    setStep("stops");
                  }
                }}
              >
                <div className={`w-10 h-10 rounded-none ${c} flex items-center justify-center`}>
                  <Icon className={`w-5 h-5 ${iconColor}`} />
                </div>
                <div>
                  <p className="font-[family-name:var(--font-hanken)] font-medium text-[var(--landing-ink)]">{label}</p>
                  <p className="text-[13px] text-[var(--landing-muted)] mt-0.5">{desc}</p>
                </div>
                <ArrowRight className="ml-auto w-4 h-4 text-[var(--landing-faint)]" />
              </button>
            ))}
          </div>
        )}

        {/* ── Step 2 (train only): draw path ─────────────────────── */}
        {step === "draw" && (
          <div className="flex flex-col gap-4">
            <div className="rounded-none border border-[var(--landing-border)] bg-[var(--landing-wash)] px-4 py-3.5 flex items-start gap-3">
              <div className="w-8 h-8 rounded-none bg-[var(--landing-wash)] flex items-center justify-center flex-shrink-0 mt-0.5">
                <Train className="w-4 h-4 text-[var(--landing-accent)]" />
              </div>
              <div>
                <p className="font-[family-name:var(--font-hanken)] text-sm font-medium text-[var(--landing-ink)]">Draw your line</p>
                <p className="text-xs text-[var(--landing-muted)] mt-0.5">
                  Click to place points. Double-click or Enter to finish.
                </p>
              </div>
            </div>

            {!routeGeometry && (
              <button
                className="flex items-center gap-2 text-sm text-[var(--landing-accent)] font-medium py-3 px-4 rounded-none border border-dashed border-[var(--landing-border-2)] bg-[var(--landing-wash)] hover:bg-[var(--landing-wash)] transition-colors"
                onClick={onDrawRequest}
              >
                <Pencil className="w-4 h-4" />
                Draw on map
                
              </button>
            )}

            {routeGeometry && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2 text-xs text-[var(--landing-accent)] bg-[var(--landing-wash)] rounded-none px-3 py-2.5">
                  <Check className="w-3.5 h-3.5 flex-shrink-0" />
                  {routeDurationSecs
                    ? `Your line · ~${Math.round(routeDurationSecs / 60)} min${routeDistanceKm ? ` · ${routeDistanceKm} km` : ""}`
                    : `${routeGeometry.length} points on the map`}
                </div>

                {routeWarnings.length > 0 && (
                  <div className="text-xs text-[var(--landing-amber)] bg-[color-mix(in_oklab,var(--landing-amber)_10%,transparent)] border border-[color-mix(in_oklab,var(--landing-amber)_22%,transparent)] rounded-none px-3 py-2.5">
                    {routeWarnings[0]}
                  </div>
                )}

                {isEditing ? (
                  <div className="flex items-center gap-2 bg-[color-mix(in_oklab,var(--landing-amber)_10%,transparent)] border border-[color-mix(in_oklab,var(--landing-amber)_28%,transparent)] rounded-none px-3 py-2.5">
                    <Move className="w-3.5 h-3.5 text-[var(--landing-amber)] flex-shrink-0" />
                    <span className="text-xs text-[var(--landing-amber)] font-medium flex-1">Drag points to adjust the line</span>
                    <button
                      onClick={handleEditDone}
                      className="text-xs font-semibold text-[var(--landing-accent)] hover:underline whitespace-nowrap"
                    >
                      Done ✓
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    <div className="flex gap-2">
                      <button
                        className="flex-1 flex items-center justify-center gap-1.5 text-sm font-medium py-2 px-3 rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-elevated)] hover:bg-[var(--landing-wash)] transition-colors"
                        onClick={handleEditRequest}
                      >
                        <Move className="w-3.5 h-3.5 text-[var(--landing-faint)]" />
                        Edit shape
                      </button>
                      <button
                        className="flex items-center justify-center gap-1.5 text-sm text-[var(--landing-muted)] py-2 px-3 rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-elevated)] hover:bg-[var(--landing-wash)] transition-colors"
                        onClick={() => { setRouteGeometry(null); setSnapRailError(null); onDrawRequest(); }}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Redraw
                      </button>
                    </div>

                    {/* ── Snap to rail ─────────────────────────────────────── */}
                    <button
                      className="flex items-center justify-center gap-2 text-sm font-medium py-2 px-3 rounded-none border border-dashed border-[color-mix(in_oklab,var(--landing-accent)_45%,transparent)] bg-[var(--landing-wash)] hover:bg-[var(--landing-wash)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      disabled={isSnappingToRail}
                      onClick={() => routeGeometry && snapGeometryToRail(routeGeometry)}
                    >
                      {isSnappingToRail ? (
                        <Loader2 className="w-3.5 h-3.5 text-[var(--landing-accent)] animate-spin" />
                      ) : (
                        <Train className="w-3.5 h-3.5 text-[var(--landing-accent)]" />
                      )}
                      <span className="text-[var(--landing-accent)]">
                        {isSnappingToRail ? "Snapping to rail…" : "Snap to existing rail track"}
                      </span>
                    </button>

                    {snapRailError && (
                      <p className="text-xs text-[var(--landing-red)] bg-[color-mix(in_oklab,var(--landing-red)_10%,transparent)] border border-[color-mix(in_oklab,var(--landing-red)_24%,transparent)] rounded-none px-3 py-2">
                        {snapRailError}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ── Station picker (draw step) ──────────────────────────────── */}
            <div className="border-t border-[var(--landing-border)] pt-4 flex flex-col gap-2">
              <p className="text-xs font-medium text-[var(--landing-muted)]">Add stations along your line</p>

              {!pendingTrainStation && (
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Input
                      placeholder="Search GO stations…"
                      value={stopQuery}
                      onChange={(e) => { setStopQuery(e.target.value); searchStops(e.target.value); }}
                      className="rounded-none h-9 text-sm pr-7"
                      disabled={placingTrainStation}
                    />
                    {searching && (
                      <div className="absolute right-3 top-1/2 -translate-y-1/2 w-3 h-3 border-2 border-[var(--landing-border-2)] border-t-transparent rounded-none animate-spin" />
                    )}
                  </div>
                  {onStartPinMode && (
                    <button
                      onClick={placingTrainStation ? cancelPlaceTrainStationOnMap : startPlaceTrainStationOnMap}
                      title={placingTrainStation ? "Cancel" : "Place new station on map"}
                      className={`flex-shrink-0 flex items-center gap-1 rounded-none px-3 text-xs font-medium border transition-colors ${
                        placingTrainStation
                          ? "bg-[color-mix(in_oklab,var(--landing-amber)_10%,transparent)] border-[color-mix(in_oklab,var(--landing-amber)_28%,transparent)] text-[var(--landing-amber)]"
                          : "bg-[var(--landing-elevated)] border-[var(--landing-border-2)] text-[var(--landing-muted)] hover:border-[var(--landing-ink)]"
                      }`}
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      {placingTrainStation ? "Cancel" : "New"}
                    </button>
                  )}
                </div>
              )}

              {placingTrainStation && !pendingTrainStation && (
                <div className="rounded-none border border-[color-mix(in_oklab,var(--landing-amber)_28%,transparent)] bg-[color-mix(in_oklab,var(--landing-amber)_10%,transparent)] px-3 py-2.5 text-xs text-[var(--landing-amber)]">
                  <p className="font-medium">Click anywhere on the map to place the station</p>
                </div>
              )}

              {pendingTrainStation && (
                <div className="rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-wash)] p-3 flex flex-col gap-2">
                  <p className="text-xs font-semibold text-[var(--landing-accent)] flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 flex-shrink-0" />
                    {pendingTrainStation.lat.toFixed(4)}, {pendingTrainStation.lon.toFixed(4)}
                  </p>
                  <input
                    autoFocus
                    type="text"
                    placeholder="Station name"
                    value={pendingTrainStationName}
                    onChange={(e) => setPendingTrainStationName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") confirmPendingTrainStation(); }}
                    className="w-full rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-elevated)] px-2.5 py-2 text-sm text-[var(--landing-ink)] outline-none focus:ring-2 focus:ring-[var(--landing-accent)]/30"
                  />
                  <label className="flex items-center gap-2 text-xs text-[var(--landing-muted)] cursor-pointer">
                    <input type="checkbox" checked={saveTrainStationToLibrary} onChange={(e) => setSaveTrainStationToLibrary(e.target.checked)} className="rounded-none" />
                    Save to station library
                  </label>
                  <div className="flex gap-2">
                    <button onClick={cancelPlaceTrainStationOnMap} className="flex-1 rounded-none border border-[var(--landing-border-2)] py-1.5 text-xs font-medium text-[var(--landing-muted)] hover:bg-[var(--landing-wash)]">Cancel</button>
                    <button onClick={confirmPendingTrainStation} className="flex-1 rounded-none bg-[var(--landing-accent)] py-1.5 text-xs font-medium text-white hover:opacity-90">Add to route</button>
                  </div>
                </div>
              )}

              {stopResults.length > 0 && !pendingTrainStation && (
                <div className="rounded-none border border-[var(--landing-border)] bg-[var(--landing-elevated)] overflow-hidden">
                  {stopResults.map((s) => {
                    const isCustom = s.id.startsWith("station:");
                    return (
                      <button
                        key={s.id}
                        className="w-full flex items-center gap-2 px-3 py-2.5 text-sm hover:bg-[var(--landing-wash)] text-left border-b border-[var(--landing-border)] last:border-0"
                        onClick={() => addStop(s)}
                      >
                        {isCustom
                          ? <Train className="w-4 h-4 text-[var(--landing-accent)] flex-shrink-0" />
                          : <MapPin className="w-4 h-4 text-[var(--landing-faint)] flex-shrink-0" />}
                        <span className="flex-1 truncate">{s.name}</span>
                        {isCustom && <span className="text-[10px] text-[var(--landing-accent)] bg-[var(--landing-wash)] rounded-none px-1.5 py-0.5 font-medium">saved</span>}
                        <Plus className="w-4 h-4 text-[var(--landing-faint)] flex-shrink-0" />
                      </button>
                    );
                  })}
                </div>
              )}

              {stops.length > 0 && (
                <div className="flex flex-col gap-1 pt-1">
                  <p className="text-xs text-[var(--landing-faint)]">{stops.length} station{stops.length !== 1 ? "s" : ""} added</p>
                  {stops.map((s, i) => (
                    <div key={s.id} className="flex items-center gap-2 px-2 py-1.5 rounded-none bg-[var(--landing-elevated)] border border-[var(--landing-border)]">
                      <div className="w-4 h-4 rounded-none flex items-center justify-center text-white text-[9px] font-semibold flex-shrink-0" style={{ backgroundColor: color }}>{i + 1}</div>
                      <span className="text-xs text-[var(--landing-ink)] flex-1 truncate">{s.name}</span>
                      <button onClick={() => removeStop(s.id)} className="text-[var(--landing-faint)] hover:text-[var(--landing-red)] transition-colors"><X className="w-3 h-3" /></button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <p className="text-xs text-[var(--landing-faint)] text-center">
              Travel time is estimated from line length (not real-world timetables). Use Edit to reshape anytime.
            </p>
          </div>
        )}

        {/* ── Stops ──────────────────────────────────────────────────────── */}
        {step === "stops" && (
          <div className="flex flex-col gap-3">
            {/* ── Bus: search stops + auto-route ──────────────────────────── */}
            {routeType === "bus" && (
              <>
                <p className="text-sm text-[var(--landing-muted)]">
                  Add at least two stops. We’ll draw the route along roads as you go.
                </p>

                {/* Stop search + map placement */}
                <div className="flex flex-col gap-2">
                  <div className="flex gap-2 items-stretch">
                    <div className="relative flex-1 min-w-0">
                      <Input
                        placeholder="Search stops…"
                        value={stopQuery}
                        onChange={(e) => {
                          setStopQuery(e.target.value);
                          searchStops(e.target.value);
                        }}
                        className="rounded-none h-10 pr-8"
                        disabled={isEditing || !!pendingBusStop || placingBusStop}
                      />
                      {searching && (
                        <div className="absolute right-3 top-1/2 -translate-y-1/2 w-3 h-3 border-2 border-[var(--landing-border-2)] border-t-transparent rounded-none animate-spin" />
                      )}
                    </div>
                    {onStartPinMode && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-10 shrink-0 rounded-none gap-1.5 px-3 border-[var(--landing-border-2)]"
                        onClick={startPlaceBusStopOnMap}
                        disabled={isEditing || !!pendingBusStop || placingBusStop}
                        title="Place a new stop on the map"
                      >
                        <Crosshair className="w-4 h-4" />
                        <span className="hidden sm:inline text-xs font-medium">Place on map</span>
                      </Button>
                    )}
                  </div>

                  {placingBusStop && (
                    <div className="flex items-center justify-between gap-2 rounded-none border border-[color-mix(in_oklab,var(--landing-amber)_28%,transparent)] bg-[color-mix(in_oklab,var(--landing-amber)_10%,transparent)]/90 px-3 py-2 text-xs text-[var(--landing-amber)]">
                      <span>Click the map to place this stop.</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs text-[var(--landing-amber)] hover:bg-[color-mix(in_oklab,var(--landing-amber)_16%,transparent)]"
                        onClick={cancelPlaceBusStopOnMap}
                      >
                        Cancel
                      </Button>
                    </div>
                  )}

                  {pendingBusStop && (
                    <div className="rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-wash)]/80 p-3 flex flex-col gap-2">
                      <p className="text-xs font-medium text-[var(--landing-ink)]">
                        New stop · {pendingBusStop.lat.toFixed(5)}, {pendingBusStop.lon.toFixed(5)}
                      </p>
                      <Input
                        placeholder="Stop name"
                        value={pendingBusStopName}
                        onChange={(e) => setPendingBusStopName(e.target.value)}
                        className="rounded-none h-9 bg-[var(--landing-elevated)]"
                        autoFocus
                      />
                      {onSaveStation && (
                        <label className="flex items-center gap-2 text-xs text-[var(--landing-muted)] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            className="rounded-none border-[var(--landing-border-2)]"
                            checked={savePlacedStopToLibrary}
                            onChange={(e) => setSavePlacedStopToLibrary(e.target.checked)}
                          />
                          Also save to Stations (reuse later)
                        </label>
                      )}
                      <div className="flex gap-2 pt-0.5">
                        <Button
                          type="button"
                          size="sm"
                          className="rounded-none h-8 bg-[var(--landing-accent)] hover:opacity-90 text-white"
                          onClick={confirmPendingBusStop}
                        >
                          Add to route
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="rounded-none h-8"
                          onClick={cancelPlaceBusStopOnMap}
                        >
                          Discard
                        </Button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Search results */}
                {stopResults.length > 0 && (
                  <div className="rounded-none border border-[var(--landing-border)] bg-[var(--landing-elevated)] overflow-hidden">
                    {stopResults.map((s) => (
                      <button
                        key={s.id}
                        className="w-full flex items-center gap-2 px-3 py-2.5 text-sm hover:bg-[var(--landing-wash)] text-left border-b border-[var(--landing-border)] last:border-0"
                        onClick={() => addStop(s)}
                      >
                        <MapPin className="w-4 h-4 text-[var(--landing-faint)] flex-shrink-0" />
                        {s.name}
                        <Plus className="ml-auto w-4 h-4 text-[var(--landing-faint)]" />
                      </button>
                    ))}
                  </div>
                )}

                {/* Stop list */}
                {stops.length === 0 ? (
                  <div className="flex flex-col items-center py-8 text-[var(--landing-faint)]">
                    <MapPin className="w-8 h-8 mb-2 opacity-40" />
                    <p className="text-sm font-medium">No stops added yet</p>
                    <p className="text-xs mt-1 text-center max-w-[220px]">
                      Search above or use Place on map to add stops
                    </p>
                  </div>
                ) : (
                  <StopList
                    stops={stops}
                    color={color}
                    noun="stops"
                    disabled={isEditing}
                    onReorder={reorderStops}
                    onRemove={removeStop}
                  />
                )}

                {/* Route status + adjust button */}
                {stops.length >= 2 && (
                  <div className="flex flex-col gap-2 pt-1">
                    {fetchingRoute ? (
                      <div className="flex items-center gap-2 text-xs text-[var(--landing-muted)] bg-[var(--landing-wash)] rounded-none px-3 py-2.5">
                        <Loader2 className="w-3.5 h-3.5 animate-spin flex-shrink-0" />
                        Calculating route along roads…
                      </div>
                    ) : routeError ? (
                      <div className="flex items-center gap-2 text-xs text-[var(--landing-red)] bg-[color-mix(in_oklab,var(--landing-red)_10%,transparent)] rounded-none px-3 py-2.5">
                        <X className="w-3.5 h-3.5 flex-shrink-0" />
                        {routeError}
                      </div>
                    ) : routeGeometry ? (
                      <>
                        <div className="flex items-center gap-2 text-xs text-[var(--landing-accent)] bg-[var(--landing-wash)] rounded-none px-3 py-2.5">
                          <Navigation className="w-3.5 h-3.5 flex-shrink-0" />
                          Route calculated
                          {routeDistanceKm ? ` · ${routeDistanceKm} km` : ""}
                        </div>

                        {isEditing ? (
                          /* Active editing banner */
                          <div className="flex items-center gap-2 bg-[color-mix(in_oklab,var(--landing-amber)_10%,transparent)] border border-[color-mix(in_oklab,var(--landing-amber)_28%,transparent)] rounded-none px-3 py-2.5">
                            <Move className="w-3.5 h-3.5 text-[var(--landing-amber)] flex-shrink-0" />
                            <span className="text-xs text-[var(--landing-amber)] font-medium flex-1">
                              Drag points to adjust the route
                            </span>
                            <button
                              onClick={handleEditDone}
                              className="text-xs font-semibold text-[var(--landing-accent)] hover:underline whitespace-nowrap"
                            >
                              Done ✓
                            </button>
                          </div>
                        ) : (
                          <button
                            className="flex items-center gap-2 text-sm text-[var(--landing-ink)] font-medium py-2 px-3 rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-elevated)] hover:bg-[var(--landing-wash)] transition-colors"
                            onClick={handleEditRequest}
                          >
                            <Move className="w-4 h-4 text-[var(--landing-faint)]" />
                            Adjust route on map
                            <span className="ml-auto text-xs text-[var(--landing-faint)]">few control points</span>
                          </button>
                        )}
                      </>
                    ) : null}
                  </div>
                )}
              </>
            )}

            {/* ── Train: draw + edit shape ─────────────────────────────────── */}
            {routeType === "train" && (
              <>
                <p className="text-sm text-[var(--landing-muted)]">
                  Search GO Transit stations or your saved stations to add them to the route. No station nearby? Place a new one directly on the map.
                </p>

                {/* Search + place button row */}
                {!pendingTrainStation && (
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Input
                        placeholder="Search GO stations…"
                        value={stopQuery}
                        onChange={(e) => {
                          setStopQuery(e.target.value);
                          searchStops(e.target.value);
                        }}
                        className="rounded-none h-10 pr-8"
                        disabled={isEditing || placingTrainStation}
                      />
                      {searching && (
                        <div className="absolute right-3 top-1/2 -translate-y-1/2 w-3 h-3 border-2 border-[var(--landing-border-2)] border-t-transparent rounded-none animate-spin" />
                      )}
                    </div>
                    {onStartPinMode && (
                      <button
                        onClick={placingTrainStation ? cancelPlaceTrainStationOnMap : startPlaceTrainStationOnMap}
                        disabled={isEditing}
                        title={placingTrainStation ? "Cancel placement" : "Place new station on map"}
                        className={`flex-shrink-0 flex items-center gap-1.5 rounded-none px-3 text-xs font-medium border transition-colors ${
                          placingTrainStation
                            ? "bg-[color-mix(in_oklab,var(--landing-amber)_10%,transparent)] border-[color-mix(in_oklab,var(--landing-amber)_28%,transparent)] text-[var(--landing-amber)]"
                            : "bg-[var(--landing-elevated)] border-[var(--landing-border-2)] text-[var(--landing-muted)] hover:border-[var(--landing-ink)] hover:text-[var(--landing-ink)]"
                        }`}
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        {placingTrainStation ? "Cancel" : "New"}
                      </button>
                    )}
                  </div>
                )}

                {/* Pin instruction banner */}
                {placingTrainStation && !pendingTrainStation && (
                  <div className="rounded-none border border-[color-mix(in_oklab,var(--landing-amber)_28%,transparent)] bg-[color-mix(in_oklab,var(--landing-amber)_10%,transparent)] px-3 py-2.5 text-xs text-[var(--landing-amber)]">
                    <p className="font-medium">Click anywhere on the map to place the station</p>
                    <p className="text-[var(--landing-amber)] mt-0.5">You can name it and save it to your station library</p>
                  </div>
                )}

                {/* Pending train station form */}
                {pendingTrainStation && (
                  <div className="rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-wash)] p-3 flex flex-col gap-2.5">
                    <p className="text-xs font-semibold text-[var(--landing-accent)] flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 flex-shrink-0" />
                      {pendingTrainStation.lat.toFixed(4)}, {pendingTrainStation.lon.toFixed(4)}
                    </p>
                    <input
                      autoFocus
                      type="text"
                      placeholder="Station name (e.g. Guelph Central)"
                      value={pendingTrainStationName}
                      onChange={(e) => setPendingTrainStationName(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") confirmPendingTrainStation(); }}
                      className="w-full rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-elevated)] px-2.5 py-2 text-sm text-[var(--landing-ink)] outline-none focus:ring-2 focus:ring-[var(--landing-accent)]/30"
                    />
                    <label className="flex items-center gap-2 text-xs text-[var(--landing-muted)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={saveTrainStationToLibrary}
                        onChange={(e) => setSaveTrainStationToLibrary(e.target.checked)}
                        className="rounded-none"
                      />
                      Save to my station library for reuse
                    </label>
                    <div className="flex gap-2 pt-0.5">
                      <button
                        onClick={cancelPlaceTrainStationOnMap}
                        className="flex-1 rounded-none border border-[var(--landing-border-2)] py-1.5 text-xs font-medium text-[var(--landing-muted)] hover:bg-[var(--landing-wash)]"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={confirmPendingTrainStation}
                        className="flex-1 rounded-none bg-[var(--landing-accent)] py-1.5 text-xs font-medium text-white hover:opacity-90"
                      >
                        Add to route
                      </button>
                    </div>
                  </div>
                )}

                {/* Search results — custom stations first, then GO stops */}
                {stopResults.length > 0 && !pendingTrainStation && (
                  <div className="rounded-none border border-[var(--landing-border)] bg-[var(--landing-elevated)] overflow-hidden">
                    {stopResults.map((s) => {
                      const isCustom = s.id.startsWith("station:");
                      return (
                        <button
                          key={s.id}
                          className="w-full flex items-center gap-2 px-3 py-2.5 text-sm hover:bg-[var(--landing-wash)] text-left border-b border-[var(--landing-border)] last:border-0"
                          onClick={() => addStop(s)}
                        >
                          {isCustom
                            ? <Train className="w-4 h-4 text-[var(--landing-accent)] flex-shrink-0" />
                            : <MapPin className="w-4 h-4 text-[var(--landing-faint)] flex-shrink-0" />
                          }
                          <span className="flex-1 truncate">{s.name}</span>
                          {isCustom && (
                            <span className="text-[10px] text-[var(--landing-accent)] bg-[var(--landing-wash)] rounded-none px-1.5 py-0.5 font-medium">saved</span>
                          )}
                          <Plus className="w-4 h-4 text-[var(--landing-faint)] flex-shrink-0" />
                        </button>
                      );
                    })}
                  </div>
                )}

                {stops.length > 0 && (
                  <StopList
                    stops={stops}
                    color={color}
                    noun="stations"
                    onReorder={reorderStops}
                    onRemove={removeStop}
                  />
                )}

                <div className="flex flex-col gap-2 pt-1">
                  {routeError && (
                    <div className="flex items-center gap-2 text-xs text-[var(--landing-amber)] bg-[color-mix(in_oklab,var(--landing-amber)_10%,transparent)] border border-[color-mix(in_oklab,var(--landing-amber)_22%,transparent)] rounded-none px-3 py-2.5">
                      <X className="w-3.5 h-3.5 flex-shrink-0" />
                      {routeError}
                    </div>
                  )}

                  {routeWarnings.length > 0 && (
                    <div className="flex items-center gap-2 text-xs text-[var(--landing-amber)] bg-[color-mix(in_oklab,var(--landing-amber)_10%,transparent)] border border-[color-mix(in_oklab,var(--landing-amber)_22%,transparent)] rounded-none px-3 py-2.5">
                      <Navigation className="w-3.5 h-3.5 flex-shrink-0" />
                      {routeWarnings[0]}
                    </div>
                  )}

                  {isEditing ? (
                    /* Active editing banner */
                    <div className="flex items-center gap-2 bg-[color-mix(in_oklab,var(--landing-amber)_10%,transparent)] border border-[color-mix(in_oklab,var(--landing-amber)_28%,transparent)] rounded-none px-3 py-2.5">
                      <Move className="w-3.5 h-3.5 text-[var(--landing-amber)] flex-shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs text-[var(--landing-amber)] font-medium">Drag points to adjust the line</p>
                        <p className="text-[10px] text-[var(--landing-amber)]">Tap + on the line if you need an extra point</p>
                      </div>
                      <button
                        onClick={handleEditDone}
                        className="text-xs font-semibold text-[var(--landing-accent)] hover:underline whitespace-nowrap"
                      >
                        Done ✓
                      </button>
                    </div>
                  ) : routeGeometry ? (
                    /* Has drawn geometry — show status + edit/redraw buttons */
                    <>
                      <div className="flex items-center gap-2 text-xs text-[var(--landing-accent)] bg-[var(--landing-wash)] rounded-none px-3 py-2.5">
                        <Check className="w-3.5 h-3.5 flex-shrink-0" />
                        {routeDurationSecs
                          ? `Your line · ~${Math.round(routeDurationSecs / 60)} min${routeDistanceKm ? ` · ${routeDistanceKm} km` : ""}`
                          : `Route drawn · ${routeGeometry.length} points`}
                      </div>
                      <div className="flex gap-2">
                        <button
                          className="flex-1 flex items-center justify-center gap-2 text-sm text-[var(--landing-ink)] font-medium py-2 px-3 rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-elevated)] hover:bg-[var(--landing-wash)] transition-colors"
                          onClick={handleEditRequest}
                        >
                          <Move className="w-4 h-4 text-[var(--landing-faint)]" />
                          Edit shape
                        </button>
                        <button
                          className="flex items-center justify-center gap-2 text-sm text-[var(--landing-muted)] py-2 px-3 rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-elevated)] hover:bg-[var(--landing-wash)] transition-colors"
                          onClick={() => { setRouteGeometry(null); onDrawRequest(); }}
                          title="Redraw from scratch"
                        >
                          <RotateCcw className="w-4 h-4" />
                          Redraw
                        </button>
                      </div>
                    </>
                  ) : (
                    /* No geometry yet */
                    <button
                      className="flex items-center gap-2 text-sm text-[var(--landing-accent)] font-medium py-2.5 px-3 rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-wash)] hover:bg-[var(--landing-wash)] transition-colors"
                      onClick={onDrawRequest}
                    >
                      <Pencil className="w-4 h-4" />
                      Draw route on map
                      
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* ── Step 4: Schedule ────────────────────────────────────────────── */}
        {step === "schedule" && (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-[var(--landing-muted)]">How often should this route run?</p>

            <div className="grid grid-cols-3 gap-2">
              {([
                ["frequency", Repeat, "Frequency"],
                ["fixed", Clock, "Fixed times"],
                ["connection", GitMerge, "Connection"],
              ] as const).map(([t, Icon, label]) => (
                <button
                  key={t}
                  onClick={() => setScheduleType(t)}
                  className={`flex flex-col items-center gap-1 rounded-none border p-2.5 text-xs font-medium transition-all ${
                    scheduleType === t
                      ? "border-[var(--landing-accent)] bg-[var(--landing-wash)] text-[var(--landing-accent)]"
                      : "border-[var(--landing-border)] text-[var(--landing-muted)] hover:border-[var(--landing-border-2)]"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {label}
                </button>
              ))}
            </div>

            {scheduleType === "frequency" && (
              <div className="flex flex-col gap-4">
                {/* Off-peak service: how often + operating hours */}
                <div>
                  <Label className="text-sm font-medium text-[var(--landing-ink)] mb-2 block">
                    {peakEnabled ? "Off-peak" : "Frequency"}
                  </Label>
                  <div className="grid grid-cols-2 gap-2">
                    {FREQUENCY_PRESETS.map(({ label, interval }) => (
                      <button
                        key={interval}
                        onClick={() => setFrequencyInterval(interval)}
                        className={`rounded-none border p-3 text-sm font-medium transition-all ${
                          frequencyInterval === interval
                            ? "border-[var(--landing-accent)] bg-[var(--landing-wash)] text-[var(--landing-accent)]"
                            : "border-[var(--landing-border)] hover:border-[var(--landing-border-2)] text-[var(--landing-ink)]"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {/* Custom interval */}
                  <div className="mt-2 flex items-center gap-2">
                    <Input
                      type="number"
                      min={1}
                      max={240}
                      value={frequencyInterval}
                      onChange={(e) => {
                        const v = Math.max(1, Math.min(240, Number(e.target.value)));
                        setFrequencyInterval(v);
                      }}
                      className="rounded-none h-9 w-20"
                    />
                    <span className="text-sm text-[var(--landing-muted)]">min between trips</span>
                  </div>
                  {/* Operating hours */}
                  <div className="mt-3 flex items-center gap-2">
                    <span className="text-sm text-[var(--landing-muted)]">from</span>
                    <Input
                      type="time"
                      value={serviceStart}
                      onChange={(e) => setServiceStart(e.target.value)}
                      className="rounded-none h-9 w-32"
                    />
                    <span className="text-sm text-[var(--landing-muted)]">to</span>
                    <Input
                      type="time"
                      value={serviceEnd}
                      onChange={(e) => setServiceEnd(e.target.value)}
                      className="rounded-none h-9 w-32"
                    />
                  </div>
                  <p className="text-xs text-[var(--landing-faint)] mt-2">
                    Weekends run every {frequencyInterval * 2} min
                  </p>
                </div>

                {/* Peak hours */}
                <div className="rounded-none border border-[var(--landing-border)] p-3">
                  <button
                    type="button"
                    onClick={() => setPeakEnabled((v) => !v)}
                    className={`flex w-full items-center justify-between text-sm font-medium transition-colors ${
                      peakEnabled ? "text-[var(--landing-accent)]" : "text-[var(--landing-muted)]"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Clock className="w-4 h-4" />
                      Run more often at rush hour
                    </span>
                    <span className={`text-xs px-2 py-0.5 rounded-none font-medium ${
                      peakEnabled ? "bg-[var(--landing-wash)] text-[var(--landing-accent)]" : "bg-[var(--landing-wash)] text-[var(--landing-faint)]"
                    }`}>
                      {peakEnabled ? "On" : "Off"}
                    </span>
                  </button>

                  {!peakEnabled ? (
                    <p className="text-xs text-[var(--landing-faint)] mt-2">
                      Adds extra trips {PEAK_LABEL}.
                    </p>
                  ) : (
                    <div className="mt-3 flex items-center gap-2">
                      <span className="text-sm text-[var(--landing-muted)]">Every</span>
                      <Input
                        type="number"
                        min={1}
                        max={240}
                        value={peakInterval}
                        onChange={(e) => {
                          const v = Math.max(1, Math.min(240, Number(e.target.value)));
                          setPeakInterval(v);
                        }}
                        className="rounded-none h-9 w-20"
                      />
                      <span className="text-sm text-[var(--landing-muted)]">min, {PEAK_LABEL}</span>
                    </div>
                  )}
                </div>

                {/* Schedule preview */}
                <TimetablePreview
                  twoWay={twoWay}
                  manualOutbound={manualOutbound}
                  manualReturn={manualReturn}
                  onOpen={() => setShowTimetable(true)}
                  outbound={{
                    start: serviceStart,
                    end: serviceEnd,
                    offPeakInterval: frequencyInterval,
                    peakEnabled,
                    peakInterval,
                  }}
                  ret={{
                    start: returnStart,
                    end: returnEnd,
                    offPeakInterval: returnInterval,
                    peakEnabled: returnPeakEnabled,
                    peakInterval: returnPeakInterval,
                  }}
                />

                {/* Return direction */}
                <div className="rounded-none border border-[var(--landing-border)] p-3">
                  <button
                    type="button"
                    onClick={() => setTwoWay((v) => !v)}
                    className={`flex w-full items-center justify-between text-sm font-medium transition-colors ${
                      twoWay ? "text-[var(--landing-accent)]" : "text-[var(--landing-muted)]"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Repeat className="w-4 h-4" />
                      Runs both directions
                    </span>
                    <span className={`text-xs px-2 py-0.5 rounded-none font-medium ${
                      twoWay ? "bg-[var(--landing-wash)] text-[var(--landing-accent)]" : "bg-[var(--landing-wash)] text-[var(--landing-faint)]"
                    }`}>
                      {twoWay ? "On" : "Off"}
                    </span>
                  </button>

                  {!twoWay ? (
                    <p className="text-xs text-[var(--landing-faint)] mt-2">
                      One-way only. Turn on to run the return trip.
                    </p>
                  ) : (
                    <div className="mt-3 flex flex-col gap-3">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs font-medium text-[var(--landing-muted)]">Return trip</Label>
                        <button
                          type="button"
                          onClick={copyOutboundToReturn}
                          className="text-xs text-[var(--landing-accent)] underline underline-offset-2"
                        >
                          Copy from outbound
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        {FREQUENCY_PRESETS.map(({ label, interval }) => (
                          <button
                            key={interval}
                            onClick={() => setReturnInterval(interval)}
                            className={`rounded-none border p-2 text-xs font-medium transition-all ${
                              returnInterval === interval
                                ? "border-[var(--landing-accent)] bg-[var(--landing-wash)] text-[var(--landing-accent)]"
                                : "border-[var(--landing-border)] hover:border-[var(--landing-border-2)] text-[var(--landing-ink)]"
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-2">
                        <Input
                          type="number"
                          min={1}
                          max={240}
                          value={returnInterval}
                          onChange={(e) => setReturnInterval(Math.max(1, Math.min(240, Number(e.target.value))))}
                          className="rounded-none h-9 w-20"
                        />
                        <span className="text-sm text-[var(--landing-muted)]">min between trips</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-[var(--landing-muted)]">from</span>
                        <Input
                          type="time"
                          value={returnStart}
                          onChange={(e) => setReturnStart(e.target.value)}
                          className="rounded-none h-9 w-32"
                        />
                        <span className="text-sm text-[var(--landing-muted)]">to</span>
                        <Input
                          type="time"
                          value={returnEnd}
                          onChange={(e) => setReturnEnd(e.target.value)}
                          className="rounded-none h-9 w-32"
                        />
                      </div>

                      <label className="flex items-center gap-2 text-sm text-[var(--landing-muted)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={returnPeakEnabled}
                          onChange={(e) => setReturnPeakEnabled(e.target.checked)}
                          className="rounded-none"
                        />
                        Run more often at rush hour ({PEAK_LABEL})
                      </label>
                      {returnPeakEnabled && (
                        <div className="flex items-center gap-2 pl-6">
                          <span className="text-sm text-[var(--landing-muted)]">Every</span>
                          <Input
                            type="number"
                            min={1}
                            max={240}
                            value={returnPeakInterval}
                            onChange={(e) => setReturnPeakInterval(Math.max(1, Math.min(240, Number(e.target.value))))}
                            className="rounded-none h-9 w-20"
                          />
                          <span className="text-sm text-[var(--landing-muted)]">min at peak</span>
                        </div>
                      )}
                      <p className="text-xs text-[var(--landing-faint)]">
                        Weekends run every {returnInterval * 2} min
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {scheduleType === "fixed" && (
              <div className="flex flex-col gap-4">
                {/* Outbound times */}
                <div>
                  <Label className="text-sm font-medium text-[var(--landing-ink)] mb-2 block">
                    Outbound departures
                  </Label>
                  <div className="flex gap-2">
                    <Input
                      type="time"
                      value={newDeparture}
                      onChange={(e) => setNewDeparture(e.target.value)}
                      className="rounded-none h-9 flex-1"
                    />
                    <Button
                      size="sm"
                      className="rounded-none bg-[var(--landing-accent)] text-white"
                      onClick={() => {
                        if (newDeparture && !fixedDepartures.includes(newDeparture)) {
                          setFixedDepartures((prev) => [...prev, newDeparture].sort());
                          setNewDeparture("");
                        }
                      }}
                    >
                      Add
                    </Button>
                  </div>
                  {fixedDepartures.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {fixedDepartures.map((t) => (
                        <Badge key={t} variant="secondary" className="gap-1 pr-1">
                          {t}
                          <button
                            onClick={() => setFixedDepartures((p) => p.filter((d) => d !== t))}
                            className="ml-0.5 hover:text-[var(--landing-red)]"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>

                {/* Return direction toggle */}
                <div className="rounded-none border border-[var(--landing-border)] p-3">
                  <button
                    type="button"
                    onClick={() => {
                      setReturnEnabled((v) => !v);
                      if (!returnEnabled && returnDepartures.length === 0) {
                        // Pre-fill with same times as outbound
                        setReturnDepartures([...fixedDepartures]);
                      }
                    }}
                    className={`flex w-full items-center justify-between text-sm font-medium transition-colors ${
                      returnEnabled ? "text-[var(--landing-accent)]" : "text-[var(--landing-muted)]"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Repeat className="w-4 h-4" />
                      Return direction times
                    </span>
                    <span className={`text-xs px-2 py-0.5 rounded-none font-medium ${
                      returnEnabled ? "bg-[var(--landing-wash)] text-[var(--landing-accent)]" : "bg-[var(--landing-wash)] text-[var(--landing-faint)]"
                    }`}>
                      {returnEnabled ? "On" : "Off"}
                    </span>
                  </button>

                  {returnEnabled && (
                    <div className="mt-3 flex flex-col gap-2">
                      {fixedDepartures.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setReturnDepartures([...fixedDepartures])}
                          className="self-start text-xs text-[var(--landing-accent)] underline underline-offset-2 hover:text-[var(--landing-accent)]"
                        >
                          Copy from outbound
                        </button>
                      )}
                      <div className="flex gap-2">
                        <Input
                          type="time"
                          value={newReturnDeparture}
                          onChange={(e) => setNewReturnDeparture(e.target.value)}
                          className="rounded-none h-9 flex-1"
                        />
                        <Button
                          size="sm"
                          className="rounded-none bg-[var(--landing-accent)] text-white"
                          onClick={() => {
                            if (newReturnDeparture && !returnDepartures.includes(newReturnDeparture)) {
                              setReturnDepartures((prev) => [...prev, newReturnDeparture].sort());
                              setNewReturnDeparture("");
                            }
                          }}
                        >
                          Add
                        </Button>
                      </div>
                      {returnDepartures.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {returnDepartures.map((t) => (
                            <Badge key={t} variant="secondary" className="gap-1 pr-1">
                              {t}
                              <button
                                onClick={() => setReturnDepartures((p) => p.filter((d) => d !== t))}
                                className="ml-0.5 hover:text-[var(--landing-red)]"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {scheduleType === "connection" && (
              <div className="flex flex-col gap-4">
                <p className="text-xs text-[var(--landing-faint)] leading-snug">
                  Runs one trip after each arrival of a GO route at a shared stop —
                  wait, hold, then go. Times are snapshotted from a weekday schedule.
                </p>

                {/* Interchange stop */}
                <div>
                  <Label className="text-sm font-medium text-[var(--landing-ink)] mb-1.5 block">
                    Interchange stop
                  </Label>
                  {stops.length === 0 ? (
                    <p className="text-xs text-[var(--landing-amber)]">Add stops to this route first.</p>
                  ) : (
                    <select
                      value={connStopId ?? ""}
                      onChange={(e) => setConnStopId(e.target.value)}
                      className="h-9 w-full rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-elevated)] px-2 text-sm text-[var(--landing-ink)] outline-none focus:border-[var(--landing-accent)]"
                    >
                      {stops.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  )}
                </div>

                {/* Feeder route */}
                <div>
                  <Label className="text-sm font-medium text-[var(--landing-ink)] mb-1.5 block">
                    Connect to
                  </Label>
                  {connFeeder ? (
                    <div className="flex items-center gap-2 rounded-none border border-[var(--landing-border)] bg-[var(--landing-wash)] p-2">
                      <div
                        className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-none text-[11px] font-semibold text-white"
                        style={{ backgroundColor: connFeeder.color }}
                      >
                        {connFeeder.short_name}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-[var(--landing-ink)]">
                          {connFeeder.long_name || connFeeder.short_name}
                        </p>
                        {connSelectedDir && (
                          <p className="text-[11px] text-[var(--landing-faint)]">
                            at {cleanStopName(connSelectedDir.feederStopName)}
                          </p>
                        )}
                      </div>
                      <button
                        onClick={() => { setConnFeederId(null); setConnDirId(null); }}
                        className="text-[var(--landing-faint)] hover:text-[var(--landing-red)]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <Input
                        placeholder="Search GO routes…"
                        value={connQuery}
                        onChange={(e) => setConnQuery(e.target.value)}
                        className="rounded-none h-9 text-sm"
                      />
                      {connRoutesLoading ? (
                        <div className="flex justify-center py-4">
                          <Loader2 className="h-4 w-4 animate-spin text-[var(--landing-faint)]" />
                        </div>
                      ) : (
                        <div className="mt-1.5 flex max-h-52 flex-col gap-1 overflow-y-auto">
                          {connGoRoutes
                            .filter((r) => {
                              const q = connQuery.trim().toLowerCase();
                              return !q || `${r.short_name} ${r.long_name}`.toLowerCase().includes(q);
                            })
                            .slice(0, 40)
                            .map((r) => (
                              <button
                                key={r.route_id}
                                onClick={() => {
                                  setConnFeederId(r.route_id);
                                  setConnDirId(null);
                                  setConnError(null);
                                }}
                                className="flex w-full items-center gap-2 rounded-none border border-transparent p-2 text-left hover:border-[var(--landing-border-2)] hover:bg-[var(--landing-wash)]"
                              >
                                <div
                                  className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-none text-[10px] font-semibold text-white"
                                  style={{ backgroundColor: r.color }}
                                >
                                  {r.short_name}
                                </div>
                                <span className="flex-1 truncate text-xs text-[var(--landing-ink)]">
                                  {r.long_name || r.short_name}
                                </span>
                                {r.is_rail
                                  ? <Train className="h-3.5 w-3.5 text-[var(--landing-faint)]" />
                                  : <Bus className="h-3.5 w-3.5 text-[var(--landing-faint)]" />}
                              </button>
                            ))}
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Direction — only shown when the feeder serves the stop both ways */}
                {connFeeder && connDirs.length > 1 && (
                  <div>
                    <Label className="text-xs font-medium text-[var(--landing-muted)] mb-1 block">Direction</Label>
                    <div className="grid grid-cols-2 gap-2">
                      {connDirs.map((dir) => (
                        <button
                          key={dir.dirId}
                          type="button"
                          onClick={() => setConnDirId(dir.dirId)}
                          className={`rounded-none border p-2 text-xs font-medium transition-all ${
                            (connSelectedDir?.dirId ?? -1) === dir.dirId
                              ? "border-[var(--landing-accent)] bg-[var(--landing-wash)] text-[var(--landing-accent)]"
                              : "border-[var(--landing-border)] text-[var(--landing-muted)] hover:border-[var(--landing-border-2)]"
                          }`}
                        >
                          {dir.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Hold time */}
                {connFeeder && (
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-[var(--landing-muted)]">Hold</span>
                    <Input
                      type="number"
                      min={0}
                      max={120}
                      value={connHoldMins}
                      onChange={(e) => setConnHoldMins(Math.max(0, Math.min(120, Number(e.target.value))))}
                      className="rounded-none h-9 w-20"
                    />
                    <span className="text-sm text-[var(--landing-muted)]">min after arrival, then depart</span>
                  </div>
                )}

                {/* Return connection */}
                {connFeeder && (
                  <div className="rounded-none border border-[var(--landing-border)] p-3">
                    <button
                      type="button"
                      onClick={() => setConnReturnEnabled((v) => !v)}
                      className={`flex w-full items-center justify-between text-sm font-medium ${
                        connReturnEnabled ? "text-[var(--landing-accent)]" : "text-[var(--landing-muted)]"
                      }`}
                    >
                      <span className="flex items-center gap-2"><Repeat className="w-4 h-4" /> Return trip</span>
                      <span className={`text-xs px-2 py-0.5 rounded-none font-medium ${
                        connReturnEnabled ? "bg-[var(--landing-wash)] text-[var(--landing-accent)]" : "bg-[var(--landing-wash)] text-[var(--landing-faint)]"
                      }`}>
                        {connReturnEnabled ? "On" : "Off"}
                      </span>
                    </button>
                    {connReturnEnabled ? (
                      <div className="mt-3 flex items-center gap-2">
                        <span className="text-sm text-[var(--landing-muted)]">Arrive</span>
                        <Input
                          type="number"
                          min={0}
                          max={60}
                          value={connBufferMins}
                          onChange={(e) => setConnBufferMins(Math.max(0, Math.min(60, Number(e.target.value))))}
                          className="rounded-none h-9 w-20"
                        />
                        <span className="text-sm text-[var(--landing-muted)]">min before the {connFeeder.short_name} leaves</span>
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-[var(--landing-faint)]">
                        Times the return trip so riders can catch the {connFeeder.short_name}.
                        {routeDurationSecs == null && " Draw the route first for accurate timing."}
                      </p>
                    )}
                  </div>
                )}

                {/* Status / preview */}
                {connFeeder && (
                  <div className="rounded-none border border-[var(--landing-border)] p-3">
                    {connResolving ? (
                      <p className="flex items-center gap-2 text-xs text-[var(--landing-muted)]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Reading the {connFeeder.short_name} schedule…
                      </p>
                    ) : connError ? (
                      <p className="text-xs text-[var(--landing-red)]">{connError}</p>
                    ) : connOutCount > 0 ? (
                      <div className="flex flex-col gap-2">
                        <p className="text-xs font-medium text-[var(--landing-muted)]">
                          {connOutCount} outbound
                          {connReturnEnabled && connReturnCount > 0 && ` · ${connReturnCount} return`}
                          {" "}trips each weekday
                        </p>

                        {/* Transfer pairs */}
                        <div className="flex flex-col gap-0.5">
                          {(connResolved?.weekday.out.trips ?? []).slice(0, 5).map((t, i) => (
                            <p key={i} className="font-mono text-[11px] text-[var(--landing-faint)]">
                              {connFeeder.short_name} arrives {clockLabel(t.feederSec)}
                              <span className="text-[var(--landing-accent)]"> → depart {clockLabel(t.interchangeSec)}</span>
                            </p>
                          ))}
                          {connOutCount > 5 && (
                            <p className="text-[11px] text-[var(--landing-faint)]">+{connOutCount - 5} more…</p>
                          )}
                        </div>

                        {/* Warnings */}
                        {connHoldMins < 3 && (
                          <p className="text-[11px] text-[var(--landing-amber)]">
                            Tight transfer — riders get {connHoldMins} min to change vehicles.
                          </p>
                        )}
                        {connReturnEnabled && connMissedReturns > 0 && (
                          <p className="text-[11px] text-[var(--landing-amber)]">
                            {connMissedReturns} early {connFeeder.short_name} departure{connMissedReturns === 1 ? "" : "s"} can’t be met and {connMissedReturns === 1 ? "is" : "are"} skipped.
                          </p>
                        )}
                        {connWeekendMissing && (
                          <p className="text-[11px] text-[var(--landing-faint)]">
                            {connFeeder.short_name} doesn’t run every day — weekend trips only where it does.
                          </p>
                        )}
                        {routeDurationSecs == null && (
                          <p className="text-[11px] text-[var(--landing-amber)]">
                            Draw the route to lock in accurate transfer times.
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--landing-faint)]">Pick a feeder and stop to see the trips.</p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ── Step 5: Review ──────────────────────────────────────────────── */}
        {step === "review" && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-4 rounded-none border border-[var(--landing-border)] bg-[var(--landing-wash)] p-3">
              <div>
                <Label className="text-sm font-medium text-[var(--landing-ink)] mb-1.5 block">
                  Route name
                </Label>
                <Input
                  aria-label="Route name"
                  placeholder={routeType === "train" ? "Train Route" : "Bus Route"}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="rounded-none h-11"
                />
              </div>

              <div>
                <Label className="text-sm font-medium text-[var(--landing-ink)] mb-1.5 block">
                  Pick a colour
                </Label>
                <div role="group" aria-label="Route colour" className="flex gap-2 flex-wrap">
                  {CUSTOM_ROUTE_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={ROUTE_COLOR_NAMES[c] ?? c}
                      aria-pressed={color === c}
                      className={`w-8 h-8 rounded-none transition-transform ${
                        color === c ? "scale-125 ring-2 ring-offset-2 ring-[var(--landing-ink)]" : "hover:scale-110"
                      }`}
                      style={{ backgroundColor: c }}
                      onClick={() => setColor(c)}
                    />
                  ))}
                </div>
              </div>

              <div>
                <Label className="text-sm font-medium text-[var(--landing-ink)] mb-1.5 block">
                  Short description <span className="text-[var(--landing-faint)] font-normal">(optional)</span>
                </Label>
                <Input
                  aria-label="Short description"
                  placeholder="e.g. Connects downtown to the waterfront"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="rounded-none h-11"
                />
              </div>
            </div>

            <div className="rounded-none border border-[var(--landing-border)] overflow-hidden">
              <div
                className="flex items-center gap-3 px-4 py-3"
                style={{ backgroundColor: color + "20" }}
              >
                <div
                  className="w-10 h-10 rounded-none flex items-center justify-center text-white"
                  style={{ backgroundColor: color }}
                >
                  {routeType === "train" ? <Train className="w-5 h-5" /> : <Bus className="w-5 h-5" />}
                </div>
                <div>
                  <p className="font-semibold text-[var(--landing-ink)]">{name.trim() || (routeType === "train" ? "Train Route" : "Bus Route")}</p>
                  {description && <p className="text-xs text-[var(--landing-muted)]">{description}</p>}
                </div>
              </div>

              <div className="px-4 py-3 flex flex-col gap-2 text-sm">
                <div className="flex justify-between text-[var(--landing-muted)]">
                  <span className="text-[var(--landing-faint)]">Stops</span>
                  <span className="font-medium">{stops.length}</span>
                </div>
                {routeDistanceKm && (
                  <div className="flex justify-between text-[var(--landing-muted)]">
                    <span className="text-[var(--landing-faint)]">Distance</span>
                    <span className="font-medium">{routeDistanceKm} km</span>
                  </div>
                )}
                {routeDurationSecs && (
                  <div className="flex justify-between text-[var(--landing-muted)]">
                    <span className="text-[var(--landing-faint)]">Travel time</span>
                    <span className="font-medium">~{Math.round(routeDurationSecs / 60)} min</span>
                  </div>
                )}
                <div className="flex justify-between text-[var(--landing-muted)]">
                  <span className="text-[var(--landing-faint)]">Schedule</span>
                  <span className="font-medium">
                    {scheduleType === "connection"
                      ? `Connects to ${connFeeder?.short_name ?? "route"}`
                      : scheduleType === "fixed"
                        ? `${fixedDepartures.length} departures`
                        : peakEnabled
                          ? `Every ${peakInterval} min peak / ${frequencyInterval} min off-peak`
                          : `Every ${frequencyInterval} min`}
                  </span>
                </div>
                {scheduleType === "connection" && (
                  <div className="flex justify-between text-[var(--landing-muted)]">
                    <span className="text-[var(--landing-faint)]">Connecting trips</span>
                    <span className="font-medium">
                      {connOutCount}
                      {connReturnEnabled && connReturnCount > 0 && ` + ${connReturnCount} return`}
                      {" "}/ weekday
                    </span>
                  </div>
                )}
                {scheduleType === "frequency" && (
                  <div className="flex justify-between text-[var(--landing-muted)]">
                    <span className="text-[var(--landing-faint)]">Direction</span>
                    <span className="font-medium">{twoWay ? "Both ways" : "One-way"}</span>
                  </div>
                )}
                <div className="flex justify-between text-[var(--landing-muted)]">
                  <span className="text-[var(--landing-faint)]">Route geometry</span>
                  <span className="font-medium">
                    {routeGeometry
                      ? `${routeGeometry.length} pts`
                      : drawGeometry
                      ? `${drawGeometry.length} pts`
                      : "None"}
                  </span>
                </div>
                {routeType === "train" && (
                  <button
                    className="mt-1 flex items-center gap-1.5 text-xs text-[var(--landing-muted)] hover:text-[var(--landing-ink)] transition-colors"
                    onClick={() => { setRouteGeometry(null); setStep("draw"); onDrawRequest(); }}
                  >
                    <RotateCcw className="w-3 h-3" />
                    Redraw track
                  </button>
                )}
              </div>
            </div>

            {stops.length > 0 && (
              <div>
                <p className="text-xs font-medium text-[var(--landing-muted)] mb-1.5">Stop sequence</p>
                <div className="flex flex-col">
                  {stops.map((s, i) => (
                    <div key={s.id} className="flex items-center gap-2 py-1">
                      <div className="flex flex-col items-center">
                        <div
                          className="w-4 h-4 rounded-none border border-white"
                          style={{ backgroundColor: color }}
                        />
                        {i < stops.length - 1 && (
                          <div className="w-0.5 h-4 bg-[var(--landing-border-2)]" />
                        )}
                      </div>
                      <span className="text-sm text-[var(--landing-ink)]">{s.name}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Footer navigation ─────────────────────────────────────────────── */}
      {step !== "type" && (
        <div className="px-4 pb-4 pt-3 border-t border-[var(--landing-border)] flex gap-2">
          {stepIndex > 0 && (
            <Button
              variant="outline"
              className="rounded-none flex-1"
              onClick={() => {
                if (isEditing) handleEditDone();
                const i = steps.indexOf(step);
                if (i > 0) setStep(steps[i - 1]);
              }}
            >
              <ArrowLeft className="w-4 h-4 mr-1" /> Back
            </Button>
          )}

          {step !== "review" ? (
            <Button
              className="rounded-none flex-1 bg-[var(--landing-accent)] hover:opacity-90 text-white"
              disabled={
                (step === "draw" && !routeGeometry)
                || (step === "stops" && stops.length < 2)
                || (step === "schedule" && scheduleType === "connection"
                    && (connResolving || connOutCount === 0))
              }
              onClick={() => {
                if (isEditing) handleEditDone();
                const i = steps.indexOf(step);
                if (i < steps.length - 1) setStep(steps[i + 1]);
              }}
            >
              {step === "draw" ? "Add stations" : STEP_TITLES[steps[stepIndex + 1]]}
              <ArrowRight className="w-4 h-4 ml-1" aria-hidden />
            </Button>
          ) : (
            <Button
              className="rounded-none flex-1 bg-[var(--landing-accent)] hover:opacity-90 text-white"
              onClick={handleSave}
            >
              <Check className="w-4 h-4 mr-1" /> Save route
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
