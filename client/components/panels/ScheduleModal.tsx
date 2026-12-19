"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import {
  X, Search, Train, Bus, ChevronDown, Clock, AlertCircle,
  Loader2, CheckCircle, Lock, CalendarDays, TableProperties,
  ArrowRight, MapPin, Plus, Trash2,
} from "lucide-react";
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

  const panelRef = useRef<HTMLDivElement>(null);
  const hasFetchedIndex = useRef(false);
  const hasPreselectedRoute = useRef(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement;
    closeButtonRef.current?.focus();
    return () => {
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, [open]);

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

  // ── Keyboard: Escape closes ──────────────────────────────────────────────
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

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

  return createPortal(
    // A docked sheet, not a modal. Schedules is read against the network it
    // belongs to, so covering the map with a full-screen dialog threw away the
    // context and made you find the route again in a second list. There is no
    // backdrop and no aria-modal: the map behind stays visible and usable, and
    // Escape still closes (see the keydown handler above).
    <div className="pointer-events-none fixed inset-y-0 right-0 z-[200] flex items-stretch pb-4 pl-4 pr-4 pt-[72px]">
      <div
        ref={panelRef}
        role="dialog"
        aria-label="Schedule editor"
        className="tf-map-panel pointer-events-auto relative z-10 flex h-full w-[min(880px,calc(100vw-2rem))] overflow-hidden"
      >
        {/* Close */}
        <button
          ref={closeButtonRef}
          type="button"
          aria-label="Close timetable"
          onClick={onClose}
          className="absolute top-3 right-3 z-20 w-8 h-8 rounded-none flex items-center justify-center text-[var(--landing-faint)] hover:text-[var(--landing-ink)] hover:bg-[var(--landing-wash)] transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        {/* ── Left sidebar ────────────────────────────────────────────────── */}
        <RouteSidebar
          hideOnMobile={Boolean(initialGoRoute)}
          filter={filter}
          search={search}
          loadingGO={loadingGO}
          filteredGO={filteredGO}
          filteredCustom={filteredCustom}
          selected={selected}
          onFilterChange={setFilter}
          onSearchChange={setSearch}
          onSelectRoute={handleSelectRoute}
        />

        {/* ── Right panel ─────────────────────────────────────────────────── */}
        <div className="flex-1 flex flex-col min-w-0">
          {!selected ? (
            <EmptyState />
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
    </div>,
    document.body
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
    <div className={`w-64 flex-shrink-0 border-r border-[var(--landing-border)] flex flex-col bg-[var(--landing-wash)] ${hideOnMobile ? "max-md:hidden" : ""}`}>
      <div className="px-3 pt-3 pb-2">
        <h2 className="font-[family-name:var(--landing-mono)] text-[0.6875rem] font-medium uppercase tracking-[0.1em] text-[var(--landing-ink)]">Schedules</h2>
        <p className="text-[11px] text-[var(--landing-faint)] mt-0.5 leading-snug">Pick a route for times & departures</p>
      </div>

      <div className="px-2.5 pb-2">
        <div className="flex items-center gap-2 bg-[var(--landing-elevated)] border border-[var(--landing-border-2)] rounded-none px-2.5 py-1.5">
          <Search className="w-3.5 h-3.5 text-[var(--landing-faint)] flex-shrink-0" />
          <input
            type="text"
            aria-label="Search timetable routes"
            placeholder="Search routes…"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            className="flex-1 text-xs bg-transparent outline-none text-[var(--landing-ink)] placeholder:text-[var(--landing-faint)]"
          />
        </div>
      </div>

      <div className="px-2.5 pb-1.5 flex gap-0.5">
        {(["all", "trains", "buses", "mine"] as FilterTab[]).map((tab) => (
          <button
            key={tab}
            onClick={() => onFilterChange(tab)}
            className={`flex-1 rounded-none py-1 font-[family-name:var(--landing-mono)] text-[10px] font-medium uppercase tracking-[0.06em] transition-colors ${
              filter === tab ? "bg-[var(--landing-accent)] text-white" : "text-[var(--landing-muted)] hover:bg-[var(--landing-wash)]"
            }`}
          >
            {tab === "mine" ? "Mine" : tab === "all" ? "All" : tab === "trains" ? "Train" : "Bus"}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto px-1.5 pb-3">
        {loadingGO && (
          <div className="flex items-center gap-2 px-2 py-4 text-xs text-[var(--landing-faint)]">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading routes…
          </div>
        )}

        {filteredGO.length > 0 && (
          <>
            {filter === "all" && (
              <p className="font-[family-name:var(--landing-mono)] text-[9px] font-medium text-[var(--landing-faint)] uppercase tracking-wider px-2 pt-2 pb-0.5">GO Transit</p>
            )}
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
          </>
        )}

        {filteredCustom.length > 0 && (
          <>
            {filter === "all" && (
              <p className="font-[family-name:var(--landing-mono)] text-[9px] font-medium text-[var(--landing-faint)] uppercase tracking-wider px-2 pt-2 pb-0.5">My routes</p>
            )}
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
          </>
        )}

        {!loadingGO && filteredGO.length === 0 && filteredCustom.length === 0 && (
          <p className="text-xs text-[var(--landing-faint)] px-2 pt-4">No routes found.</p>
        )}
      </div>
    </div>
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
    <button
      onClick={onClick}
      className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-none text-left transition-colors ${
        isSelected ? "bg-[var(--landing-accent)] text-white" : "hover:bg-[var(--landing-wash)] text-[var(--landing-ink)]"
      }`}
    >
      <div
        className="w-7 h-7 rounded-none flex-shrink-0 flex items-center justify-center text-white text-[9px] font-semibold"
        style={{ backgroundColor: color }}
      >
        {shortName
          ? shortName.slice(0, 3)
          : icon === "train"
            ? <Train className="w-4 h-4" />
            : <Bus className="w-4 h-4" />}
      </div>
      <div className="flex-1 min-w-0">
        <p className={`text-[11px] font-semibold truncate leading-tight ${isSelected ? "text-white" : "text-[var(--landing-ink)]"}`}>{label}</p>
        {sublabel && (
          <p className={`text-[9px] truncate mt-0.5 leading-tight ${isSelected ? "text-white/55" : "text-[var(--landing-faint)]"}`}>{sublabel}</p>
        )}
      </div>
    </button>
  );
}

// ─── EmptyState ───────────────────────────────────────────────────────────────

function EmptyState() {
  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center px-8">
      <div className="w-12 h-12 rounded-none bg-[var(--landing-wash)] flex items-center justify-center">
        <Clock className="w-5 h-5 text-[var(--landing-faint)]" />
      </div>
      <div>
        <p className="font-[family-name:var(--font-hanken)] text-base font-medium text-[var(--landing-ink)]">Select a route</p>
        <p className="text-xs text-[var(--landing-faint)] mt-1 max-w-xs">
          Choose a GO Transit or custom route from the sidebar to view its schedule.
        </p>
      </div>
    </div>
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
    <div className="px-4 pt-3 pb-0 border-b border-[var(--landing-border)]">
      <div className="flex items-start justify-between gap-3 pb-3">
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

        {/* Variant picker */}
        <div className="relative flex-shrink-0">
          <select
            value={selected.variantId}
            onChange={(e) => onVariantChange(e.target.value)}
            className="text-[11px] rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-elevated)] pl-2.5 pr-6 py-1 text-[var(--landing-ink)] appearance-none focus:outline-none focus:ring-2 focus:ring-[var(--landing-border-2)] max-w-[200px] truncate"
          >
            {[...selected.route.variants]
              .sort((a, b) => (b.weekly_trip_count ?? 0) - (a.weekly_trip_count ?? 0))
              .map((v) => (
                <option key={v.variant_id} value={v.variant_id}>
                  {v.label} · {(v.weekly_trip_count ?? v.trip_count).toLocaleString()} trips/wk
                </option>
              ))}
          </select>
          <ChevronDown className="w-3 h-3 text-[var(--landing-faint)] absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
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
    <button
      onClick={onClick}
      className={`flex items-center gap-1.5 px-3 py-2 text-[11px] font-semibold border-b-2 transition-colors ${
        active
          ? "border-[var(--landing-accent)] text-[var(--landing-ink)]"
          : "border-transparent text-[var(--landing-faint)] hover:text-[var(--landing-ink)]"
      }`}
    >
      {icon}
      {label}
    </button>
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
      {(directions.length > 1 || hasMultipleDestinations) && (
        <div className="flex flex-col gap-2">
          {directions.length > 1 && (
            <div className="flex flex-col gap-1">
              <span className="font-[family-name:var(--landing-mono)] text-[10px] font-medium text-[var(--landing-faint)] uppercase tracking-wide">
                Direction
              </span>
              <div className="flex flex-wrap gap-1.5">
                {directions.map((dir) => {
                  const { label, title } = directionPillLabel(dir, lineFromStop, lineToStop, routeShortName);
                  return (
                    <button
                      key={dir.directionId}
                      type="button"
                      title={title}
                      onClick={() => onSelectDirection(dir.directionId)}
                      className={`max-w-[min(100%,14rem)] truncate px-2.5 py-1 rounded-none text-[11px] font-semibold transition-colors ${
                        selectedDirection === dir.directionId
                          ? "bg-[var(--landing-accent)] text-white"
                          : "bg-[var(--landing-elevated)] border border-[var(--landing-border-2)] text-[var(--landing-ink)] hover:bg-[var(--landing-wash)]"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {hasMultipleDestinations && (
            <div className="flex flex-col gap-1">
              <span className="font-[family-name:var(--landing-mono)] text-[10px] font-medium text-[var(--landing-faint)] uppercase tracking-wide">
                Trip ends at
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  title="Show departures for every branch on this line"
                  onClick={() => onDestinationChange(null)}
                  className={`px-2.5 py-1 rounded-none text-[11px] font-semibold transition-colors ${
                    selectedDestination === null
                      ? "bg-[var(--landing-accent)] text-white"
                      : "bg-[var(--landing-elevated)] border border-[var(--landing-border-2)] text-[var(--landing-muted)] hover:bg-[var(--landing-wash)]"
                  }`}
                >
                  All
                  <span className="ml-1 opacity-70 font-normal tabular-nums">
                    {currentDir!.departures.length}
                  </span>
                </button>
                {currentDir!.destinations.map((dest) => {
                  const label = simplifyTripHeadsign(dest.headsign, routeShortName);
                  return (
                    <button
                      key={dest.headsign}
                      type="button"
                      title={dest.headsign}
                      onClick={() =>
                        onDestinationChange(
                          selectedDestination === dest.headsign ? null : dest.headsign,
                        )
                      }
                      className={`max-w-[min(100%,12rem)] truncate px-2.5 py-1 rounded-none text-[11px] font-semibold transition-colors ${
                        selectedDestination === dest.headsign
                          ? "bg-[var(--landing-accent)] text-white"
                          : "bg-[var(--landing-elevated)] border border-[var(--landing-border-2)] text-[var(--landing-muted)] hover:bg-[var(--landing-wash)]"
                      }`}
                    >
                      {label}
                      <span className="ml-1 opacity-70 font-normal tabular-nums">
                        {dest.departures.length}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Departure time + route summary */}
      <div className="flex items-center gap-2 flex-wrap">
        <Clock className="w-3 h-3 text-[var(--landing-faint)] shrink-0" />
        <label className="font-[family-name:var(--landing-mono)] text-[10px] font-medium text-[var(--landing-muted)] uppercase tracking-wide whitespace-nowrap">
          First stop time
        </label>
        <div className="relative">
          <select
            value={selectedDeparture ?? ""}
            onChange={(e) => onSelectDeparture(e.target.value)}
            className="text-[11px] rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-elevated)] pl-2.5 pr-6 py-1 text-[var(--landing-ink)] font-mono appearance-none focus:outline-none focus:ring-2 focus:ring-[var(--landing-border-2)] min-w-[100px]"
          >
            {departures.length === 0 && <option value="">No departures</option>}
            {departures.map((dep) => (
              <option key={departureSlotKey(dep)} value={departureSlotKey(dep)}>
                {toDisplayTime(dep.time)}
                {dep.fromStop ? ` · ${dep.fromStop}` : ""}
              </option>
            ))}
          </select>
          <ChevronDown className="w-3 h-3 text-[var(--landing-faint)] absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>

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

  const hasMultipleDestinations = (currentDir?.destinations.length ?? 0) > 1;

  // Origin for each direction: outbound starts at from_stop, inbound at to_stop
  const getOriginForDir = (dirId: number) =>
    dirId === 0 ? route.from_stop : route.to_stop;

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Day selector */}
      <div className="px-4 py-2 border-b border-[var(--landing-border)] flex items-center gap-1 flex-wrap">
        {DAY_LABELS.map((label, d) => {
          const done = deptState.status === "done";
          const loading = deptState.status === "loading";
          const selectable =
            !done ||
            (deptState.availableDays.length > 0 &&
              deptState.availableDays.includes(d));
          return (
            <button
              key={d}
              type="button"
              onClick={() => onDayChange(d)}
              disabled={loading || (done && !selectable)}
              className={`px-2.5 py-1 rounded-none text-[11px] font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                deptDay === d ? "bg-[var(--landing-accent)] text-white" : "bg-[var(--landing-wash)] text-[var(--landing-muted)] hover:bg-[var(--landing-border-2)]"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Direction + destination filters — labeled rows, short labels, full text in title="" */}
      {deptState.status === "done" && (deptState.directions.length > 1 || hasMultipleDestinations) && (
        <div className="px-4 py-2 border-b border-[var(--landing-border)] flex flex-col gap-2">
          {deptState.directions.length > 1 && (
            <div className="flex flex-col gap-1">
              <span className="font-[family-name:var(--landing-mono)] text-[10px] font-medium text-[var(--landing-faint)] uppercase tracking-wide">
                Direction
              </span>
              <div className="flex flex-wrap gap-1.5">
                {deptState.directions.map((dir) => {
                  const origin = getOriginForDir(dir.directionId);
                  const { label, title: dirTitle } = directionPillLabel(
                    dir,
                    route.from_stop,
                    route.to_stop,
                    route.short_name,
                  );
                  const tip = origin ? `Board near ${origin}. ${dirTitle}` : dirTitle;
                  return (
                    <button
                      key={dir.directionId}
                      type="button"
                      title={tip}
                      onClick={() => onDirectionChange(dir.directionId)}
                      className={`max-w-[min(100%,14rem)] truncate px-2.5 py-1 rounded-none text-[11px] font-semibold transition-colors ${
                        deptDirection === dir.directionId
                          ? "bg-[var(--landing-accent)] text-white"
                          : "bg-[var(--landing-elevated)] border border-[var(--landing-border-2)] text-[var(--landing-ink)] hover:bg-[var(--landing-wash)]"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {hasMultipleDestinations && (
            <div className="flex flex-col gap-1">
              <span className="font-[family-name:var(--landing-mono)] text-[10px] font-medium text-[var(--landing-faint)] uppercase tracking-wide">
                Trip ends at
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  title="Show every branch in this direction"
                  onClick={() => onDestinationChange(null)}
                  className={`px-2.5 py-1 rounded-none text-[11px] font-semibold transition-colors ${
                    selectedDestination === null
                      ? "bg-[var(--landing-accent)] text-white"
                      : "bg-[var(--landing-elevated)] border border-[var(--landing-border-2)] text-[var(--landing-muted)] hover:bg-[var(--landing-wash)]"
                  }`}
                >
                  All
                  <span className="ml-1 opacity-70 font-normal tabular-nums">
                    {currentDir?.departures.length}
                  </span>
                </button>
                {currentDir!.destinations.map((dest) => {
                  const label = simplifyTripHeadsign(dest.headsign, route.short_name);
                  return (
                    <button
                      key={dest.headsign}
                      type="button"
                      title={dest.headsign}
                      onClick={() =>
                        onDestinationChange(
                          selectedDestination === dest.headsign ? null : dest.headsign,
                        )
                      }
                      className={`max-w-[min(100%,12rem)] truncate px-2.5 py-1 rounded-none text-[11px] font-semibold transition-colors ${
                        selectedDestination === dest.headsign
                          ? "bg-[var(--landing-accent)] text-white"
                          : "bg-[var(--landing-elevated)] border border-[var(--landing-border-2)] text-[var(--landing-muted)] hover:bg-[var(--landing-wash)]"
                      }`}
                    >
                      {label}
                      <span className="ml-1 opacity-70 font-normal tabular-nums">
                        {dest.departures.length}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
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
        <div className="ml-auto flex items-center gap-1.5">
          {editing && (
            <>
              <button
                type="button"
                onClick={onDiscardEdits}
                className="rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-elevated)] px-2.5 py-1 text-[11px] font-semibold text-[var(--landing-muted)] hover:bg-[var(--landing-wash)]"
              >
                Discard
              </button>
              <button
                type="button"
                onClick={onSaveEdits}
                disabled={!canSave}
                className="rounded-none bg-[var(--landing-accent)] px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Save
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onToggleEdit}
            className={`rounded-none px-2.5 py-1 text-[11px] font-semibold transition-colors ${
              editing ? "bg-[var(--landing-accent)] text-white" : "border border-[var(--landing-border-2)] bg-[var(--landing-elevated)] text-[var(--landing-muted)] hover:bg-[var(--landing-wash)]"
            }`}
          >
            {editing ? "Editing" : "Edit"}
          </button>
        </div>
      </div>

      {editing && (
        <div className="px-4 py-2 border-b border-[var(--landing-border)] bg-[var(--landing-elevated)]">
          <div className="flex items-center gap-2 flex-wrap">
            <label className="font-[family-name:var(--landing-mono)] text-[10px] font-medium text-[var(--landing-faint)] uppercase tracking-wide">
              Add time
            </label>
            <input
              type="time"
              value={newTime}
              onChange={(e) => onNewTimeChange(e.target.value)}
              className="text-[11px] font-mono rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-elevated)] px-2 py-1 text-[var(--landing-ink)] outline-none focus:ring-2 focus:ring-[var(--landing-accent)]/20 focus:border-[var(--landing-accent)]"
            />
            <button
              type="button"
              onClick={() => onAddTime(newTime)}
              disabled={!newTime}
              className="rounded-none bg-[var(--landing-accent)] px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Add
            </button>
            <span className="ml-auto text-[9px] text-[var(--landing-faint)]">
              Stored locally · applies immediately
            </span>
          </div>

          <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-1.5">
            {draftTimes.length === 0 ? (
              <div className="col-span-full text-[11px] text-[var(--landing-faint)] italic">
                No departures. Add a time above.
              </div>
            ) : (
              draftTimes.map((t) => (
                <div key={t} className="flex items-center gap-1.5 rounded-none border border-[var(--landing-border)] bg-[var(--landing-wash)] px-2 py-1.5">
                  <input
                    type="time"
                    value={t}
                    onChange={(e) => {
                      const next = draftTimes.map((x) => (x === t ? e.target.value : x));
                      onDraftTimesChange(normalizeTimes(next));
                    }}
                    className="text-[11px] font-mono rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-elevated)] px-1.5 py-0.5 text-[var(--landing-ink)] outline-none focus:ring-2 focus:ring-[var(--landing-accent)]/20 focus:border-[var(--landing-accent)] w-[100px]"
                  />
                  <button
                    type="button"
                    onClick={() => onDraftTimesChange(draftTimes.filter((x) => x !== t))}
                    className="ml-auto text-[var(--landing-faint)] hover:text-[var(--landing-red)] transition-colors"
                    title="Remove"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))
            )}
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
          <div className="flex items-center gap-2 px-4 py-6 text-[13px] text-[var(--landing-amber)]">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            {deptState.error ?? "Could not load schedule data."}
          </div>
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
            <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 gap-1.5">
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
    <div
      className="rounded-none border border-[var(--landing-border)] bg-[var(--landing-wash)] px-2 py-1.5 text-center"
      title={destinationTitle}
    >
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
      <table className="w-full text-[13px] border-collapse">
        <thead className="sticky top-0 bg-[var(--landing-elevated)] border-b border-[var(--landing-border)] z-10">
          <tr>
            <th className="text-left font-[family-name:var(--landing-mono)] text-[9px] font-medium text-[var(--landing-faint)] uppercase tracking-wide px-4 py-2 w-10">#</th>
            <th className="text-left font-[family-name:var(--landing-mono)] text-[9px] font-medium text-[var(--landing-faint)] uppercase tracking-wide px-2 py-2">Stop name</th>
            <th className="text-left font-[family-name:var(--landing-mono)] text-[9px] font-medium text-[var(--landing-faint)] uppercase tracking-wide px-2 py-2 w-32">
              Departure
              {isReadOnly && <Lock className="w-2.5 h-2.5 inline ml-1 text-[var(--landing-faint)]" />}
            </th>
          </tr>
        </thead>
        <tbody>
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
        </tbody>
      </table>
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
    <tr className="border-b border-[var(--landing-border)] hover:bg-[var(--landing-wash)]/60 transition-colors">
      <td className="px-4 py-2 text-[11px] font-medium text-[var(--landing-faint)] tabular-nums">{index + 1}</td>
      <td className="px-2 py-2">
        <div className="flex items-center gap-1.5">
          <div className={`w-2 h-2 rounded-none border-2 flex-shrink-0 ${index === 0 ? "border-[var(--landing-ink)] bg-[var(--landing-elevated)]" : "border-[var(--landing-border-2)] bg-[var(--landing-elevated)]"}`} />
          <span className="text-[13px] text-[var(--landing-ink)] leading-snug">{row.name}</span>
        </div>
      </td>
      <td className="px-2 py-2">
        {isReadOnly ? (
          <span className={`text-[13px] tabular-nums font-mono ${directionsLoading ? "text-[var(--landing-faint)] animate-pulse" : "text-[var(--landing-muted)]"}`}>
            {row.timeHHMM ? toDisplayTime(row.timeHHMM) : "—"}
          </span>
        ) : (
          <input
            type="time"
            value={row.timeHHMM ?? ""}
            onChange={(e) => onTimeEdit(index, e.target.value)}
            className={`text-[13px] font-mono tabular-nums rounded-none border px-1.5 py-0.5 w-[7.25rem] outline-none transition-colors focus:ring-2 focus:ring-[var(--landing-accent)]/20 focus:border-[var(--landing-accent)] ${
              directionsLoading ? "border-[var(--landing-border)] text-[var(--landing-faint)] animate-pulse" : "border-[var(--landing-border-2)] text-[var(--landing-ink)]"
            }`}
          />
        )}
      </td>
    </tr>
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
    <div className="px-4 py-2 border-b border-[var(--landing-border)] bg-[var(--landing-wash)] flex items-center gap-2">
      <div className="flex items-center gap-1.5 text-[11px] text-[var(--landing-muted)]">
        <TableProperties className="w-3 h-3 text-[var(--landing-faint)]" />
        <span className="font-[family-name:var(--landing-mono)] text-[0.6875rem] font-medium uppercase tracking-[0.08em]">Stop times</span>
        {editing && (
          <span className="text-[9px] font-semibold text-[var(--landing-amber)] bg-[color-mix(in_oklab,var(--landing-amber)_10%,transparent)] border border-[color-mix(in_oklab,var(--landing-amber)_22%,transparent)] rounded-none px-1 py-0.5">
            Editing
          </span>
        )}
        {editing && isDirty && (
          <span className="text-[9px] font-semibold text-[var(--landing-amber)]">
            Unsaved changes
          </span>
        )}
      </div>
      <div className="ml-auto flex items-center gap-1.5">
        {editing && (
          <>
            <button
              type="button"
              onClick={onDiscard}
              className="rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-elevated)] px-2.5 py-1 text-[11px] font-semibold text-[var(--landing-muted)] hover:bg-[var(--landing-wash)]"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={onSave}
              disabled={!isDirty}
              className="rounded-none bg-[var(--landing-accent)] px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Save
            </button>
          </>
        )}
        <button
          type="button"
          onClick={onToggle}
          className={`rounded-none px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            editing ? "bg-[var(--landing-accent)] text-white" : "border border-[var(--landing-border-2)] bg-[var(--landing-elevated)] text-[var(--landing-muted)] hover:bg-[var(--landing-wash)]"
          }`}
        >
          {editing ? "Editing" : "Edit"}
        </button>
      </div>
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
    if (!newDeparture) return;
    onAddDeparture(newDeparture);
    setNewDeparture("");
  };

  return (
    <div className="px-4 py-2 border-b border-[var(--landing-border)] bg-[var(--landing-wash)] flex flex-col gap-2">
      {showLegacySeeds && activeDays.length > 1 && (
        <div className="flex items-center gap-1 flex-wrap">
          <span className="font-[family-name:var(--landing-mono)] text-[9px] font-medium text-[var(--landing-faint)] uppercase tracking-wide mr-0.5">Day</span>
          {activeDays.map((d) => (
            <button
              key={d}
              onClick={() => onDayChange(d)}
              className={`px-2.5 py-0.5 rounded-none text-[11px] font-semibold transition-colors ${
                deptDay === d
                  ? "bg-[var(--landing-accent)] text-white"
                  : "bg-[var(--landing-wash)] text-[var(--landing-muted)] hover:bg-[var(--landing-border-2)]"
              }`}
            >
              {DAY_LABELS[d]}
            </button>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        {firstStopName && (
          <div className="flex items-center gap-1 bg-[var(--landing-elevated)] border border-[var(--landing-border-2)] rounded-none px-2 py-1">
            <MapPin className="w-2.5 h-2.5 text-[var(--landing-faint)] flex-shrink-0" />
            <span className="text-[11px] text-[var(--landing-muted)] font-medium">{firstStopName}</span>
            {lastStopName && lastStopName !== firstStopName && (
              <>
                <ArrowRight className="w-2.5 h-2.5 text-[var(--landing-faint)] flex-shrink-0" />
                <span className="text-[11px] text-[var(--landing-muted)] truncate max-w-[140px]">{lastStopName}</span>
              </>
            )}
          </div>
        )}

        <div className="flex items-center gap-1.5 ml-auto flex-wrap">
          <label className="font-[family-name:var(--landing-mono)] text-[9px] font-medium text-[var(--landing-faint)] uppercase tracking-wide">Add timing</label>
          <input
            type="time"
            value={newDeparture}
            onChange={(e) => setNewDeparture(e.target.value)}
            className="text-[11px] font-mono rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-elevated)] px-1.5 py-1 text-[var(--landing-ink)] outline-none focus:ring-2 focus:ring-[var(--landing-accent)]/20 focus:border-[var(--landing-accent)]"
          />
          <button
            type="button"
            onClick={handleAdd}
            disabled={!newDeparture}
            className="flex items-center gap-0.5 rounded-none bg-[var(--landing-accent)] px-2 py-1 text-[11px] font-semibold text-white transition-colors hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Plus className="w-3 h-3" /> Add
          </button>
        </div>
      </div>

      {isFromFreqExpansion && (
        <div className="flex items-center gap-1.5 rounded-none bg-[var(--landing-wash)] border border-[var(--landing-border)] px-2 py-1.5">
          <span className="font-[family-name:var(--landing-mono)] text-[9px] font-medium text-[var(--landing-accent)] uppercase tracking-wide">Auto-generated</span>
          <span className="text-[10px] text-[var(--landing-accent)] leading-snug">
            Timings from your frequency setting — select any trip, adjust stop times, then Save.
          </span>
        </div>
      )}

      <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
        {trips.length > 0 ? (
          trips.map((trip) => {
            const isSelected = trip.id === selectedTripId;
            const label = secToHHMM(trip.departureSec);
            return (
              <button
                type="button"
                key={trip.id}
                onClick={() => onSelectTrip(trip.id)}
                className={`flex items-center gap-1 rounded-none border px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  isSelected
                    ? "border-[var(--landing-accent)] bg-[var(--landing-accent)] text-white"
                    : "border-[var(--landing-border-2)] bg-[var(--landing-elevated)] text-[var(--landing-muted)] hover:border-[var(--landing-border-2)]"
                }`}
              >
                <Clock className="w-3 h-3" />
                {toDisplayTime(label)}
              </button>
            );
          })
        ) : (
          <p className="text-[11px] text-[var(--landing-faint)] italic">
            No custom timings yet. Add one to start scheduling this route.
          </p>
        )}
      </div>

      {showLegacySeeds && (
        <div className="flex items-center gap-1 flex-wrap">
          <span className="font-[family-name:var(--landing-mono)] text-[9px] font-medium text-[var(--landing-faint)] uppercase tracking-wide">
            Use existing
          </span>
          {legacyDepartures.slice(0, 14).map((time) => (
            <button
              type="button"
              key={time}
              onClick={() => onAddDeparture(time)}
              className="rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-elevated)] px-2.5 py-1 text-[11px] font-mono text-[var(--landing-muted)] hover:border-[var(--landing-border-2)]"
            >
              {toDisplayTime(time)}
            </button>
          ))}
          {legacyDepartures.length > 14 && (
            <span className="text-[10px] text-[var(--landing-faint)]">+{legacyDepartures.length - 14} more</span>
          )}
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap border-t border-[var(--landing-border)] pt-2">
        <label className="font-[family-name:var(--landing-mono)] text-[9px] font-medium text-[var(--landing-faint)] uppercase tracking-wide">Selected timing</label>
        <input
          type="time"
          value={selectedTrip ? secToHHMM(selectedTrip.departureSec) : ""}
          onChange={(e) => onUpdateDeparture(e.target.value)}
          disabled={!selectedTrip}
          className="text-[11px] font-mono rounded-none border border-[var(--landing-border-2)] bg-[var(--landing-elevated)] px-1.5 py-1 text-[var(--landing-ink)] outline-none focus:ring-2 focus:ring-[var(--landing-accent)]/20 focus:border-[var(--landing-accent)] disabled:bg-[var(--landing-wash)] disabled:text-[var(--landing-faint)]"
        />
        <button
          type="button"
          onClick={() => selectedTrip && onDeleteDeparture(selectedTrip.id)}
          disabled={!selectedTrip}
          className="flex items-center gap-0.5 rounded-none border border-[color-mix(in_oklab,var(--landing-red)_24%,transparent)] bg-[var(--landing-elevated)] px-2 py-1 text-[11px] font-semibold text-[var(--landing-red)] transition-colors hover:bg-[color-mix(in_oklab,var(--landing-red)_10%,transparent)] disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Trash2 className="w-3 h-3" /> Delete
        </button>
        <p className="text-[9px] text-[var(--landing-faint)] ml-auto max-w-[11rem] leading-snug">
          Stop edits apply only to the selected timing
        </p>
      </div>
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
      <button
        onClick={onSave}
        disabled={!editor?.isDirty || editor?.isSaving}
        className="flex items-center gap-1 shrink-0 rounded-none bg-[var(--landing-accent)] px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {editor?.isSaving ? <><Loader2 className="w-3 h-3 animate-spin" /> Saving…</> : "Save schedule"}
      </button>
    </div>
  );
}
