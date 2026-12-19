"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import {
  X, Search, Train, Bus, Clock,
  Loader2, CheckCircle, Lock, CalendarDays, TableProperties,
  ArrowRight, MapPin, Plus, Trash2, List as ListIcon,
} from "lucide-react";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Drawer } from "@astryxdesign/core/Drawer";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { IconButton } from "@astryxdesign/core/IconButton";
import { List, ListItem } from "@astryxdesign/core/List";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { isServiceTime, ServiceTimeInput } from "@/components/ui/service-time-input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";
import { GO_RAIL_LINES } from "@/lib/routeColors";
import {
  EnrichedRoute, CustomRoute, CustomSchedule, CustomTimetableTrip, StopTimeEntry,
  defaultBandedSchedule,
} from "@/lib/gtfs";
import { useGtfsOverrides } from "@/hooks/useGtfsOverrides";
import { encodeOverridesParam, normalizeTimes } from "@/lib/gtfsOverrides";

// ─── Types ─────────────────────────────────────────────────────────────────

type FilterTab = "all" | "trains" | "buses" | "mine";
type GoViewMode = "departures" | "stoptimes";

type SelectedRoute =
  | { kind: "go"; route: EnrichedRoute; variantId: string }
  | { kind: "custom"; route: CustomRoute };

interface StopRow {
  stopId: string;
  name: string;
  lat: number;
  lon: number;
  sequence: number;
  timeHHMM: string | null;
}

interface EditorState {
  rows: StopRow[];
  legDurations: number[];
  directionsStatus: "idle" | "loading" | "done" | "error";
  directionsError?: string;
  isDirty: boolean;
  isSaving: boolean;
}

interface DepartureDestination {
  headsign: string;
  departures: { time: string; fromStop?: string }[];
}

interface DepartureDirection {
  directionId: number;
  /** Dominant (most-trips) headsign for this direction */
  headsign: string;
  /** Per-destination breakdown, sorted most-trips-first */
  destinations: DepartureDestination[];
  /** All departures tagged with their individual headsign */
  departures: { time: string; headsign: string; fromStop?: string }[];
}

interface DeparturesState {
  status: "idle" | "loading" | "done" | "error";
  directions: DepartureDirection[];
  availableDays: number[];
  error?: string;
  /** true only on the very first load (building the 3M-line index) */
  isFirstLoad: boolean;
}

// ─── Props ──────────────────────────────────────────────────────────────────

interface ScheduleModalProps {
  open: boolean;
  initialGoRoute?: EnrichedRoute | null;
  customRoutes: CustomRoute[];
  onSaveSchedule: (routeId: string, schedule: CustomSchedule) => void;
  onClose: () => void;
}

// ─── Constants ───────────────────────────────────────────────────────────────

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_FULL   = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Encodes optional first-stop so two trips at the same clock time stay distinct in the stop-times picker. */
const DEPARTURE_SLOT_SEP = "::";

function departureSlotKey(d: { time: string; fromStop?: string }): string {
  const t = d.time.trim();
  const o = d.fromStop?.trim();
  return o ? `${t}${DEPARTURE_SLOT_SEP}${o}` : t;
}

function departureSlotTime(key: string | null | undefined): string | null {
  if (!key) return null;
  const i = key.indexOf(DEPARTURE_SLOT_SEP);
  return i === -1 ? key : key.slice(0, i);
}

/** Strip redundant "LINE - " prefix from trip_headsign when it repeats the route short name (e.g. "KI - Kitchener GO" → "Kitchener GO"). */
function simplifyTripHeadsign(headsign: string, routeShortName: string): string {
  const h = headsign.trim();
  const sn = routeShortName.trim();
  if (!sn || !h) return h;
  const prefix = `${sn} - `;
  if (h.length >= prefix.length && h.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase()) {
    return h.slice(prefix.length).trim();
  }
  return h;
}

/**
 * Direction pills: when several trip_headsign branches exist, the API's `headsign` is only the
 * dominant branch (often a short-turn). Label by corridor end from route endpoints instead.
 */
function directionPillLabel(
  dir: DepartureDirection,
  lineFrom: string,
  lineTo: string,
  routeShortName: string,
): { label: string; title: string } {
  const dests = dir.destinations ?? [];
  const fromT = lineFrom.trim();
  const toT = lineTo.trim();
  if (dests.length <= 1 || !fromT || !toT) {
    return {
      label: simplifyTripHeadsign(dir.headsign, routeShortName),
      title: dir.headsign,
    };
  }
  const towardRaw = dir.directionId === 0 ? toT : fromT;
  const label = `Toward ${simplifyTripHeadsign(towardRaw, routeShortName)}`;
  const branchTitle = dests.map((d) => d.headsign).join(" · ");
  const title = branchTitle ? `Branches: ${branchTitle}` : dir.headsign;
  return { label, title };
}

// ─── Custom schedule departure computation ────────────────────────────────────

/**
 * Derive a flat list of "HH:MM" departure times from a CustomSchedule for
 * the given day of week (0=Sun … 6=Sat).  Works for banded, fixed, timetable
 * and legacy frequency types.
 */
function computeCustomDepartures(schedule: CustomSchedule | undefined, dayOfWeek: number): string[] {
  if (!schedule) return [];

  // fixed type — explicit departure list
  if (schedule.type === "fixed" && schedule.fixedDepartures?.length) {
    return [...schedule.fixedDepartures].sort();
  }

  // timetable type — one trip whose first stop time is the departure
  if (schedule.type === "timetable") {
    if (schedule.timetableTrips) {
      return [...schedule.timetableTrips]
        .sort((a, b) => a.departureSec - b.departureSec)
        .map((trip) => secToHHMM(trip.departureSec));
    }
    if (schedule.firstDepartureSec !== undefined) {
      return [secToHHMM(schedule.firstDepartureSec)];
    }
    const first = schedule.stopTimes?.[0];
    return first ? [secToHHMM(first.arrivalSec)] : [];
  }

  // banded type — expand each band's headway into individual trips
  if (schedule.type === "banded") {
    const daySchedule =
      dayOfWeek === 0 ? schedule.sunday
      : dayOfWeek === 6 ? schedule.saturday
      : schedule.weekday;
    if (!daySchedule?.active || !daySchedule.bands.length) return [];

    const times: string[] = [];
    for (const band of daySchedule.bands) {
      let sec = band.startHour * 3600 + band.startMin * 60;
      const endSec = band.endHour * 3600 + band.endMin * 60;
      const step = (band.headwayMins || 30) * 60;
      while (sec <= endSec) {
        times.push(secToHHMM(sec));
        sec += step;
      }
    }
    // de-dupe and sort
    return [...new Set(times)].sort();
  }

  // legacy frequency type
  if (schedule.type === "frequency") {
    const freq =
      dayOfWeek === 0 || dayOfWeek === 6
        ? schedule.frequency?.weekend
        : schedule.frequency?.weekday;
    if (!freq) return [];
    const times: string[] = [];
    let sec = hhmmToSec(freq.start);
    const endSec = hhmmToSec(freq.end);
    const step = (freq.interval || 30) * 60;
    while (sec <= endSec) {
      times.push(secToHHMM(sec));
      sec += step;
    }
    return times;
  }

  return [];
}

// ─── Time helpers ────────────────────────────────────────────────────────────

function hhmmToSec(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 3600 + (m ?? 0) * 60;
}

function secToHHMM(totalSec: number): string {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** "09:03" → "9:03 AM" */
function toDisplayTime(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(":");
  let h = parseInt(hStr ?? "0");
  const m = mStr ?? "00";
  if (h >= 24) h -= 24; // overnight wrap
  const ampm = h < 12 ? "AM" : "PM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${ampm}`;
}

function makeTimetableTripId(departureSec: number): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `trip-${departureSec}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function sortTimetableTrips(trips: CustomTimetableTrip[]): CustomTimetableTrip[] {
  return [...trips].sort((a, b) => a.departureSec - b.departureSec);
}

function blankRowsForRoute(route: CustomRoute): StopRow[] {
  return route.stops.map((s) => ({
    stopId: s.id,
    name: s.name,
    lat: s.lat,
    lon: s.lon,
    sequence: s.sequence,
    timeHHMM: null,
  }));
}

function rowsToStopTimes(rows: StopRow[]): StopTimeEntry[] {
  return rows
    .filter((row) => row.timeHHMM !== null)
    .map((row) => ({
      stopId: row.stopId,
      stopName: row.name,
      arrivalSec: hhmmToSec(row.timeHHMM!),
    }));
}

function rowsForTimetableTrip(route: CustomRoute, trip: CustomTimetableTrip): StopRow[] {
  const timeByStop = new Map(trip.stopTimes.map((st) => [st.stopId, st.arrivalSec]));
  return route.stops.map((s, index) => ({
    stopId: s.id,
    name: s.name,
    lat: s.lat,
    lon: s.lon,
    sequence: s.sequence,
    timeHHMM: timeByStop.has(s.id)
      ? secToHHMM(timeByStop.get(s.id)!)
      : index === 0
        ? secToHHMM(trip.departureSec)
        : null,
  }));
}

function cascadeRowsFromIndex(
  rows: StopRow[],
  rowIndex: number,
  newHHMM: string,
  legDurations: number[],
): StopRow[] {
  if (!rows[rowIndex]) return rows;
  const nextRows = [...rows];
  nextRows[rowIndex] = { ...nextRows[rowIndex], timeHHMM: newHHMM };
  if (legDurations.length >= nextRows.length - 1 && legDurations.length > 0) {
    let sec = hhmmToSec(newHHMM);
    for (let k = rowIndex + 1; k < nextRows.length; k++) {
      sec += legDurations[k - 1] ?? 0;
      nextRows[k] = { ...nextRows[k], timeHHMM: secToHHMM(sec) };
    }
  }
  return nextRows;
}

function shiftRowsToDeparture(rows: StopRow[], nextDepartureSec: number): StopRow[] {
  const firstTime = rows[0]?.timeHHMM;
  if (!firstTime) {
    return rows.map((row, index) => ({
      ...row,
      timeHHMM: index === 0 ? secToHHMM(nextDepartureSec) : row.timeHHMM,
    }));
  }
  const delta = nextDepartureSec - hhmmToSec(firstTime);
  return rows.map((row, index) => ({
    ...row,
    timeHHMM: row.timeHHMM
      ? secToHHMM(hhmmToSec(row.timeHHMM) + delta)
      : index === 0
        ? secToHHMM(nextDepartureSec)
        : null,
  }));
}

function normalizeTimetableTrips(route: CustomRoute): CustomTimetableTrip[] {
  const schedule = route.schedule;
  if (!schedule) return [];

  if (schedule.type === "timetable") {
    if (schedule.timetableTrips) {
      return sortTimetableTrips(
        schedule.timetableTrips.map((trip) => ({
          ...trip,
          departureSec: trip.departureSec ?? trip.stopTimes[0]?.arrivalSec ?? 0,
          stopTimes: trip.stopTimes ?? [],
        })),
      );
    }
    if (schedule.stopTimes?.length) {
      const departureSec = schedule.firstDepartureSec ?? schedule.stopTimes[0]?.arrivalSec ?? hhmmToSec("06:00");
      return [{
        id: makeTimetableTripId(departureSec),
        departureSec,
        stopTimes: schedule.stopTimes,
      }];
    }
    return [];
  }

  if (schedule.type === "fixed" && schedule.fixedDepartures?.length) {
    const firstStop = route.stops[0];
    return sortTimetableTrips(schedule.fixedDepartures.map((departure, index) => {
      const departureSec = hhmmToSec(departure);
      return {
        id: `fixed-${departureSec}-${index}`,
        departureSec,
        stopTimes: firstStop
          ? [{
              stopId: firstStop.id,
              stopName: firstStop.name,
              arrivalSec: departureSec,
            }]
          : [],
      };
    }));
  }

  // ── Expand banded / frequency schedules into individual trips ─────────────
  // When a route was built with "every N minutes" or a banded headway schedule,
  // pre-populate the timetable editor with the generated departure times so the
  // user can see and adjust them without having to add each one manually.
  // Use weekday (Monday) departures as the seed; the user can edit from there.
  if (schedule.type === "banded" || schedule.type === "frequency") {
    const weekdayDepartures = computeCustomDepartures(schedule, 1 /* Monday */);
    if (weekdayDepartures.length === 0) return [];

    const firstStop = route.stops[0];
    return sortTimetableTrips(
      weekdayDepartures.map((dep, i) => {
        const departureSec = hhmmToSec(dep);
        return {
          id: `sched-gen-${i}-${dep}`,
          departureSec,
          stopTimes: firstStop
            ? [{ stopId: firstStop.id, stopName: firstStop.name, arrivalSec: departureSec }]
            : [],
        };
      }),
    );
  }

  return [];
}

// ─── Directions API helpers ───────────────────────────────────────────────────

function chunkStops(rows: StopRow[], size = 25): StopRow[][] {
  if (rows.length <= size) return [rows];
  const chunks: StopRow[][] = [];
  let i = 0;
  while (i < rows.length) {
    const end = Math.min(i + size, rows.length);
    chunks.push(rows.slice(i, end));
    if (end === rows.length) break;
    i = end - 1;
  }
  return chunks;
}

async function fetchDirectionsChunk(stops: StopRow[], token: string): Promise<number[]> {
  const coords = stops.map((s) => `${s.lon},${s.lat}`).join(";");
  const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${coords}?access_token=${token}&overview=false`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Directions API ${res.status}`);
  const data = await res.json();
  return (data.routes?.[0]?.legs ?? []).map((l: { duration: number }) => l.duration);
}

// ─── Main component ──────────────────────────────────────────────────────────

export default function ScheduleModal({
  open, initialGoRoute, customRoutes, onSaveSchedule, onClose,
}: ScheduleModalProps) {
  const gtfsOverrides = useGtfsOverrides();
  // ── Route list state ─────────────────────────────────────────────────────
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterTab>("all");
  const [goRoutes, setGoRoutes] = useState<EnrichedRoute[]>(() => initialGoRoute ? [initialGoRoute] : []);
  const [loadingGO, setLoadingGO] = useState(false);

  // ── Selection state ──────────────────────────────────────────────────────
  const [selected, setSelected] = useState<SelectedRoute | null>(null);

  // ── GO route view mode ───────────────────────────────────────────────────
  const [goViewMode, setGoViewMode] = useState<GoViewMode>("departures");

  // ── Departures state (GO routes only) ────────────────────────────────────
  const [deptDay, setDeptDay] = useState(1); // 1 = Monday
  const [deptDirection, setDeptDirection] = useState<number>(0);
  const [deptState, setDeptState] = useState<DeparturesState>({
    status: "idle", directions: [], availableDays: [], isFirstLoad: true,
  });

  // ── Selected departure time (for stop-times tab offset) ──────────────────
  const [selectedDeparture, setSelectedDeparture] = useState<string | null>(null);

  // ── Selected destination / sub-route within a direction ──────────────────
  // e.g. "Kitchener GO" vs "Georgetown GO" on the Kitchener line
  const [selectedDestination, setSelectedDestination] = useState<string | null>(null);

  // ── Stop-times editor state ──────────────────────────────────────────────
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [customTrips, setCustomTrips] = useState<CustomTimetableTrip[]>([]);
  const [selectedCustomTripId, setSelectedCustomTripId] = useState<string | null>(null);

  // ── GO edit state (local override mode) ───────────────────────────────────
  const [goStopTimesEditing, setGoStopTimesEditing] = useState(false);
  const [goDeparturesEditing, setGoDeparturesEditing] = useState(false);
  const [goDeparturesDraft, setGoDeparturesDraft] = useState<string[]>([]);
  const [goDeparturesDirty, setGoDeparturesDirty] = useState(false);
  const [goDeparturesNewTime, setGoDeparturesNewTime] = useState("");

  const hasFetchedIndex = useRef(false);
  const hasPreselectedRoute = useRef(false);
  const [showMobileRoutes, setShowMobileRoutes] = useState(false);

  const encodeDeparturesOverridesFor = useCallback((routeShortName: string, day: number) => {
    const departuresByKey = gtfsOverrides.getDepartureOverridesForRouteDay(routeShortName, day);
    if (Object.keys(departuresByKey).length === 0) return null;
    return encodeOverridesParam({ departuresByKey });
  }, [gtfsOverrides]);

  const encodeStopTimesOverrideFor = useCallback((variantId: string) => {
    const stopOverride = gtfsOverrides.getStopTimesOverride(variantId);
    if (!stopOverride) return null;
    return encodeOverridesParam({ stopTimesByVariantId: { [variantId]: stopOverride } });
  }, [gtfsOverrides]);

  const fetchDeparturesWithOverrides = useCallback(async (
    shortName: string,
    day: number,
    departuresByKeyOverride?: Record<string, string[]>,
  ) => {
    const isFirst = !hasFetchedIndex.current;
    setDeptState((prev) => ({
      ...prev, status: "loading", isFirstLoad: isFirst,
    }));
    try {
      const overrides = departuresByKeyOverride
        ? encodeOverridesParam({ departuresByKey: departuresByKeyOverride })
        : encodeDeparturesOverridesFor(shortName, day);
      const url = overrides
        ? `/api/departures?route=${encodeURIComponent(shortName)}&day=${day}&overrides=${encodeURIComponent(overrides)}`
        : `/api/departures?route=${encodeURIComponent(shortName)}&day=${day}`;
      const res = await fetch(url);
      const data = await res.json();
      hasFetchedIndex.current = true;
      const directions: DepartureDirection[] = data.directions ?? [];
      setDeptState({
        status: "done",
        directions,
        availableDays: data.availableDays ?? [],
        isFirstLoad: false,
      });
      if (directions.length > 0) setDeptDirection(directions[0].directionId);
    } catch {
      setDeptState((prev) => ({
        ...prev, status: "error", error: "Failed to load departures", isFirstLoad: false,
      }));
    }
  }, [encodeDeparturesOverridesFor]);

  // ── Fetch GO routes on open ──────────────────────────────────────────────
  useEffect(() => {
    if (!open) return;
    setLoadingGO(true);
    fetch("/api/routes")
      .then((r) => r.json())
      .then((d) => { setGoRoutes(d.routes ?? []); setLoadingGO(false); })
      .catch(() => setLoadingGO(false));
  }, [open]);

  // ── Auto-set first departure when departures load ─────────────────────────
  useEffect(() => {
    if (deptState.status !== "done") return;
    const dir = deptState.directions.find((d) => d.directionId === deptDirection);
    const dest = selectedDestination
      ? dir?.destinations.find((d) => d.headsign === selectedDestination)
      : dir?.destinations[0]; // dominant destination
    const firstSlot = dest?.departures[0] ?? dir?.departures[0];
    if (firstSlot) setSelectedDeparture(departureSlotKey({ time: firstSlot.time, fromStop: firstSlot.fromStop }));
  }, [deptState.status, deptDirection, selectedDestination]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Fetch departures for a GO route ──────────────────────────────────────
  const fetchDepartures = useCallback(async (shortName: string, day: number) => {
    return fetchDeparturesWithOverrides(shortName, day);
  }, [fetchDeparturesWithOverrides]);

  // ── Fetch leg durations (Mapbox Directions) ───────────────────────────────
  const fetchLegDurations = useCallback(async (rows: StopRow[]) => {
    const token = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN;
    if (!token || rows.length < 2) {
      setEditor((e) => e && { ...e, directionsStatus: "done" });
      return;
    }
    setEditor((e) => e && { ...e, directionsStatus: "loading", legDurations: [] });
    try {
      const chunks = chunkStops(rows, 25);
      const results = await Promise.all(chunks.map((c) => fetchDirectionsChunk(c, token)));
      setEditor((e) => e && { ...e, directionsStatus: "done", legDurations: results.flat() });
    } catch {
      setEditor((e) => e && { ...e, directionsStatus: "error" });
    }
  }, []);

  const fetchGoStopTimesWithOverrides = useCallback(async (
    variantId: string,
    byStopIdOverride?: Record<string, string>,
  ) => {
    setEditor({ rows: [], legDurations: [], directionsStatus: "idle", isDirty: false, isSaving: false });
    try {
      const overrides = byStopIdOverride
        ? encodeOverridesParam({ stopTimesByVariantId: { [variantId]: { byStopId: byStopIdOverride } } })
        : encodeStopTimesOverrideFor(variantId);
      const url = overrides
        ? `/api/schedule?variant_id=${encodeURIComponent(variantId)}&overrides=${encodeURIComponent(overrides)}`
        : `/api/schedule?variant_id=${encodeURIComponent(variantId)}`;
      const res = await fetch(url);
      const data = await res.json();
      const rows: StopRow[] = (data.stops ?? []).map((s: {
        stop_id?: string; stop_name: string; lat: number; lon: number; sequence: number; estimated_time: string;
      }) => ({
        stopId: s.stop_id ?? String(s.sequence), name: s.stop_name,
        lat: s.lat, lon: s.lon, sequence: s.sequence, timeHHMM: s.estimated_time,
      }));
      setEditor({ rows, legDurations: [], directionsStatus: "idle", isDirty: false, isSaving: false });
      fetchLegDurations(rows);
    } catch {
      // ignore
    }
  }, [encodeStopTimesOverrideFor, fetchLegDurations]);

  const fetchGoStopTimes = useCallback(async (variantId: string) => {
    return fetchGoStopTimesWithOverrides(variantId);
  }, [fetchGoStopTimesWithOverrides]);

  // ── Select a route ────────────────────────────────────────────────────────
  const handleSelectRoute = useCallback(async (sel: SelectedRoute) => {
    setSelected(sel);
    setEditor(null);
    setSelectedDeparture(null);
    setSelectedDestination(null);
    setCustomTrips([]);
    setSelectedCustomTripId(null);
    setGoStopTimesEditing(false);
    setGoDeparturesEditing(false);
    setGoDeparturesDraft([]);
    setGoDeparturesDirty(false);
    setGoDeparturesNewTime("");

    if (sel.kind === "go") {
      setGoViewMode("departures");
      fetchDepartures(sel.route.short_name, deptDay);
    } else {
      setEditor({ rows: [], legDurations: [], directionsStatus: "idle", isDirty: false, isSaving: false });

      const trips = normalizeTimetableTrips(sel.route);
      const activeTrip = trips[0] ?? null;
      const rows = activeTrip ? rowsForTimetableTrip(sel.route, activeTrip) : blankRowsForRoute(sel.route);
      setCustomTrips(trips);
      setSelectedCustomTripId(activeTrip?.id ?? null);

      // Mark dirty when trips were auto-generated from a banded/frequency schedule
      // (they haven't been saved as a timetable yet, so Save should be enabled)
      const schedType = sel.route.schedule?.type;
      const isGeneratedFromFreq = trips.length > 0 && (schedType === "banded" || schedType === "frequency");

      setEditor({ rows, legDurations: [], directionsStatus: "idle", isDirty: isGeneratedFromFreq, isSaving: false });
      fetchLegDurations(rows);
    }
  }, [deptDay, fetchDepartures, fetchLegDurations]);

  useEffect(() => {
    if (!open || !initialGoRoute || hasPreselectedRoute.current) return;
    hasPreselectedRoute.current = true;
    void handleSelectRoute({
      kind: "go",
      route: initialGoRoute,
      variantId: initialGoRoute.variants[0]?.variant_id ?? "",
    });
  }, [open, initialGoRoute, handleSelectRoute]);

  // ── Variant change (GO only) ──────────────────────────────────────────────
  const handleVariantChange = useCallback(async (variantId: string) => {
    if (selected?.kind !== "go") return;
    const newSel: SelectedRoute = { kind: "go", route: selected.route, variantId };
    setSelected(newSel);
    setSelectedDeparture(null);
    if (goViewMode === "stoptimes") {
      setGoStopTimesEditing(false);
      fetchGoStopTimes(variantId);
    }
  }, [selected, goViewMode, fetchGoStopTimes]);

  // ── Switch GO view mode ───────────────────────────────────────────────────
  const handleGoViewModeChange = useCallback(async (mode: GoViewMode) => {
    setGoViewMode(mode);
    if (mode === "departures" && selected?.kind === "go") {
      if (deptState.status !== "done") {
        fetchDepartures(selected.route.short_name, deptDay);
      }
      return;
    }
    if (mode === "stoptimes" && selected?.kind === "go") {
      // Pick the best-matching variant for the currently selected destination
      let variantId = (selected as { kind: "go"; variantId: string }).variantId;
      if (selectedDestination) {
        const dest = selectedDestination.toLowerCase().replace(/\s+go\b/g, "").trim();
        const match = selected.route.variants.find((v) =>
          v.direction_id === deptDirection &&
          (v.label.toLowerCase().includes(dest) || dest.includes(v.label.toLowerCase().replace(/.*to\s*/i, "")))
        );
        if (match) {
          variantId = match.variant_id;
          setSelected({ kind: "go", route: selected.route, variantId });
        }
      }

      if (!editor) {
        setGoStopTimesEditing(false);
        fetchGoStopTimes(variantId);
      }
    }
  }, [selected, editor, deptState.status, deptDay, deptDirection, selectedDestination, fetchDepartures, fetchGoStopTimes]);

  // ── Day change ────────────────────────────────────────────────────────────
  const handleDayChange = useCallback((day: number) => {
    setDeptDay(day);
    setSelectedDeparture(null);
    setSelectedDestination(null);
    setGoDeparturesEditing(false);
    setGoDeparturesDirty(false);
    setGoDeparturesDraft([]);
    setGoDeparturesNewTime("");
    if (selected?.kind === "go") {
      fetchDepartures(selected.route.short_name, day);
    }
  }, [selected, fetchDepartures]);

  // ── Direction change ──────────────────────────────────────────────────────
  const handleDirectionChange = useCallback((dir: number) => {
    setDeptDirection(dir);
    setSelectedDeparture(null);
    setSelectedDestination(null);
    setGoDeparturesEditing(false);
    setGoDeparturesDirty(false);
    setGoDeparturesDraft([]);
    setGoDeparturesNewTime("");
  }, []);

  const selectedCustomTrip = useMemo(
    () => customTrips.find((trip) => trip.id === selectedCustomTripId) ?? null,
    [customTrips, selectedCustomTripId],
  );

  useEffect(() => {
    if (selected?.kind !== "custom" || !editor || !selectedCustomTripId) return;
    if (
      editor.directionsStatus !== "done" ||
      editor.legDurations.length === 0 ||
      editor.legDurations.length < editor.rows.length - 1
    ) return;
    const firstTime = editor.rows[0]?.timeHHMM;
    const needsCascade = editor.rows.slice(1).some((row) => row.timeHHMM === null);
    if (!firstTime || !needsCascade) return;

    const rows = cascadeRowsFromIndex(editor.rows, 0, firstTime, editor.legDurations);
    setEditor({ ...editor, rows });
    setCustomTrips((prev) => sortTimetableTrips(prev.map((trip) => (
      trip.id === selectedCustomTripId
        ? { ...trip, stopTimes: rowsToStopTimes(rows) }
        : trip
    ))));
  }, [editor, selected, selectedCustomTripId]);

  // ── Time edit + cascade ───────────────────────────────────────────────────
  const handleTimeEdit = useCallback((rowIndex: number, newHHMM: string) => {
    if (!editor) return;
    const rows = cascadeRowsFromIndex(editor.rows, rowIndex, newHHMM, editor.legDurations);
    setEditor({ ...editor, rows, isDirty: true });

    if (selected?.kind === "custom" && selectedCustomTripId) {
      const stopTimes = rowsToStopTimes(rows);
      const departureSec = stopTimes[0]?.arrivalSec ?? hhmmToSec(newHHMM);
      setCustomTrips((prev) => sortTimetableTrips(prev.map((trip) => (
        trip.id === selectedCustomTripId
          ? { ...trip, departureSec, stopTimes }
          : trip
      ))));
    }
  }, [editor, selected, selectedCustomTripId]);

  // ── Current direction object (GO departures) ──────────────────────────────
  // Defined before any callbacks that reference it to avoid TDZ at runtime.
  const currentDir = useMemo(
    () => deptState.directions.find((d) => d.directionId === deptDirection) ?? null,
    [deptState.directions, deptDirection],
  );

  const activeGoHeadsign = useMemo(() => {
    if (!currentDir) return null;
    return selectedDestination ?? currentDir.destinations[0]?.headsign ?? currentDir.headsign ?? null;
  }, [currentDir, selectedDestination]);

  const handleGoSaveStopTimesOverride = useCallback(async () => {
    if (selected?.kind !== "go" || !editor) return;
    const variantId = selected.variantId;
    const byStopId: Record<string, string> = {};
    for (const row of editor.rows) {
      if (row.timeHHMM) byStopId[row.stopId] = row.timeHHMM;
    }
    gtfsOverrides.setVariantStopTimesOverride(variantId, { byStopId });
    toast.success("GTFS override saved");
    setGoStopTimesEditing(false);
    // Re-fetch using the just-saved override to avoid stale state
    await fetchGoStopTimesWithOverrides(variantId, byStopId);
  }, [selected, editor, gtfsOverrides, fetchGoStopTimesWithOverrides]);

  const handleGoDiscardStopTimesEdits = useCallback(async () => {
    if (selected?.kind !== "go") return;
    setGoStopTimesEditing(false);
    await fetchGoStopTimes(selected.variantId);
  }, [selected, fetchGoStopTimes]);

  const seedGoDeparturesDraft = useCallback(() => {
    if (selected?.kind !== "go") return;
    if (!currentDir || !activeGoHeadsign) return;
    const dest = currentDir.destinations.find((d) => d.headsign === activeGoHeadsign);
    const times = (dest?.departures ?? []).map((d) => d.time);
    setGoDeparturesDraft(times);
    setGoDeparturesDirty(false);
    setGoDeparturesNewTime("");
  }, [selected, currentDir, activeGoHeadsign]);

  const handleGoToggleDeparturesEdit = useCallback(() => {
    setGoDeparturesEditing((prev) => {
      const next = !prev;
      if (next) seedGoDeparturesDraft();
      else {
        setGoDeparturesDraft([]);
        setGoDeparturesDirty(false);
        setGoDeparturesNewTime("");
      }
      return next;
    });
  }, [seedGoDeparturesDraft]);

  const handleGoSaveDeparturesOverride = useCallback(async () => {
    if (selected?.kind !== "go") return;
    if (!activeGoHeadsign) return;
    const routeShortName = selected.route.short_name;
    const normalized = normalizeTimes(goDeparturesDraft);
    gtfsOverrides.setDepartureOverride(
      { routeShortName, dayOfWeek: deptDay, directionId: deptDirection, headsign: activeGoHeadsign },
      normalized,
    );
    toast.success("Departures override saved");
    setGoDeparturesEditing(false);
    setGoDeparturesDirty(false);
    setGoDeparturesNewTime("");
    // Re-fetch using the just-saved override to avoid stale state
    await fetchDeparturesWithOverrides(routeShortName, deptDay, {
      [`${routeShortName}|${deptDay}|${deptDirection}|${activeGoHeadsign}`]: normalized,
    });
  }, [
    selected,
    activeGoHeadsign,
    gtfsOverrides,
    deptDay,
    deptDirection,
    goDeparturesDraft,
    fetchDeparturesWithOverrides,
  ]);

  const handleGoDiscardDeparturesEdits = useCallback(() => {
    seedGoDeparturesDraft();
  }, [seedGoDeparturesDraft]);

  const handleCustomSelectTrip = useCallback((tripId: string) => {
    if (selected?.kind !== "custom" || !editor) return;
    const trip = customTrips.find((t) => t.id === tripId);
    if (!trip) return;
    setSelectedCustomTripId(trip.id);
    setEditor({
      ...editor,
      rows: rowsForTimetableTrip(selected.route, trip),
      isSaving: false,
    });
  }, [customTrips, editor, selected]);

  const handleCustomAddDeparture = useCallback((time: string) => {
    if (selected?.kind !== "custom") return;
    if (selected.route.stops.length === 0) {
      toast.error("Add stops before scheduling this route");
      return;
    }
    const departureSec = hhmmToSec(time);
    if (customTrips.some((trip) => trip.departureSec === departureSec)) {
      toast.error("That departure time already exists");
      return;
    }

    const sourceRows = editor?.rows.length
      ? editor.rows
      : blankRowsForRoute(selected.route);
    const shiftedRows = selectedCustomTrip
      ? shiftRowsToDeparture(sourceRows, departureSec)
      : cascadeRowsFromIndex(sourceRows, 0, time, editor?.legDurations ?? []);
    const trip: CustomTimetableTrip = {
      id: makeTimetableTripId(departureSec),
      departureSec,
      stopTimes: rowsToStopTimes(shiftedRows),
    };

    setCustomTrips((prev) => sortTimetableTrips([...prev, trip]));
    setSelectedCustomTripId(trip.id);
    setEditor({
      rows: shiftedRows,
      legDurations: editor?.legDurations ?? [],
      directionsStatus: editor?.directionsStatus ?? "idle",
      isDirty: true,
      isSaving: false,
    });
    toast.success("Timing added");
  }, [customTrips, editor, selected, selectedCustomTrip]);

  const handleCustomUpdateDeparture = useCallback((time: string) => {
    if (!time) return;
    if (selected?.kind !== "custom" || !selectedCustomTrip || !editor) return;
    const departureSec = hhmmToSec(time);
    if (customTrips.some((trip) => trip.id !== selectedCustomTrip.id && trip.departureSec === departureSec)) {
      toast.error("That departure time already exists");
      return;
    }

    const shiftedRows = shiftRowsToDeparture(editor.rows, departureSec);
    const updatedTrip: CustomTimetableTrip = {
      ...selectedCustomTrip,
      departureSec,
      stopTimes: rowsToStopTimes(shiftedRows),
    };
    setCustomTrips((prev) => sortTimetableTrips(prev.map((trip) => (
      trip.id === selectedCustomTrip.id ? updatedTrip : trip
    ))));
    setEditor({ ...editor, rows: shiftedRows, isDirty: true });
  }, [customTrips, editor, selected, selectedCustomTrip]);

  const handleCustomDeleteDeparture = useCallback((tripId: string) => {
    if (selected?.kind !== "custom" || !editor) return;
    const nextTrips = sortTimetableTrips(customTrips.filter((trip) => trip.id !== tripId));
    const nextTrip = tripId === selectedCustomTripId
      ? nextTrips.find((trip) => trip.departureSec >= (selectedCustomTrip?.departureSec ?? 0)) ?? nextTrips[0] ?? null
      : selectedCustomTrip;
    const nextRows = nextTrip ? rowsForTimetableTrip(selected.route, nextTrip) : blankRowsForRoute(selected.route);

    setCustomTrips(nextTrips);
    setSelectedCustomTripId(nextTrip?.id ?? null);
    setEditor({ ...editor, rows: nextRows, isDirty: true, isSaving: false });
    toast.success("Timing deleted");
  }, [customTrips, editor, selected, selectedCustomTrip, selectedCustomTripId]);

  // ── Save ──────────────────────────────────────────────────────────────────
  const handleSave = useCallback(() => {
    if (selected?.kind !== "custom" || !editor) return;
    setEditor((e) => e && { ...e, isSaving: true });
    const mergedTrips = sortTimetableTrips(customTrips.map((trip) => {
      if (trip.id !== selectedCustomTripId) return trip;
      const stopTimes = rowsToStopTimes(editor.rows);
      return {
        ...trip,
        departureSec: stopTimes[0]?.arrivalSec ?? trip.departureSec,
        stopTimes,
      };
    }));
    const firstTrip = mergedTrips[0];
    const schedule: CustomSchedule = {
      ...(selected.route.schedule ?? defaultBandedSchedule()),
      type: "timetable",
      timetableTrips: mergedTrips,
      fixedDepartures: mergedTrips.map((trip) => secToHHMM(trip.departureSec)),
      stopTimes: firstTrip?.stopTimes ?? [],
      firstDepartureSec: firstTrip?.departureSec,
      direction: "one-way",
    };
    onSaveSchedule(selected.route.id, schedule);
    setCustomTrips(mergedTrips);
    setSelected({ kind: "custom", route: { ...selected.route, schedule } });
    setEditor((e) => e && { ...e, isDirty: false, isSaving: false });
  }, [customTrips, selected, editor, onSaveSchedule, selectedCustomTripId]);

  // ── Departure-offset rows for GO stop-times view ──────────────────────────
  // When a departure time is selected in the dropdown, shift all stop times
  // by the difference (selectedDeparture - firstStopBaseTime).
  const shiftedRows = useMemo<StopRow[]>(() => {
    if (!editor || !editor.rows.length) return editor?.rows ?? [];
    if (!selectedDeparture) return editor.rows;
    const baseFirst = editor.rows[0]?.timeHHMM;
    if (!baseFirst) return editor.rows;
    const selectedTime = departureSlotTime(selectedDeparture);
    if (!selectedTime) return editor.rows;
    const offset = hhmmToSec(selectedTime) - hhmmToSec(baseFirst);
    if (offset === 0) return editor.rows;
    return editor.rows.map((row) => ({
      ...row,
      timeHHMM: row.timeHHMM ? secToHHMM(hhmmToSec(row.timeHHMM) + offset) : null,
    }));
  }, [editor, selectedDeparture]);

  // ── Departures for the stop-times tab dropdown (filtered by destination) ──
  const currentDirDepartures = useMemo(() => {
    if (!currentDir) return [];
    if (selectedDestination) {
      return currentDir.destinations
        .find((d) => d.headsign === selectedDestination)?.departures ?? [];
    }
    return currentDir.departures;
  }, [currentDir, selectedDestination]);

  // ── Origin stop for the current direction / destination ───────────────────
  // For direction 0 (outbound) the service starts at from_stop; for direction 1
  // (inbound) it starts from the terminus (to_stop).  For specific sub-routes
  // (e.g. 30A starting at Bramalea) the first stop comes from the stop-times
  // data once loaded, falling back to from_stop/to_stop.
  const originStop = useMemo(() => {
    if (selected?.kind !== "go") return undefined;
    // If stop-times editor is loaded, the first row's name IS the actual origin
    if (editor && editor.rows.length > 0) return editor.rows[0].name;
    return deptDirection === 0 ? selected.route.from_stop : selected.route.to_stop;
  }, [selected, deptDirection, editor]);

  // ── Filtered route list ───────────────────────────────────────────────────
  const q = search.toLowerCase();
  const filteredGO = goRoutes.filter((r) => {
    if (filter === "trains" && !r.is_rail) return false;
    if (filter === "buses" && r.is_rail) return false;
    if (filter === "mine") return false;
    if (q) {
      const lineInfo = GO_RAIL_LINES[r.short_name];
      return (lineInfo?.name ?? r.long_name).toLowerCase().includes(q) || r.short_name.toLowerCase().includes(q);
    }
    return true;
  });
  const filteredCustom = customRoutes.filter((r) => {
    if (filter === "trains" || filter === "buses") return false;
    if (q) return (r.name || "Custom route").toLowerCase().includes(q);
    return true;
  });

  if (!open) return null;

  const showRouteList = !selected || showMobileRoutes;

  return (
    <Drawer
      isOpen={open}
      onOpenChange={(isOpen) => { if (!isOpen) onClose(); }}
      label="Schedule editor"
      side="end"
      hasScrim={false}
      width="min(880px, calc(100vw - 1rem))"
      padding={0}
    >
      <div className="flex h-full flex-col overflow-hidden">
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-2">
          <h2 className="text-base font-medium">Timetables</h2>
          <div className="flex items-center gap-1">
            {selected && (
              <Button
                label={showMobileRoutes ? "Back to timetable" : "Choose another route"}
                icon={<ListIcon aria-hidden />}
                variant="ghost"
                size="sm"
                className="md:hidden"
                onClick={() => setShowMobileRoutes((value) => !value)}
              >
                {showMobileRoutes ? "Timetable" : "Routes"}
              </Button>
            )}
            <IconButton
              label="Close timetable"
              icon={<X aria-hidden />}
              variant="ghost"
              size="sm"
              data-autofocus="timetable-close"
              onClick={onClose}
            />
          </div>
        </header>
        <div className="flex min-h-0 flex-1">

        {/* ── Left sidebar ────────────────────────────────────────────────── */}
        <RouteSidebar
          hideOnMobile={!showRouteList}
          filter={filter}
          search={search}
          loadingGO={loadingGO}
          filteredGO={filteredGO}
          filteredCustom={filteredCustom}
          selected={selected}
          onFilterChange={setFilter}
          onSearchChange={setSearch}
          onSelectRoute={(route) => { setShowMobileRoutes(false); void handleSelectRoute(route); }}
        />

        {/* ── Right panel ─────────────────────────────────────────────────── */}
        <div className={`min-w-0 flex-1 flex-col overflow-y-auto ${showRouteList ? "hidden md:flex" : "flex"}`}>
          {!selected ? (
            <EmptyState title="Select a route" description="Choose a GO Transit or custom route to view its timetable." icon={<CalendarDays aria-hidden />} />
          ) : selected.kind === "go" ? (
            <>
              <GoEditorHeader
                selected={selected as { kind: "go"; route: EnrichedRoute; variantId: string }}
                viewMode={goViewMode}
                onViewModeChange={handleGoViewModeChange}
                onVariantChange={handleVariantChange}
              />

              {goViewMode === "departures" ? (
                <DeparturesView
                  route={selected.route}
                  deptState={deptState}
                  deptDay={deptDay}
                  deptDirection={deptDirection}
                  selectedDestination={selectedDestination}
                  originStop={originStop}
                  editing={goDeparturesEditing}
                  draftTimes={goDeparturesDraft}
                  activeHeadsign={activeGoHeadsign}
                  onDayChange={handleDayChange}
                  onDirectionChange={handleDirectionChange}
                  onDestinationChange={setSelectedDestination}
                  onToggleEdit={handleGoToggleDeparturesEdit}
                  onDraftTimesChange={(times) => {
                    setGoDeparturesDraft(times);
                    setGoDeparturesDirty(true);
                  }}
                  onAddTime={(time) => {
                    if (!time) return;
                    setGoDeparturesDraft((prev) => normalizeTimes([...prev, time]));
                    setGoDeparturesDirty(true);
                    setGoDeparturesNewTime("");
                  }}
                  newTime={goDeparturesNewTime}
                  onNewTimeChange={setGoDeparturesNewTime}
                  onSaveEdits={handleGoSaveDeparturesOverride}
                  onDiscardEdits={handleGoDiscardDeparturesEdits}
                  canSave={goDeparturesDirty}
                />
              ) : (
                <>
                  {editor && editor.rows.length > 0 ? (
                    <>
                      {/* Departure selector toolbar */}
                      <DepartureSelector
                        departures={currentDirDepartures}
                        directions={deptState.directions}
                        routeShortName={selected.route.short_name}
                        lineFromStop={selected.route.from_stop}
                        lineToStop={selected.route.to_stop}
                        selectedDeparture={selectedDeparture}
                        selectedDirection={deptDirection}
                        selectedDestination={selectedDestination}
                        originStop={originStop}
                        onSelectDeparture={setSelectedDeparture}
                        onSelectDirection={handleDirectionChange}
                        onDestinationChange={setSelectedDestination}
                      />
                      <GoStopTimesEditBar
                        editing={goStopTimesEditing}
                        isDirty={!!editor?.isDirty}
                        onToggle={() => setGoStopTimesEditing((v) => !v)}
                        onSave={handleGoSaveStopTimesOverride}
                        onDiscard={handleGoDiscardStopTimesEdits}
                      />
                      <StopTimesTable
                        rows={shiftedRows}
                        directionsStatus={editor.directionsStatus}
                        isReadOnly={!goStopTimesEditing}
                        onTimeEdit={handleTimeEdit}
                      />
                    </>
                  ) : (
                    <div className="flex-1 flex items-center justify-center text-sm text-[var(--landing-faint)]">
                      <Loader2 className="w-4 h-4 animate-spin mr-2" /> Loading stop times…
                    </div>
                  )}
                  <div className="px-4 py-2 border-t border-[var(--landing-border)] bg-[var(--landing-wash)] flex items-center gap-2 text-[10px] text-[var(--landing-faint)]">
                    <Lock className="w-3 h-3" />
                    GO Transit · editable via local overrides · based on GTFS scheduled times
                  </div>
                </>
              )}
            </>
          ) : (
            <>
              <CustomEditorHeader route={(selected as { kind: "custom"; route: CustomRoute }).route} />
              {editor && editor.rows.length > 0 ? (
                <>
                  <CustomDepartureSelector
                    route={(selected as { kind: "custom"; route: CustomRoute }).route}
                    trips={customTrips}
                    selectedTripId={selectedCustomTripId}
                    firstStopName={editor.rows[0]?.name}
                    lastStopName={editor.rows[editor.rows.length - 1]?.name}
                    deptDay={deptDay}
                    onDayChange={handleDayChange}
                    onSelectTrip={handleCustomSelectTrip}
                    onAddDeparture={handleCustomAddDeparture}
                    onUpdateDeparture={handleCustomUpdateDeparture}
                    onDeleteDeparture={handleCustomDeleteDeparture}
                  />
                  <StopTimesTable
                    rows={editor.rows}
                    directionsStatus={editor.directionsStatus}
                    isReadOnly={customTrips.length === 0}
                    onTimeEdit={handleTimeEdit}
                  />
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center text-sm text-[var(--landing-faint)]">
                  {editor?.rows.length === 0
                    ? <><Loader2 className="w-4 h-4 animate-spin mr-2" /> Loading stops…</>
                    : <p className="text-center max-w-xs">This route has no stops yet. Add stops in the Design panel first.</p>
                  }
                </div>
              )}
              <EditorFooter selected={selected} editor={editor} onSave={handleSave} />
            </>
          )}
        </div>
        </div>
      </div>
    </Drawer>
  );
}

// ─── RouteSidebar ─────────────────────────────────────────────────────────────

function RouteSidebar({
  filter, search, loadingGO, filteredGO, filteredCustom, selected, hideOnMobile,
  onFilterChange, onSearchChange, onSelectRoute,
}: {
  filter: FilterTab; search: string; loadingGO: boolean;
  filteredGO: EnrichedRoute[]; filteredCustom: CustomRoute[];
  selected: SelectedRoute | null;
  hideOnMobile: boolean;
  onFilterChange: (f: FilterTab) => void;
  onSearchChange: (q: string) => void;
  onSelectRoute: (sel: SelectedRoute) => void;
}) {
  return (
    <aside aria-label="Timetable routes" className={`w-full shrink-0 flex-col border-border bg-surface-sunken md:w-64 md:border-r ${hideOnMobile ? "hidden md:flex" : "flex"}`}>
      <div className="grid gap-2 p-3">
        <TextInput
          label="Search timetable routes"
          isLabelHidden
          placeholder="Search routes…"
          startIcon={<Search aria-hidden />}
          value={search}
          onChange={onSearchChange}
          size="sm"
          width="100%"
        />
        <div className="grid grid-cols-4 gap-1" role="group" aria-label="Filter timetable routes">
          {(["all", "trains", "buses", "mine"] as FilterTab[]).map((tab) => (
            <Button
              key={tab}
              label={tab === "mine" ? "Mine" : tab === "all" ? "All" : tab === "trains" ? "Train" : "Bus"}
              aria-pressed={filter === tab}
              variant={filter === tab ? "primary" : "ghost"}
              size="sm"
              className="min-w-0 px-1"
              onClick={() => onFilterChange(tab)}
            />
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {loadingGO && (
          <div className="flex items-center gap-2 px-2 py-4 text-xs text-[var(--landing-faint)]">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading routes…
          </div>
        )}

        {filteredGO.length > 0 && (
          <List aria-label="GO Transit" density="compact" hasDividers>
            {filteredGO.map((route) => {
              const lineInfo = GO_RAIL_LINES[route.short_name];
              const color = lineInfo?.color ?? route.color;
              const name = lineInfo?.name ?? route.long_name;
              const isSel = selected?.kind === "go" && selected.route.route_id === route.route_id;
              return (
                <RouteListItem
                  key={route.route_id}
                  color={color}
                  icon={route.is_rail ? "train" : "bus"}
                  label={name}
                  sublabel={route.from_stop && route.to_stop ? `${route.from_stop} → ${route.to_stop}` : undefined}
                  shortName={!route.is_rail ? route.short_name : undefined}
                  isSelected={isSel}
                  onClick={() => onSelectRoute({ kind: "go", route, variantId: route.variants[0]?.variant_id ?? "" })}
                />
              );
            })}
          </List>
        )}

        {filteredCustom.length > 0 && (
          <List aria-label="My routes" density="compact" hasDividers>
            {filteredCustom.map((route) => {
              const isSel = selected?.kind === "custom" && selected.route.id === route.id;
              return (
                <RouteListItem
                  key={route.id}
                  color={route.color}
                  icon={route.type === "train" ? "train" : "bus"}
                  label={route.name || "Custom route"}
                  sublabel={`${route.stops.length} stop${route.stops.length !== 1 ? "s" : ""}`}
                  isSelected={isSel}
                  onClick={() => onSelectRoute({ kind: "custom", route })}
                />
              );
            })}
          </List>
        )}

        {!loadingGO && filteredGO.length === 0 && filteredCustom.length === 0 && (
          <p className="text-xs text-[var(--landing-faint)] px-2 pt-4">No routes found.</p>
        )}
      </div>
    </aside>
  );
}

// ─── RouteListItem ────────────────────────────────────────────────────────────

function RouteListItem({
  color, icon, label, sublabel, shortName, isSelected, onClick,
}: {
  color: string; icon: "train" | "bus"; label: string; sublabel?: string;
  shortName?: string; isSelected: boolean; onClick: () => void;
}) {
  return (
    <ListItem
      label={label}
      description={sublabel}
      isSelected={isSelected}
      onClick={onClick}
      startContent={
        <span className="grid size-7 place-items-center rounded-sm text-[10px] font-semibold text-white" style={{ backgroundColor: color }}>
          {shortName ?? (icon === "train" ? <Train className="size-4" aria-hidden /> : <Bus className="size-4" aria-hidden />)}
        </span>
      }
    />
  );
}

// ─── GoEditorHeader ───────────────────────────────────────────────────────────

function GoEditorHeader({
  selected, viewMode, onViewModeChange, onVariantChange,
}: {
  selected: { kind: "go"; route: EnrichedRoute; variantId: string };
  viewMode: GoViewMode;
  onViewModeChange: (m: GoViewMode) => void;
  onVariantChange: (variantId: string) => void;
}) {
  const lineInfo = GO_RAIL_LINES[selected.route.short_name];
  const color = lineInfo?.color ?? selected.route.color;
  const name = lineInfo?.name ?? selected.route.long_name;

  return (
    <div className="px-4 pt-3 pb-2 border-b border-[var(--landing-border)]">
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-9 h-9 rounded-none flex-shrink-0 flex items-center justify-center text-white font-semibold text-xs"
            style={{ backgroundColor: color }}
          >
            {selected.route.short_name}
          </div>
          <div className="min-w-0">
            <h3 className="font-[family-name:var(--font-hanken)] text-sm font-medium text-[var(--landing-ink)] truncate leading-tight">{name}</h3>
            {selected.route.from_stop && (
              <p className="text-[11px] text-[var(--landing-faint)] mt-0.5 truncate leading-snug">
                {selected.route.from_stop} → {selected.route.to_stop}
              </p>
            )}
          </div>
        </div>

        <Selector
          label="Service pattern"
          value={selected.variantId}
          onChange={onVariantChange}
          options={[...selected.route.variants]
            .sort((a, b) => (b.weekly_trip_count ?? 0) - (a.weekly_trip_count ?? 0))
            .map((variant) => ({
              value: variant.variant_id,
              label: variant.label,
              description: `${(variant.weekly_trip_count ?? variant.trip_count).toLocaleString()} trips/wk`,
            }))}
          isDisabled={!selected.route.variants.length}
          size="sm"
          width="min(100%, 15rem)"
        />
      </div>

      {/* View mode tabs */}
      <div className="flex gap-0.5 -mb-px">
        <ViewTab
          active={viewMode === "departures"}
          icon={<CalendarDays className="w-3 h-3" />}
          label="Departures"
          onClick={() => onViewModeChange("departures")}
        />
        <ViewTab
          active={viewMode === "stoptimes"}
          icon={<TableProperties className="w-3 h-3" />}
          label="Stop times"
          onClick={() => onViewModeChange("stoptimes")}
        />
      </div>
    </div>
  );
}

function ViewTab({ active, icon, label, onClick }: {
  active: boolean; icon: React.ReactNode; label: string; onClick: () => void;
}) {
  return (
    <Button
      label={label}
      aria-pressed={active}
      variant={active ? "secondary" : "ghost"}
      size="sm"
      icon={icon}
      onClick={onClick}
    />
  );
}

// ─── CustomEditorHeader ───────────────────────────────────────────────────────

function CustomEditorHeader({ route }: { route: CustomRoute }) {
  return (
    <div className="px-4 pt-3 pb-3 border-b border-[var(--landing-border)] flex items-center gap-2.5">
      <div
        className="w-9 h-9 rounded-none flex-shrink-0 flex items-center justify-center text-white font-semibold text-xs"
        style={{ backgroundColor: route.color }}
      >
        {route.type === "train" ? "TR" : "BU"}
      </div>
      <div className="min-w-0">
        <h3 className="font-[family-name:var(--font-hanken)] text-sm font-medium text-[var(--landing-ink)] truncate leading-tight">{route.name || "Custom route"}</h3>
        <p className="text-[11px] text-[var(--landing-faint)] mt-0.5 leading-snug">{route.stops.length} stops · edit departures below</p>
      </div>
    </div>
  );
}

// ─── DepartureSelector ────────────────────────────────────────────────────────
// Toolbar shown in the Stop Times tab: pick destination sub-route + departure time.

function DepartureSelector({
  departures, directions, routeShortName, lineFromStop, lineToStop,
  selectedDeparture, selectedDirection,
  selectedDestination, originStop,
  onSelectDeparture, onSelectDirection, onDestinationChange,
}: {
  departures: { time: string; fromStop?: string }[];
  directions: DepartureDirection[];
  routeShortName: string;
  /** Corridor endpoints (e.g. Union ↔ Kitchener); used for direction labels when branches exist */
  lineFromStop: string;
  lineToStop: string;
  selectedDeparture: string | null;
  selectedDirection: number;
  selectedDestination: string | null;
  originStop?: string;
  onSelectDeparture: (t: string) => void;
  onSelectDirection: (d: number) => void;
  onDestinationChange: (dest: string | null) => void;
}) {
  const currentDir = directions.find((d) => d.directionId === selectedDirection);
  const hasMultipleDestinations = (currentDir?.destinations.length ?? 0) > 1;
  const summaryDestination =
    selectedDestination != null
      ? simplifyTripHeadsign(selectedDestination, routeShortName)
      : hasMultipleDestinations
        ? "All terminals"
        : (currentDir?.destinations[0]
          ? simplifyTripHeadsign(currentDir.destinations[0].headsign, routeShortName)
          : null);

  return (
    <div className="px-4 py-2 border-b border-[var(--landing-border)] bg-[var(--landing-wash)] flex flex-col gap-2">
      <DepartureFilters
        directions={directions}
        routeShortName={routeShortName}
        lineFromStop={lineFromStop}
        lineToStop={lineToStop}
        selectedDirection={selectedDirection}
        selectedDestination={selectedDestination}
        onSelectDirection={onSelectDirection}
        onDestinationChange={onDestinationChange}
      />

      <div className="flex flex-wrap items-end gap-2">
        <Selector
          label="First stop time"
          placeholder="No departures"
          value={selectedDeparture ?? ""}
          onChange={onSelectDeparture}
          options={departures.map((departure) => ({
            value: departureSlotKey(departure),
            label: `${toDisplayTime(departure.time)}${departure.fromStop ? ` · ${departure.fromStop}` : ""}`,
          }))}
          isDisabled={departures.length === 0}
          size="sm"
          width="min(100%, 16rem)"
          hasSearch
        />

        {originStop && summaryDestination && (
          <div
            className="flex items-center gap-1 bg-[var(--landing-elevated)] border border-[var(--landing-border-2)] rounded-none px-2 py-1 max-w-full min-w-0"
            title={
              selectedDestination != null
                ? `${originStop} → ${selectedDestination}`
                : `${originStop} · all branches`
            }
          >
            <MapPin className="w-2.5 h-2.5 text-[var(--landing-faint)] shrink-0" />
            <span className="text-[11px] text-[var(--landing-muted)] font-medium shrink-0">{originStop}</span>
            <span className="text-[11px] text-[var(--landing-faint)] shrink-0" aria-hidden>
              ·
            </span>
            <span className="text-[11px] text-[var(--landing-muted)] truncate min-w-0">{summaryDestination}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function DepartureFilters({
  directions,
  routeShortName,
  lineFromStop,
  lineToStop,
  selectedDirection,
  selectedDestination,
  onSelectDirection,
  onDestinationChange,
}: {
  directions: DepartureDirection[];
  routeShortName: string;
  lineFromStop: string;
  lineToStop: string;
  selectedDirection: number;
  selectedDestination: string | null;
  onSelectDirection: (direction: number) => void;
  onDestinationChange: (destination: string | null) => void;
}) {
  const direction = directions.find((item) => item.directionId === selectedDirection);
  const destinations = direction?.destinations ?? [];
  if (directions.length <= 1 && destinations.length <= 1) return null;

  return (
    <div className="flex flex-wrap gap-2 py-2">
      {directions.length > 1 && (
        <Selector
          label="Direction"
          value={String(selectedDirection)}
          options={directions.map((item) => {
            const { label, title } = directionPillLabel(item, lineFromStop, lineToStop, routeShortName);
            return { value: String(item.directionId), label, description: title === label ? undefined : title };
          })}
          onChange={(value) => onSelectDirection(Number(value))}
          size="sm"
          width="min(100%, 16rem)"
        />
      )}
      {destinations.length > 1 && (
        <Selector
          label="Trip ends at"
          value={selectedDestination ?? "all"}
          options={[
            { value: "all", label: "All terminals", description: `${direction?.departures.length ?? 0} departures` },
            ...destinations.map((item) => ({
              value: item.headsign,
              label: simplifyTripHeadsign(item.headsign, routeShortName),
              description: `${item.departures.length} departures`,
            })),
          ]}
          onChange={(value) => onDestinationChange(value === "all" ? null : value)}
          size="sm"
          width="min(100%, 16rem)"
        />
      )}
    </div>
  );
}

// ─── DeparturesView ───────────────────────────────────────────────────────────

function DeparturesView({
  route, deptState, deptDay, deptDirection, selectedDestination,
  originStop, onDayChange, onDirectionChange, onDestinationChange,
  editing, draftTimes, activeHeadsign,
  onToggleEdit, onDraftTimesChange, onAddTime,
  newTime, onNewTimeChange, onSaveEdits, onDiscardEdits, canSave,
}: {
  route: EnrichedRoute;
  deptState: DeparturesState;
  deptDay: number;
  deptDirection: number;
  selectedDestination: string | null;
  originStop?: string;
  onDayChange: (day: number) => void;
  onDirectionChange: (dir: number) => void;
  onDestinationChange: (dest: string | null) => void;
  editing: boolean;
  draftTimes: string[];
  activeHeadsign: string | null;
  onToggleEdit: () => void;
  onDraftTimesChange: (times: string[]) => void;
  onAddTime: (time: string) => void;
  newTime: string;
  onNewTimeChange: (t: string) => void;
  onSaveEdits: () => void;
  onDiscardEdits: () => void;
  canSave: boolean;
}) {
  const currentDir = deptState.directions.find((d) => d.directionId === deptDirection);

  // Departures to show — filtered by destination if one is selected
  type DepEntry = { time: string; headsign?: string; fromStop?: string };
  const visibleDepartures: DepEntry[] = selectedDestination
    ? (currentDir?.destinations.find((d) => d.headsign === selectedDestination)?.departures ?? [])
    : (currentDir?.destinations.flatMap((d) =>
        d.departures.map((dep): DepEntry => ({
          time: dep.time,
          headsign: d.headsign,
          fromStop: dep.fromStop,
        }))
      ) ?? []).sort((a, b) => a.time.localeCompare(b.time));

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="px-4 py-2 border-b border-border flex items-center gap-1 flex-wrap" role="group" aria-label="Service day">
        {DAY_LABELS.map((label, day) => (
          <Button
            key={day}
            label={DAY_FULL[day]}
            aria-pressed={deptDay === day}
            variant={deptDay === day ? "primary" : "secondary"}
            size="sm"
            onClick={() => onDayChange(day)}
            isDisabled={deptState.status === "loading" || (deptState.status === "done" && !deptState.availableDays.includes(day))}
          >
            {label}
          </Button>
        ))}
      </div>

      {deptState.status === "done" && (
        <div className="px-4">
          <DepartureFilters
            directions={deptState.directions}
            routeShortName={route.short_name}
            lineFromStop={route.from_stop}
            lineToStop={route.to_stop}
            selectedDirection={deptDirection}
            selectedDestination={selectedDestination}
            onSelectDirection={onDirectionChange}
            onDestinationChange={onDestinationChange}
          />
        </div>
      )}

      {/* Edit toolbar (local overrides) */}
      <div className="px-4 py-2 border-b border-[var(--landing-border)] bg-[var(--landing-wash)] flex items-center gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 text-[11px] text-[var(--landing-muted)]">
          <Clock className="w-3 h-3 text-[var(--landing-faint)]" />
          <span className="font-[family-name:var(--landing-mono)] text-[0.6875rem] font-medium uppercase tracking-[0.08em]">Departures</span>
          {activeHeadsign && (
            <span className="text-[var(--landing-faint)]">
              ·{" "}
              <span className="font-medium text-[var(--landing-muted)]" title={activeHeadsign}>
                {simplifyTripHeadsign(activeHeadsign, route.short_name)}
              </span>
            </span>
          )}
        </div>
        <EditActions editing={editing} canSave={canSave} onToggle={onToggleEdit} onSave={onSaveEdits} onDiscard={onDiscardEdits} />
      </div>

      {editing && (
        <div className="border-b border-border p-4">
          <div className="flex flex-wrap items-end gap-2">
            <TextInput label="Add time (HH:MM)" placeholder="07:30" value={newTime} onChange={onNewTimeChange} size="sm" width="9rem" />
            <Button label="Add departure" variant="primary" size="sm" icon={<Plus aria-hidden />} isDisabled={!isServiceTime(newTime)} onClick={() => onAddTime(newTime.trim())} />
            <p className="text-xs text-muted-foreground">Use 24:00 or later for times after midnight. Changes are stored locally.</p>
          </div>

          <div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-1.5">
            {draftTimes.length === 0 ? (
              <p className="col-span-full text-xs text-muted-foreground">No departures. Add a time above.</p>
            ) : draftTimes.map((time) => (
              <div key={time} className="flex items-center gap-1">
                <ServiceTimeInput
                  label={`Departure at ${toDisplayTime(time)}`}
                  value={time}
                  onChange={(value) => onDraftTimesChange(normalizeTimes(draftTimes.map((item) => item === time ? value : item)))}
                />
                <IconButton
                  label={`Remove departure at ${toDisplayTime(time)}`}
                  variant="ghost"
                  size="sm"
                  icon={<Trash2 aria-hidden />}
                  onClick={() => onDraftTimesChange(draftTimes.filter((item) => item !== time))}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Departures list */}
      <div className="flex-1 overflow-y-auto">
        {deptState.status === "loading" && (
          <div className="flex flex-col items-center justify-center py-12 gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-[var(--landing-faint)]" />
            <div className="text-center">
              <p className="text-[13px] font-medium text-[var(--landing-muted)]">Loading schedule…</p>
              {deptState.isFirstLoad && (
                <p className="text-[11px] text-[var(--landing-faint)] mt-0.5 max-w-xs">
                  Building the schedule index for the first time — this takes about 5–10 seconds.
                </p>
              )}
            </div>
          </div>
        )}

        {deptState.status === "error" && (
          <Banner status="error" title={deptState.error ?? "Could not load schedule data."} className="m-4" />
        )}

        {deptState.status === "done" && visibleDepartures.length === 0 && (
          <div className="px-4 py-6 text-[13px] text-[var(--landing-faint)] text-center">
            No departures found for {route.short_name} on {DAY_FULL[deptDay]}s.
          </div>
        )}

        {deptState.status === "done" && visibleDepartures.length > 0 && (
          <div className="px-4 py-2">
            <p className="font-[family-name:var(--landing-mono)] text-[9px] font-medium text-[var(--landing-faint)] uppercase tracking-wide mb-2">
              {visibleDepartures.length} departure{visibleDepartures.length !== 1 ? "s" : ""} · {DAY_FULL[deptDay]}
              {selectedDestination
                ? ` · ${simplifyTripHeadsign(selectedDestination, route.short_name)}`
                : currentDir
                  ? ` · ${simplifyTripHeadsign(currentDir.headsign, route.short_name)}`
                  : ""}
            </p>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2">
              {visibleDepartures.map((dep, i) => (
                <DepartureCard
                  key={`${dep.time}|${dep.headsign ?? ""}|${dep.fromStop ?? ""}|${i}`}
                  time={dep.time}
                  originStop={dep.fromStop ?? originStop}
                  destination={
                    !selectedDestination && dep.headsign
                      ? simplifyTripHeadsign(dep.headsign, route.short_name)
                      : undefined
                  }
                  destinationTitle={!selectedDestination ? dep.headsign : undefined}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── DepartureCard ────────────────────────────────────────────────────────────

function DepartureCard({
  time, originStop, destination, destinationTitle,
}: {
  time: string;
  originStop?: string;
  /** Shown when "All" is selected and cards have mixed destinations */
  destination?: string;
  /** Full GTFS headsign for tooltip when destination is shortened */
  destinationTitle?: string;
}) {
  return (
    <Card padding={2} className="text-center">
      <div title={destinationTitle}>
        <p className="text-xs font-semibold text-[var(--landing-ink)] tabular-nums font-mono leading-none">
          {toDisplayTime(time)}
        </p>
        {originStop && (
          <p className="text-[9px] text-[var(--landing-faint)] mt-1 truncate leading-tight">
            from {originStop}
          </p>
        )}
        {destination && (
          <p className="text-[9px] text-[var(--landing-accent)] font-medium mt-0.5 truncate leading-tight">
            {destination}
          </p>
        )}
      </div>
    </Card>
  );
}

// ─── StopTimesTable ───────────────────────────────────────────────────────────

function StopTimesTable({
  rows, directionsStatus, isReadOnly, onTimeEdit,
}: {
  rows: StopRow[];
  directionsStatus: EditorState["directionsStatus"];
  isReadOnly: boolean;
  onTimeEdit: (index: number, hhmm: string) => void;
}) {
  return (
    <div className="flex-1 overflow-y-auto">
      <Table aria-label="Stop times">
        <TableHeader className="sticky top-0 z-10 bg-surface">
          <TableRow>
            <TableHead className="w-10">#</TableHead>
            <TableHead>Stop name</TableHead>
            <TableHead className="w-32">Departure</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, i) => (
            <StopRowItem
              key={row.stopId + i}
              row={row}
              index={i}
              isReadOnly={isReadOnly}
              directionsLoading={directionsStatus === "loading"}
              onTimeEdit={onTimeEdit}
            />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function StopRowItem({
  row, index, isReadOnly, directionsLoading, onTimeEdit,
}: {
  row: StopRow; index: number; isReadOnly: boolean;
  directionsLoading: boolean;
  onTimeEdit: (index: number, hhmm: string) => void;
}) {
  return (
    <TableRow>
      <TableCell className="tabular-nums">{index + 1}</TableCell>
      <TableCell>{row.name}</TableCell>
      <TableCell>
        {isReadOnly ? (
          <span className={`font-mono tabular-nums ${directionsLoading ? "animate-pulse text-muted-foreground" : ""}`}>
            {row.timeHHMM ? toDisplayTime(row.timeHHMM) : "—"}
          </span>
        ) : (
          <ServiceTimeInput
            label={`Departure at ${row.name}`}
            value={row.timeHHMM ?? ""}
            onChange={(time) => onTimeEdit(index, time)}
          />
        )}
      </TableCell>
    </TableRow>
  );
}

function GoStopTimesEditBar({
  editing,
  isDirty,
  onToggle,
  onSave,
  onDiscard,
}: {
  editing: boolean;
  isDirty: boolean;
  onToggle: () => void;
  onSave: () => void;
  onDiscard: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface-sunken px-4 py-2">
      {editing && <Badge label={isDirty ? "Unsaved changes" : "Editing stop times"} variant="warning" />}
      <EditActions editing={editing} canSave={isDirty} onToggle={onToggle} onSave={onSave} onDiscard={onDiscard} />
    </div>
  );
}

function EditActions({ editing, canSave, onToggle, onSave, onDiscard }: {
  editing: boolean;
  canSave: boolean;
  onToggle: () => void;
  onSave: () => void;
  onDiscard: () => void;
}) {
  return (
    <div className="ml-auto flex flex-wrap items-center gap-1">
      {editing && (
        <>
          <Button label="Discard" variant="ghost" size="sm" onClick={onDiscard} />
          <Button label="Save" variant="primary" size="sm" isDisabled={!canSave} onClick={onSave} />
        </>
      )}
      <Button label={editing ? "Editing" : "Edit"} variant="secondary" size="sm" aria-pressed={editing} onClick={onToggle} />
    </div>
  );
}

function CustomDepartureSelector({
  route,
  trips,
  selectedTripId,
  firstStopName,
  lastStopName,
  deptDay,
  onDayChange,
  onSelectTrip,
  onAddDeparture,
  onUpdateDeparture,
  onDeleteDeparture,
}: {
  route: CustomRoute;
  trips: CustomTimetableTrip[];
  selectedTripId: string | null;
  firstStopName?: string;
  lastStopName?: string;
  deptDay: number;
  onDayChange: (day: number) => void;
  onSelectTrip: (tripId: string) => void;
  onAddDeparture: (time: string) => void;
  onUpdateDeparture: (time: string) => void;
  onDeleteDeparture: (tripId: string) => void;
}) {
  const [newDeparture, setNewDeparture] = useState("");
  const selectedTrip = trips.find((trip) => trip.id === selectedTripId) ?? null;
  // Trips have the "sched-gen-" prefix when they were auto-expanded from a
  // banded/frequency schedule — show a hint so the user knows what to expect
  const isFromFreqExpansion = trips.length > 0 && trips.every((t) => t.id.startsWith("sched-gen-"));
  const legacyDepartures = useMemo(
    () => computeCustomDepartures(route.schedule, deptDay),
    [route.schedule, deptDay],
  );
  const activeDays = useMemo(() => {
    const days: number[] = [];
    for (let d = 0; d <= 6; d++) {
      if (computeCustomDepartures(route.schedule, d).length > 0) days.push(d);
    }
    return days;
  }, [route.schedule]);
  const showLegacySeeds = trips.length === 0 && legacyDepartures.length > 0;

  const handleAdd = () => {
    if (!isServiceTime(newDeparture)) return;
    onAddDeparture(newDeparture.trim());
    setNewDeparture("");
  };

  return (
    <div className="flex flex-col gap-3 border-b border-border bg-surface-sunken px-4 py-3">
      {showLegacySeeds && activeDays.length > 1 && (
        <Selector
          label="Service day"
          value={String(deptDay)}
          onChange={(value) => onDayChange(Number(value))}
          options={activeDays.map((day) => ({ value: String(day), label: DAY_FULL[day] }))}
          size="sm"
        />
      )}

      {firstStopName && (
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <MapPin className="size-3" aria-hidden />
          {firstStopName}
          {lastStopName && lastStopName !== firstStopName && <><ArrowRight className="size-3" aria-hidden />{lastStopName}</>}
        </p>
      )}

      {isFromFreqExpansion && (
        <Banner status="info" title="Timings from your frequency settings" description="Select a trip to adjust its stop times." />
      )}

      {trips.length > 0 ? (
        <Selector
          label="Selected departure"
          value={selectedTripId ?? ""}
          options={trips.map((trip) => ({ value: trip.id, label: toDisplayTime(secToHHMM(trip.departureSec)) }))}
          onChange={onSelectTrip}
          width="100%"
          size="sm"
          hasSearch
        />
      ) : (
        <p className="text-xs text-muted-foreground">No custom timings yet. Add one to start scheduling this route.</p>
      )}

      {showLegacySeeds && (
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Use an existing departure">
          {legacyDepartures.slice(0, 14).map((time) => (
            <Button key={time} label={toDisplayTime(time)} variant="secondary" size="sm" onClick={() => onAddDeparture(time)} />
          ))}
          {legacyDepartures.length > 14 && <span className="text-xs text-muted-foreground">+{legacyDepartures.length - 14} more</span>}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <TextInput label="Add timing (HH:MM)" placeholder="07:30" value={newDeparture} onChange={setNewDeparture} size="sm" width="9rem" />
        <Button label="Add departure" variant="primary" size="sm" icon={<Plus aria-hidden />} isDisabled={!isServiceTime(newDeparture)} onClick={handleAdd} />
      </div>
      {selectedTrip && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Change selected time</span>
          <div className="w-24">
            <ServiceTimeInput label="Change selected time" value={secToHHMM(selectedTrip.departureSec)} onChange={onUpdateDeparture} />
          </div>
          <Button label="Delete departure" variant="destructive" icon={<Trash2 aria-hidden />} size="sm" onClick={() => onDeleteDeparture(selectedTrip.id)} />
        </div>
      )}
    </div>
  );
}

// ─── EditorFooter ─────────────────────────────────────────────────────────────

function EditorFooter({
  selected, editor, onSave,
}: {
  selected: SelectedRoute; editor: EditorState | null; onSave: () => void;
}) {
  if (selected.kind === "go") return null;
  const hasTimetable = (selected as { kind: "custom"; route: CustomRoute }).route.schedule?.type === "timetable";
  return (
    <div className="px-4 py-2 border-t border-[var(--landing-border)] flex items-center justify-between gap-2">
      <div className="text-[11px] text-[var(--landing-faint)] flex items-center gap-2 flex-wrap min-w-0">
        {editor?.isDirty && (
          <span className="text-[var(--landing-amber)] font-medium flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-none bg-[color-mix(in_oklab,var(--landing-amber)_10%,transparent)]0 inline-block shrink-0" /> Unsaved changes
          </span>
        )}
        {!editor?.isDirty && hasTimetable && (
          <span className="text-[var(--landing-accent)] flex items-center gap-1">
            <CheckCircle className="w-3 h-3 shrink-0" /> Timetable saved
          </span>
        )}
        {editor?.directionsStatus === "loading" && (
          <span className="flex items-center gap-1">
            <Loader2 className="w-3 h-3 animate-spin shrink-0" /> Fetching travel times…
          </span>
        )}
        {editor?.directionsStatus === "done" && (
          <span className="flex items-center gap-1 text-[var(--landing-accent)]">
            <CheckCircle className="w-3 h-3 shrink-0" /> Travel times ready · editing cascades forward
          </span>
        )}
      </div>
      <Button
        label="Save schedule"
        variant="primary"
        size="sm"
        onClick={onSave}
        isDisabled={!editor?.isDirty || editor.isSaving}
        isLoading={editor?.isSaving}
      />
    </div>
  );
}
