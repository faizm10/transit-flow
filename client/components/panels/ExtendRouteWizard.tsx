"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  ArrowLeft, ArrowRight, Check, Plus, X, MapPin, ChevronUp, ChevronDown, Loader2,
  Pencil, Move, RotateCcw,
} from "lucide-react";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { IconButton } from "@astryxdesign/core/IconButton";
import { List, ListItem } from "@astryxdesign/core/List";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { TextInput } from "@astryxdesign/core/TextInput";
import {
  EnrichedRoute, CustomRoute, CustomStop, CustomSchedule, GTFSStop, ExtensionMeta, CustomStation,
  CustomTimetableTrip, StopTimeEntry,
} from "@/lib/gtfs";
import { CUSTOM_ROUTE_COLORS } from "@/lib/routeColors";
import { estimateTrainTravelSecsForPathLengthMeters } from "@/lib/trainRouteEstimate";
import { v4 as uuidv4 } from "uuid";

// ─── Types ──────────────────────────────────────────────────────────────────

interface ExtendRouteWizardProps {
  initialRoute?: EnrichedRoute;
  onSave: (route: CustomRoute) => void;
  onDrawRequest: () => void;
  onEditRequest: (
    coords: [number, number][],
    onChange: (coords: [number, number][]) => void
  ) => void;
  onEditDone: () => void;
  onPreviewRoute: (coords: [number, number][], color: string) => void;
  onClearPreview: () => void;
  onStartPinMode: (cb: (lat: number, lon: number) => void) => void;
  onStopPinMode: () => void;
  onCancel: () => void;
  drawGeometry?: [number, number][];
  /** Fires whenever a rail route is selected (or deselected) for extension. */
  onTrainModeChange?: (isTrain: boolean) => void;
  /** Custom stations created by the user — included in stop search results. */
  customStations?: CustomStation[];
  /** Open the saved-stations panel (secondary entry from Extend). */
  onOpenSavedStations?: () => void;
}

type Step = 1 | 2 | 3;
type FreqChip = "quarter" | "half" | "same" | "custom";

// ─── Schedule builder ────────────────────────────────────────────────────────

function buildExtendedSchedule(
  parentWeeklyTrips: number,
  multiplier: number,
  headwayOverrideMins: number | null,
  direction: "one-way" | "two-way",
): CustomSchedule {
  const dailyTrips = Math.round(parentWeeklyTrips / 5);
  const baseHeadway = headwayOverrideMins ?? Math.round((16 * 60) / Math.max(1, dailyTrips));
  const effectiveHeadway = Math.round(baseHeadway / multiplier);
  const h = Math.max(5, Math.min(120, effectiveHeadway));

  return {
    type: "banded",
    direction,
    weekday: {
      active: true,
      bands: [
        { id: uuidv4(), label: "Morning peak",   startHour: 6,  startMin: 0, endHour: 9,  endMin: 0,  headwayMins: Math.max(5, Math.round(h * 0.6)) },
        { id: uuidv4(), label: "Midday",         startHour: 9,  startMin: 0, endHour: 15, endMin: 0,  headwayMins: h },
        { id: uuidv4(), label: "Afternoon peak", startHour: 15, startMin: 0, endHour: 19, endMin: 0,  headwayMins: Math.max(5, Math.round(h * 0.7)) },
        { id: uuidv4(), label: "Evening",        startHour: 19, startMin: 0, endHour: 22, endMin: 0,  headwayMins: Math.min(120, Math.round(h * 1.4)) },
      ],
    },
    saturday: {
      active: parentWeeklyTrips > 300,
      bands: parentWeeklyTrips > 300 ? [
        { id: uuidv4(), label: "All day", startHour: 7, startMin: 0, endHour: 21, endMin: 0, headwayMins: Math.min(120, h * 2) },
      ] : [],
    },
    sunday: { active: false, bands: [] },
  };
}

/** Reduce coords to at most `max` waypoints, keeping start + end. */
function sampleCoords(coords: [number, number][], max = 25): [number, number][] {
  if (coords.length <= max) return coords;
  const result: [number, number][] = [coords[0]];
  const step = (coords.length - 2) / (max - 2);
  for (let i = 1; i < max - 1; i++) {
    result.push(coords[Math.round(i * step)]);
  }
  result.push(coords[coords.length - 1]);
  return result;
}

function distanceM(a: [number, number], b: [number, number]): number {
  const r = 6371000;
  const dLat = ((b[1] - a[1]) * Math.PI) / 180;
  const dLon = ((b[0] - a[0]) * Math.PI) / 180;
  const lat1 = (a[1] * Math.PI) / 180;
  const lat2 = (b[1] * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

function geometryDistanceM(coords: [number, number][]): number {
  let total = 0;
  for (let i = 1; i < coords.length; i++) total += distanceM(coords[i - 1], coords[i]);
  return total;
}

function nearlySamePoint(a: [number, number], b: [number, number]): boolean {
  return distanceM(a, b) < 30;
}

function combineRailGeometry(
  baseStops: GTFSStop[],
  extensionStops: CustomStop[],
  drawnGeometry: [number, number][] | null,
): [number, number][] {
  const baseCoords = baseStops.map((stop) => [stop.stop_lon, stop.stop_lat] as [number, number]);
  const stopCoords = extensionStops.map((stop) => [stop.lon, stop.lat] as [number, number]);
  const extensionCoords = drawnGeometry && drawnGeometry.length >= 2 ? drawnGeometry : stopCoords;
  const result = [...baseCoords];
  for (const coord of extensionCoords) {
    const last = result[result.length - 1];
    if (!last || !nearlySamePoint(last, coord)) result.push(coord);
  }
  return result;
}

async function fetchDrivingRoute(coords: [number, number][]): Promise<{
  coordinates: [number, number][];
  durationSecs: number;
  distanceM: number;
} | null> {
  if (coords.length < 2) return null;
  const token = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN;
  if (!token) return null;

  const sampled = sampleCoords(coords, 25);
  const coordStr = sampled.map(([lon, lat]) => `${lon},${lat}`).join(";");
  const res = await fetch(
    `https://api.mapbox.com/directions/v5/mapbox/driving/${coordStr}?access_token=${token}&geometries=geojson&overview=full&annotations=duration`
  );
  if (!res.ok) return null;

  const data = await res.json();
  const route = data.routes?.[0];
  const coordinates = route?.geometry?.coordinates as [number, number][] | undefined;
  if (!route || !coordinates || coordinates.length < 2) return null;

  return {
    coordinates,
    durationSecs: route.duration ?? 0,
    distanceM: route.distance ?? 0,
  };
}

function baseStopKey(stop: GTFSStop, index: number): string {
  return `${stop.stop_id}:${index}`;
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function ExtendRouteWizard({
  initialRoute,
  onSave,
  onDrawRequest,
  onEditRequest,
  onEditDone,
  onPreviewRoute,
  onClearPreview,
  onStartPinMode,
  onStopPinMode,
  onCancel,
  drawGeometry,
  onTrainModeChange,
  customStations = [],
  onOpenSavedStations,
}: ExtendRouteWizardProps) {
  // ── Step management ────────────────────────────────────────────────────────
  const [step, setStep] = useState<Step>(initialRoute ? 2 : 1);

  // ── Step 1: route selection ────────────────────────────────────────────────
  const [allRoutes, setAllRoutes] = useState<EnrichedRoute[]>([]);
  const [routesLoading, setRoutesLoading] = useState(false);
  const [routeQuery, setRouteQuery] = useState("");
  const [selectedRoute, setSelectedRoute] = useState<EnrichedRoute | undefined>(initialRoute);
  const [selectedVariantId, setSelectedVariantId] = useState<string | undefined>(
    initialRoute?.variants[0]?.variant_id
  );
  const [branchStopIndex, setBranchStopIndex] = useState<number | null>(null);
  const [excludedBaseStopKeys, setExcludedBaseStopKeys] = useState<string[]>([]);
  const [rangeStartIndex, setRangeStartIndex] = useState<number | null>(null);
  const [rangeEndIndex, setRangeEndIndex] = useState<number | null>(null);

  // ── Step 2: extension stops ────────────────────────────────────────────────
  const [extensionStops, setExtensionStops] = useState<CustomStop[]>([]);
  const [stopQuery, setStopQuery] = useState("");
  const [stopResults, setStopResults] = useState<Array<{ stop_id: string; stop_name: string; lat: number; lon: number }>>([]);
  const [stopSearching, setStopSearching] = useState(false);
  const [pinActive, setPinActive] = useState(false);
  const [baseStops, setBaseStops] = useState<GTFSStop[]>([]);
  const [baseStopsLoading, setBaseStopsLoading] = useState(false);
  const [directionInfo, setDirectionInfo] = useState<{ durationSecs: number; distanceM: number } | null>(null);
  const [directionLoading, setDirectionLoading] = useState(false);
  const [extensionGeometry, setExtensionGeometry] = useState<[number, number][] | null>(null);
  const [isEditingGeometry, setIsEditingGeometry] = useState(false);
  const pinCounterRef = useRef(0);
  const ignoredDrawGeometryRef = useRef<[number, number][] | null>(null);

  // ── Step 3: name & options ─────────────────────────────────────────────────
  const [routeName, setRouteName] = useState("");
  const [branchSuffix, setBranchSuffix] = useState("R");
  const [color, setColor] = useState(CUSTOM_ROUTE_COLORS[0]);
  const [keepOriginal, setKeepOriginal] = useState(true);

  // ── Step 4: schedule ───────────────────────────────────────────────────────
  const [freqChip, setFreqChip] = useState<FreqChip>("same");
  const [customHeadway, setCustomHeadway] = useState<string>("");
  const [direction, setDirection] = useState<"one-way" | "two-way">("two-way");
  const [saving, setSaving] = useState(false);

  // ── Derived values ─────────────────────────────────────────────────────────
  const multiplier = freqChip === "quarter" ? 0.25 : freqChip === "half" ? 0.5 : freqChip === "same" ? 1 : 1;
  const headwayOverride = freqChip === "custom" && customHeadway ? Number(customHeadway) : null;
  const selectedVariant = selectedRoute?.variants.find((v) => v.variant_id === selectedVariantId)
    ?? selectedRoute?.variants[0];
  const isRailExtension = Boolean(selectedRoute?.is_rail);
  const hasDrawnRailExtension = Boolean(isRailExtension && extensionGeometry && extensionGeometry.length >= 2);
  const parentWeeklyTrips = selectedVariant
    ? (selectedVariant.weekly_trip_count ?? selectedVariant.trip_count ?? selectedRoute?.weekly_trips ?? 0)
    : (selectedRoute?.weekly_trips ?? 0);
  const estimatedWeeklyTrips = freqChip === "custom" && headwayOverride
    ? Math.round((16 * 60 / headwayOverride) * 5)
    : Math.round(parentWeeklyTrips * multiplier);
  const branchStop = branchStopIndex === null ? undefined : baseStops[branchStopIndex];
  const baseStopsThroughBranch = branchStopIndex === null
    ? baseStops
    : baseStops.slice(0, branchStopIndex + 1);
  const excludedBaseStopSet = new Set(excludedBaseStopKeys);
  const baseStopItems = baseStopsThroughBranch.map((stop, index) => {
    const required = index === 0 || index === baseStopsThroughBranch.length - 1;
    const key = baseStopKey(stop, index);
    return {
      stop,
      index,
      key,
      required,
      included: required || !excludedBaseStopSet.has(key),
    };
  });
  const includedBaseStops = baseStopItems.filter((item) => item.included).map((item) => item.stop);
  const removableBaseStopItems = baseStopItems.filter((item) => !item.required);
  const skippedBaseStopCount = baseStopItems.length - includedBaseStops.length;
  const rangeStart = rangeStartIndex ?? removableBaseStopItems[0]?.index ?? 0;
  const rangeEnd = rangeEndIndex ?? removableBaseStopItems[removableBaseStopItems.length - 1]?.index ?? rangeStart;
  const hasRouteChange = extensionStops.length > 0 || skippedBaseStopCount > 0 || hasDrawnRailExtension;
  const previewGeometry = isRailExtension
    ? combineRailGeometry(includedBaseStops, extensionStops, extensionGeometry)
    : [
        ...includedBaseStops.map((stop) => [stop.stop_lon, stop.stop_lat] as [number, number]),
        ...extensionStops.map((stop) => [stop.lon, stop.lat] as [number, number]),
      ];
  const canContinueFromStops = Boolean(
    branchStop &&
    hasRouteChange &&
    !baseStopsLoading &&
    (isRailExtension ? previewGeometry.length >= 2 : includedBaseStops.length + extensionStops.length >= 2)
  );
  const includedBaseStopKey = includedBaseStops
    .map((stop, index) => `${stop.stop_id}:${index}:${stop.stop_lat}:${stop.stop_lon}`)
    .join("|");
  const routeWaypoints: [number, number][] = previewGeometry;
  const railPreviewKey = isRailExtension
    ? previewGeometry.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join("|")
    : "";

  // ── Notify parent whenever rail extension status changes ──────────────────
  useEffect(() => {
    onTrainModeChange?.(isRailExtension);
    return () => { onTrainModeChange?.(false); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRailExtension]);

  // ── Load routes for step 1 (always fetch — needed when navigating back from step 2 with initialRoute seed)
  useEffect(() => {
    setRoutesLoading(true);
    fetch("/api/routes")
      .then((r) => r.json())
      .then((d) => { setAllRoutes(d.routes ?? []); setRoutesLoading(false); })
      .catch(() => setRoutesLoading(false));
  }, []);

  useEffect(() => {
    const variantId = selectedRoute?.variants[0]?.variant_id;
    setSelectedVariantId(variantId);
    setBaseStops([]);
    setBranchStopIndex(null);
    setExcludedBaseStopKeys([]);
    setRangeStartIndex(null);
    setRangeEndIndex(null);
    setExtensionGeometry(null);
    setIsEditingGeometry(false);
    onEditDone();
  }, [selectedRoute, onEditDone]);

  useEffect(() => {
    if (!isRailExtension || !drawGeometry || drawGeometry.length < 2) return;
    if (drawGeometry === ignoredDrawGeometryRef.current) return;
    setExtensionGeometry(drawGeometry);
  }, [drawGeometry, isRailExtension]);

  // ── Load base stops when branch variant selected ──────────────────────────
  useEffect(() => {
    if (!selectedVariantId) {
      setBaseStops([]);
      setBranchStopIndex(null);
      setBaseStopsLoading(false);
      return;
    }
    const controller = new AbortController();
    setBaseStopsLoading(true);
    fetch(`/api/variant-stops?variant_id=${encodeURIComponent(selectedVariantId)}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("Could not load base stops");
        return response.json();
      })
      .then((data: { stops?: GTFSStop[] }) => {
        if (controller.signal.aborted) return;
        const stops = data.stops ?? [];
        setBaseStops(stops);
        setBranchStopIndex(stops.length > 0 ? stops.length - 1 : null);
        setExcludedBaseStopKeys([]);
        setRangeStartIndex(null);
        setRangeEndIndex(null);
        setBaseStopsLoading(false);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setBaseStops([]);
        setBranchStopIndex(null);
        setExcludedBaseStopKeys([]);
        setRangeStartIndex(null);
        setRangeEndIndex(null);
        setBaseStopsLoading(false);
      });
    return () => controller.abort();
  }, [selectedVariantId]);

  // ── Pre-fill name when route/suffix/extensionStops changes ────────────────
  useEffect(() => {
    if (!selectedRoute) return;
    const lastStop = extensionStops[extensionStops.length - 1]?.name
      ?? (hasDrawnRailExtension ? "Drawn extension" : undefined)
      ?? branchStop?.stop_name
      ?? selectedRoute.to_stop;
    setRouteName(`${selectedRoute.short_name}${branchSuffix} — ${lastStop}`);
  }, [selectedRoute, branchSuffix, extensionStops, branchStop?.stop_name, hasDrawnRailExtension]);

  // ── Stop search (GTFS + custom stations) ──────────────────────────────────
  useEffect(() => {
    if (!stopQuery.trim()) { setStopResults([]); return; }
    const q = stopQuery.toLowerCase();

    // Immediately show matching custom stations (client-side, no latency)
    const stationMatches = customStations
      .filter((s) => s.name.toLowerCase().includes(q))
      .map((s) => ({ stop_id: `station:${s.id}`, stop_name: s.name, lat: s.lat, lon: s.lon }));

    if (stationMatches.length > 0) {
      setStopResults(stationMatches);
    }

    const tid = setTimeout(() => {
      setStopSearching(true);
      fetch(`/api/stops?q=${encodeURIComponent(stopQuery)}`)
        .then((r) => r.json())
        .then((d) => {
          const gtfsStops = d.stops ?? [];
          // Merge: custom stations first, then GTFS, dedup by name
          const seen = new Set(stationMatches.map((s) => s.stop_name.toLowerCase()));
          const merged = [
            ...stationMatches,
            ...gtfsStops.filter((s: { stop_name: string }) => !seen.has(s.stop_name.toLowerCase())),
          ];
          setStopResults(merged);
          setStopSearching(false);
        })
        .catch(() => { setStopResults(stationMatches); setStopSearching(false); });
    }, 250);
    return () => clearTimeout(tid);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopQuery, customStations]);

  // ── Directions fetch ───────────────────────────────────────────────────────
  useEffect(() => {
    if (!branchStop) {
      setDirectionInfo(null);
      onClearPreview();
      return;
    }

    if (!hasRouteChange || routeWaypoints.length < 2) {
      setDirectionInfo(null);
      onClearPreview();
      return;
    }

    if (isRailExtension) {
      if (isEditingGeometry) return;
      const line = previewGeometry;
      if (line.length < 2) {
        setDirectionInfo(null);
        onClearPreview();
        return;
      }
      const distanceM = geometryDistanceM(line);
      const durationSecs = estimateTrainTravelSecsForPathLengthMeters(distanceM);
      setDirectionInfo({ durationSecs, distanceM });
      setDirectionLoading(false);
      onPreviewRoute(line, color);
      return;
    }

    let cancelled = false;
    setDirectionLoading(true);
    fetchDrivingRoute(routeWaypoints)
      .then((route) => {
        if (cancelled) return;
        if (route) {
          setDirectionInfo({ durationSecs: route.durationSecs, distanceM: route.distanceM });
          onPreviewRoute(route.coordinates, color);
        } else {
          setDirectionInfo(null);
          onPreviewRoute(routeWaypoints, color);
        }
        setDirectionLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setDirectionInfo(null);
        onPreviewRoute(routeWaypoints, color);
        setDirectionLoading(false);
      });

    return () => {
      cancelled = true;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    extensionStops,
    branchStop,
    color,
    skippedBaseStopCount,
    includedBaseStopKey,
    hasRouteChange,
    isRailExtension,
    isEditingGeometry,
    extensionGeometry,
    railPreviewKey,
  ]);

  // ── Cleanup pin mode on unmount ───────────────────────────────────────────
  useEffect(() => {
    return () => {
      onStopPinMode();
      onEditDone();
      onClearPreview();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Handlers ──────────────────────────────────────────────────────────────

  const handleSelectRoute = useCallback((route: EnrichedRoute) => {
    ignoredDrawGeometryRef.current = drawGeometry ?? null;
    setSelectedRoute(route);
    setStep(2);
  }, [drawGeometry]);

  const handleAddStop = useCallback((stop: { stop_id?: string; stop_name: string; lat: number; lon: number }) => {
    setExtensionStops((prev) => [
      ...prev,
      { id: uuidv4(), name: stop.stop_name, lat: stop.lat, lon: stop.lon, sequence: prev.length + 1 },
    ]);
    setStopQuery("");
    setStopResults([]);
  }, []);

  const handleRemoveStop = useCallback((id: string) => {
    setExtensionStops((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const handleToggleBaseStop = useCallback((key: string, skipped: boolean) => {
    setExcludedBaseStopKeys((prev) => {
      if (skipped) return Array.from(new Set([...prev, key]));
      return prev.filter((item) => item !== key);
    });
  }, []);

  const handleRemoveBaseStopRange = useCallback(() => {
    const start = Math.min(rangeStart, rangeEnd);
    const end = Math.max(rangeStart, rangeEnd);
    const keys = baseStopItems
      .filter((item) => !item.required && item.index >= start && item.index <= end)
      .map((item) => item.key);

    setExcludedBaseStopKeys((prev) => Array.from(new Set([...prev, ...keys])));
  }, [baseStopItems, rangeStart, rangeEnd]);

  const handleMoveStop = useCallback((idx: number, dir: -1 | 1) => {
    setExtensionStops((prev) => {
      const next = [...prev];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  }, []);

  const togglePinMode = useCallback(() => {
    if (pinActive) {
      onStopPinMode();
      setPinActive(false);
    } else {
      onStartPinMode((lat, lon) => {
        pinCounterRef.current += 1;
        handleAddStop({ stop_name: `Stop ${pinCounterRef.current}`, lat, lon });
      });
      setPinActive(true);
    }
  }, [pinActive, onStartPinMode, onStopPinMode, handleAddStop]);

  const handleDrawExtension = useCallback(() => {
    if (pinActive) {
      onStopPinMode();
      setPinActive(false);
    }
    setIsEditingGeometry(false);
    ignoredDrawGeometryRef.current = drawGeometry ?? null;
    onEditDone();
    onDrawRequest();
  }, [drawGeometry, onDrawRequest, onEditDone, onStopPinMode, pinActive]);

  const handleEditExtensionGeometry = useCallback(() => {
    if (!extensionGeometry || extensionGeometry.length < 2) return;
    if (pinActive) {
      onStopPinMode();
      setPinActive(false);
    }
    setIsEditingGeometry(true);
    onEditRequest(extensionGeometry, (coords) => {
      setExtensionGeometry(coords);
    });
  }, [extensionGeometry, onEditRequest, onStopPinMode, pinActive]);

  const handleEditGeometryDone = useCallback(() => {
    setIsEditingGeometry(false);
    onEditDone();
  }, [onEditDone]);

  const handleRedrawExtension = useCallback(() => {
    setExtensionGeometry(null);
    setIsEditingGeometry(false);
    ignoredDrawGeometryRef.current = drawGeometry ?? null;
    onEditDone();
    onClearPreview();
    onDrawRequest();
  }, [drawGeometry, onClearPreview, onDrawRequest, onEditDone]);

  const handleSave = useCallback(async () => {
    if (!selectedRoute || !branchStop) return;
    setSaving(true);

    try {
      // Convert base GTFSStops to CustomStop[]
      const baseCustomStops: CustomStop[] = includedBaseStops.map((s, i) => ({
        id: uuidv4(),
        name: s.stop_name,
        lat: s.stop_lat,
        lon: s.stop_lon,
        sequence: i + 1,
      }));

      const shouldUseDrawnEndpoint = selectedRoute.is_rail
        && extensionGeometry !== null
        && extensionGeometry.length >= 2
        && extensionStops.length === 0;
      const drawnEndpoint = shouldUseDrawnEndpoint
        ? extensionGeometry[extensionGeometry.length - 1]
        : null;

      // Re-sequence extension stops after base stops
      const resequencedExtension: CustomStop[] = drawnEndpoint
        ? [{
            id: uuidv4(),
            name: "Drawn extension endpoint",
            lat: drawnEndpoint[1],
            lon: drawnEndpoint[0],
            sequence: baseCustomStops.length + 1,
          }]
        : extensionStops.map((s, i) => ({
            ...s,
            sequence: baseCustomStops.length + i + 1,
          }));

      const allStops = [...baseCustomStops, ...resequencedExtension];

      // Build one geometry through retained base stops plus any added extension alignment.
      let geometry: [number, number][] | undefined;
      if (selectedRoute.is_rail) {
        geometry = combineRailGeometry(includedBaseStops, extensionStops, extensionGeometry);
      } else {
        try {
          const routed = await fetchDrivingRoute(allStops.map((s) => [s.lon, s.lat] as [number, number]));
          geometry = routed?.coordinates;
        } catch {
          // fall back to straight-line below
        }
      }

      // Fallback: straight lines through all stops
      if (!geometry) {
        geometry = allStops.map((s) => [s.lon, s.lat] as [number, number]);
      }

      // ── Schedule ───────────────────────────────────────────────────────────
      // For train extensions: build a timetable that mirrors the parent GO
      // service, adding the rail-routed extension travel time to each trip.
      let schedule: CustomSchedule;
      const extensionTravelSecs = directionInfo ? directionInfo.durationSecs : 0;
      // Duration from route start to branch point is proportional to how many
      // base stops we retained vs the full parent variant.
      const baseStopRatio = baseCustomStops.length > 1
        ? (baseCustomStops.length - 1) / Math.max(1, includedBaseStops.length)
        : 1;

      if (selectedRoute.is_rail && selectedVariant && extensionTravelSecs > 0) {
        try {
          const today = new Date().toISOString().split("T")[0];
          const res = await fetch(
            `/api/variant-schedule?variant_id=${encodeURIComponent(selectedVariant.variant_id)}&date=${today}`
          );
          const data = await res.json();
          const parentTrips: { trip_id: string; departureSec: number; stops: { stopId: string; stopName: string; departureSec: number }[] }[]
            = data.trips ?? [];

          if (parentTrips.length > 0) {
            // Build a timetable trip for each parent trip, appending the extension stop timing
            const timetableTrips: CustomTimetableTrip[] = parentTrips.map((pt) => {
              // Find arrival time at the branch stop (last retained base stop)
              const branchStopTime = (() => {
                if (pt.stops.length === 0) return pt.departureSec;
                // Match by name since stop_ids may differ between GTFS and our lookup
                const branchName = branchStop.stop_name.toLowerCase();
                const match = pt.stops.find((s) => s.stopName.toLowerCase() === branchName);
                if (match) return match.departureSec;
                // Fallback: interpolate based on base stop ratio
                const idx = Math.round(baseStopRatio * (pt.stops.length - 1));
                return pt.stops[Math.min(idx, pt.stops.length - 1)]?.departureSec ?? pt.departureSec;
              })();

              // Per-stop timetable: all retained base stops + extension stops
              const stopTimes: StopTimeEntry[] = baseCustomStops.map((bs, idx) => {
                // Try exact name match in parent trip stops
                const ptStop = pt.stops.find((s) => s.stopName.toLowerCase() === bs.name.toLowerCase());
                const arrivalSec = ptStop?.departureSec ?? (() => {
                  const frac = idx / Math.max(1, baseCustomStops.length - 1);
                  const first = pt.stops[0]?.departureSec ?? pt.departureSec;
                  return Math.round(first + frac * (branchStopTime - first));
                })();
                return { stopId: bs.id, stopName: bs.name, arrivalSec };
              });

              // Add extension stops: distribute travel time evenly after branch stop
              resequencedExtension.forEach((es, idx) => {
                const frac = (idx + 1) / resequencedExtension.length;
                stopTimes.push({
                  stopId: es.id,
                  stopName: es.name,
                  arrivalSec: Math.round(branchStopTime + frac * extensionTravelSecs),
                });
              });

              return {
                id: pt.trip_id,
                departureSec: pt.departureSec,
                stopTimes,
              };
            });

            schedule = {
              type: "timetable",
              direction,
              timetableTrips,
            };
          } else {
            // No parent trips found → fall back to banded schedule
            schedule = buildExtendedSchedule(parentWeeklyTrips, multiplier, headwayOverride, direction);
          }
        } catch {
          // API error → fall back to banded schedule
          schedule = buildExtendedSchedule(parentWeeklyTrips, multiplier, headwayOverride, direction);
        }
      } else {
        schedule = buildExtendedSchedule(parentWeeklyTrips, multiplier, headwayOverride, direction);
      }

      const extensionMeta: ExtensionMeta = {
        parentRouteShortName: selectedRoute.short_name,
        parentRouteName: selectedRoute.long_name,
        parentRouteColor: selectedRoute.color,
        parentWeeklyTrips: selectedRoute.weekly_trips,
        branchSuffix,
        scheduleMultiplier: multiplier,
        keepOriginalRunning: keepOriginal,
        extensionTravelTimeMins: directionInfo ? Math.round(directionInfo.durationSecs / 60) : 0,
        baseStopCount: baseCustomStops.length,
        parentVariantId: selectedVariant?.variant_id,
        parentVariantLabel: selectedVariant?.label,
        branchStopName: branchStop.stop_name,
        branchStopSequence: branchStop.stop_sequence,
        originalBaseStopCount: baseStopsThroughBranch.length,
        skippedBaseStopCount,
      };

      const route: CustomRoute = {
        id: uuidv4(),
        name: routeName,
        color,
        type: selectedRoute.is_rail ? "train" : "bus",
        stops: allStops,
        geometry,
        schedule,
        createdAt: new Date().toISOString(),
        extension: extensionMeta,
      };

      onSave(route);
      onClearPreview();
    } finally {
      setSaving(false);
    }
  }, [
    selectedRoute, selectedVariant, branchStop, extensionStops, includedBaseStops, routeName, color,
    branchSuffix, keepOriginal, multiplier, headwayOverride, direction, directionInfo, parentWeeklyTrips,
    baseStopsThroughBranch.length, skippedBaseStopCount, extensionGeometry, onSave, onClearPreview,
  ]);

  // ── Filtered routes for step 1 ─────────────────────────────────────────────
  const filteredRoutes = routeQuery.trim()
    ? allRoutes.filter(
        (r) =>
          r.short_name.toLowerCase().includes(routeQuery.toLowerCase()) ||
          r.long_name.toLowerCase().includes(routeQuery.toLowerCase())
      )
    : allRoutes;

  // ─────────────────────────────────────────────────────────────────────────
  // Render
  // ─────────────────────────────────────────────────────────────────────────

  const rangeOptions = removableBaseStopItems.map(({ stop, index }) => ({
    value: String(index),
    label: `${index + 1}. ${stop.stop_name}`,
  }));
  const stepLabel = ["Pick a base route", "Branch and add stops", "Name and schedule"][step - 1];

  return (
    <div className="flex h-full flex-col">
      <header className="shrink-0 border-b border-border px-4 pb-3 pt-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-medium">Extend a GO route</h2>
            <p className="text-xs text-muted-foreground">Step {step} / 3 · {stepLabel}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {onOpenSavedStations && (
              <Button label="Saved stations" variant="ghost" size="sm" onClick={onOpenSavedStations} />
            )}
            <IconButton label="Close route extension" icon={<X aria-hidden />} variant="ghost" size="sm" onClick={onCancel} />
          </div>
        </div>
        <ProgressBar value={step} max={3} label="Route extension progress" isLabelHidden />
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">
        {step === 1 && (
          <>
            <TextInput label="Search base routes" placeholder="Search routes…" isLabelHidden value={routeQuery} onChange={setRouteQuery} width="100%" />
            {routesLoading ? (
              <p role="status" className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden /> Loading routes…
              </p>
            ) : filteredRoutes.length > 0 ? (
              <List aria-label="Base routes" density="compact" hasDividers>
                {filteredRoutes.map((route) => (
                  <ListItem
                    key={route.route_id}
                    label={route.long_name || route.short_name}
                    description={`${route.from_stop} → ${route.to_stop}`}
                    startContent={<RouteCode color={route.color} code={route.short_name} />}
                    endContent={<Badge label={`${route.weekly_trips.toLocaleString()}/wk`} />}
                    onClick={() => handleSelectRoute(route)}
                  />
                ))}
              </List>
            ) : (
              <p role="status" className="py-4 text-sm text-muted-foreground">No routes found</p>
            )}
          </>
        )}

        {step === 2 && selectedRoute && (
          <>
            <Card padding={3} variant="muted" className="flex items-center gap-2">
              <RouteCode color={selectedRoute.color} code={selectedRoute.short_name} />
              <div className="min-w-0">
                <p className="text-sm font-medium">{selectedRoute.long_name}</p>
                <p className="text-xs text-muted-foreground">
                  Extending from {branchStop?.stop_name ?? "the selected stop"}
                </p>
              </div>
            </Card>

            <Selector
              label="Base branch"
              value={selectedVariant?.variant_id ?? ""}
              onChange={(id) => {
                setSelectedVariantId(id);
                setBaseStops([]);
                setBranchStopIndex(null);
                setExcludedBaseStopKeys([]);
                setRangeStartIndex(null);
                setRangeEndIndex(null);
                setDirectionInfo(null);
                setExtensionGeometry(null);
                setIsEditingGeometry(false);
                ignoredDrawGeometryRef.current = drawGeometry ?? null;
                onEditDone();
                onClearPreview();
              }}
              options={selectedRoute.variants.map((variant) => ({
                value: variant.variant_id,
                label: variant.label || variant.route_variant || variant.variant_id,
              }))}
              isDisabled={selectedRoute.variants.length === 0}
              width="100%"
              size="sm"
            />
            <Selector
              label="Start extension from stop"
              value={branchStopIndex === null ? "" : String(branchStopIndex)}
              onChange={(value) => {
                setBranchStopIndex(Number(value));
                setExcludedBaseStopKeys([]);
                setRangeStartIndex(null);
                setRangeEndIndex(null);
                setDirectionInfo(null);
                setExtensionGeometry(null);
                setIsEditingGeometry(false);
                ignoredDrawGeometryRef.current = drawGeometry ?? null;
                onEditDone();
                onClearPreview();
              }}
              options={baseStops.map((stop, index) => ({ value: String(index), label: `${index + 1}. ${stop.stop_name}` }))}
              isLoading={baseStopsLoading}
              isDisabled={baseStopsLoading || baseStops.length === 0}
              width="100%"
              size="sm"
              hasSearch
            />
            {!baseStopsLoading && (
              <p className="text-xs text-muted-foreground">
                Keeps {includedBaseStops.length} of {baseStopsThroughBranch.length} base stops through {branchStop?.stop_name ?? "the selected stop"}.
              </p>
            )}

            {isRailExtension && (
              <Card padding={3} className="flex flex-col gap-2">
                <h3 className="text-sm font-medium">Rail alignment</h3>
                <p className="text-xs text-muted-foreground">Draw from the branch stop outward. You can edit the line after drawing.</p>
                {isEditingGeometry ? (
                  <Banner
                    status="info"
                    title="Drag the highlighted points to reshape the extension"
                    endContent={<Button label="Done" variant="ghost" size="sm" onClick={handleEditGeometryDone} />}
                  />
                ) : extensionGeometry && extensionGeometry.length >= 2 ? (
                  <div className="grid grid-cols-2 gap-2">
                    <Button label="Edit shape" variant="secondary" size="sm" icon={<Move aria-hidden />} onClick={handleEditExtensionGeometry} />
                    <Button label="Redraw" variant="secondary" size="sm" icon={<RotateCcw aria-hidden />} onClick={handleRedrawExtension} />
                  </div>
                ) : (
                  <Button label="Draw extension on map" variant="secondary" size="sm" icon={<Pencil aria-hidden />} onClick={handleDrawExtension} />
                )}
              </Card>
            )}

            {!baseStopsLoading && baseStopItems.length > 0 && (
              <Card padding={3}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-medium">Base stops</h3>
                    <p className="text-xs text-muted-foreground">Skip stops to make this branch express.</p>
                  </div>
                  {skippedBaseStopCount > 0 && (
                    <Button label="Restore all" variant="ghost" size="sm" onClick={() => setExcludedBaseStopKeys([])} />
                  )}
                </div>

                {rangeOptions.length > 0 && (
                  <div className="mb-2 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
                    <Selector label="First stop to skip" value={String(rangeStart)} onChange={(value) => setRangeStartIndex(Number(value))} options={rangeOptions} size="sm" width="100%" />
                    <Selector label="Last stop to skip" value={String(rangeEnd)} onChange={(value) => setRangeEndIndex(Number(value))} options={rangeOptions} size="sm" width="100%" />
                    <Button label="Skip range" variant="secondary" size="sm" onClick={handleRemoveBaseStopRange}>Skip</Button>
                  </div>
                )}

                <div className="max-h-48 overflow-y-auto">
                  <List aria-label="Base stops" density="compact" hasDividers>
                    {baseStopItems.map((item) => (
                      <ListItem
                        key={item.key}
                        label={item.stop.stop_name}
                        description={item.included ? undefined : "Skipped"}
                        startContent={<span aria-hidden className="text-xs tabular-nums">{item.index + 1}</span>}
                        endContent={item.required ? <Badge label="Required" /> : (
                          <Button
                            label={`${item.included ? "Skip" : "Keep"} ${item.stop.stop_name}`}
                            variant="ghost"
                            size="sm"
                            onClick={() => handleToggleBaseStop(item.key, item.included)}
                          >
                            {item.included ? "Skip" : "Keep"}
                          </Button>
                        )}
                      />
                    ))}
                  </List>
                </div>
              </Card>
            )}

            <List aria-label="Added stops" density="compact" hasDividers>
              <ListItem label={branchStop?.stop_name ?? "Select a branch stop"} startContent={<MapPin className="size-4" aria-hidden />} endContent={<Badge label="Branch point" />} />
              {extensionStops.map((stop, index) => (
                <ListItem
                  key={stop.id}
                  label={stop.name}
                  startContent={<MapPin className="size-4" aria-hidden />}
                  endContent={
                    <div className="flex items-center gap-0.5">
                      <IconButton label={`Move ${stop.name} up`} icon={<ChevronUp aria-hidden />} variant="ghost" size="sm" isDisabled={index === 0} onClick={() => handleMoveStop(index, -1)} />
                      <IconButton label={`Move ${stop.name} down`} icon={<ChevronDown aria-hidden />} variant="ghost" size="sm" isDisabled={index === extensionStops.length - 1} onClick={() => handleMoveStop(index, 1)} />
                      <IconButton label={`Remove ${stop.name}`} icon={<X aria-hidden />} variant="ghost" size="sm" onClick={() => handleRemoveStop(stop.id)} />
                    </div>
                  }
                />
              ))}
            </List>

            <TextInput
              label={isRailExtension ? "Search for a station to add" : "Search for a stop to add"}
              placeholder={isRailExtension ? "Search stations…" : "Search stops…"}
              value={stopQuery}
              onChange={setStopQuery}
              width="100%"
            />
            {stopSearching && <p role="status" className="text-xs text-muted-foreground">Searching stops…</p>}
            {stopResults.length > 0 && (
              <Card padding={0}>
                <List aria-label="Matching stops" density="compact" hasDividers>
                  {stopResults.map((stop) => (
                    <ListItem key={stop.stop_id} label={stop.stop_name} onClick={() => handleAddStop(stop)} endContent={<Plus className="size-4" aria-hidden />} />
                  ))}
                </List>
              </Card>
            )}

            <Button
              label={pinActive ? "Finish pinning stops" : isRailExtension ? "Pin station on map" : "Pin stop on map"}
              variant={pinActive ? "primary" : "secondary"}
              size="sm"
              icon={<MapPin aria-hidden />}
              onClick={togglePinMode}
            />
            {pinActive && <Banner status="info" title="Click the map to pin a stop" />}
            {directionLoading && <p role="status" className="text-xs text-muted-foreground">Calculating route…</p>}
            {directionInfo && !directionLoading && (
              <Card padding={2} variant="muted" className="text-xs">
                {isRailExtension ? "Custom path" : "Mapbox route"} · ~{Math.round(directionInfo.durationSecs / 60)} min · {(directionInfo.distanceM / 1000).toFixed(1)} km
              </Card>
            )}
          </>
        )}

        {step === 3 && selectedRoute && (
          <>
            <TextInput label="Route name" value={routeName} onChange={setRouteName} width="100%" />
            <TextInput
              label="Branch suffix"
              value={branchSuffix}
              onChange={(value) => setBranchSuffix(value.slice(0, 2).toUpperCase())}
              description={`Displayed as ${selectedRoute.short_name}${branchSuffix || "R"}`}
              width="100%"
            />

            <fieldset className="flex flex-wrap gap-1">
              <legend className="mb-1 text-sm font-medium">Route colour</legend>
              {CUSTOM_ROUTE_COLORS.map((option) => (
                <IconButton
                  key={option}
                  label={`Select colour ${option}`}
                  aria-pressed={color === option}
                  variant={color === option ? "secondary" : "ghost"}
                  size="sm"
                  onClick={() => setColor(option)}
                  icon={
                    <span className="grid size-4 place-items-center rounded-sm" style={{ backgroundColor: option }} aria-hidden>
                      {color === option && <Check className="size-3 text-white" />}
                    </span>
                  }
                />
              ))}
            </fieldset>

            <Switch label={`Keep Route ${selectedRoute.short_name} running too`} value={keepOriginal} onChange={setKeepOriginal} />
            <Card padding={3} className="grid gap-3">
              <div>
                <h3 className="text-sm font-medium">Schedule</h3>
                <p className="text-xs text-muted-foreground">Selected branch runs about {parentWeeklyTrips.toLocaleString()} trips per week.</p>
              </div>
              <Selector
                label="Frequency vs parent"
                value={freqChip}
                options={[
                  { value: "quarter", label: "¼×" },
                  { value: "half", label: "½×" },
                  { value: "same", label: "Same" },
                  { value: "custom", label: "Custom" },
                ]}
                onChange={(value) => setFreqChip(value as FreqChip)}
                width="100%"
              />
              {freqChip === "custom" && (
                <NumberInput
                  label="Headway (minutes)"
                  min={5}
                  max={120}
                  value={customHeadway ? Number(customHeadway) : undefined}
                  onChange={(value) => setCustomHeadway(value == null ? "" : String(value))}
                />
              )}
              <Selector
                label="Direction"
                value={direction}
                options={[{ value: "one-way", label: "One-way" }, { value: "two-way", label: "Two-way" }]}
                onChange={(value) => setDirection(value === "one-way" ? "one-way" : "two-way")}
                width="100%"
              />
              <p className="text-xs text-muted-foreground">
                {selectedRoute.short_name}{branchSuffix} will run about {estimatedWeeklyTrips.toLocaleString()} trips per week.
              </p>
            </Card>
          </>
        )}
      </div>

      {step > 1 && (
        <footer className="flex shrink-0 gap-2 border-t border-border px-4 pb-4 pt-2">
          <Button label="Back" variant="secondary" icon={<ArrowLeft aria-hidden />} onClick={() => setStep((s) => (s - 1) as Step)} />
          {step === 2 ? (
            <Button
              label="Name and schedule"
              variant="primary"
              className="min-w-0 flex-1"
              endContent={<ArrowRight aria-hidden />}
              isDisabled={!canContinueFromStops}
              onClick={() => {
                if (pinActive) { onStopPinMode(); setPinActive(false); }
                setStep(3);
              }}
            />
          ) : (
            <Button
              label="Save route"
              variant="primary"
              className="min-w-0 flex-1"
              icon={<Check aria-hidden />}
              isLoading={saving}
              isDisabled={saving || !routeName.trim()}
              onClick={handleSave}
            />
          )}
        </footer>
      )}
    </div>
  );
}

function RouteCode({ color, code }: { color: string; code: string }) {
  return (
    <span className="grid size-8 shrink-0 place-items-center rounded-sm px-1 text-xs font-semibold text-white" style={{ backgroundColor: color }}>
      {code}
    </span>
  );
}
