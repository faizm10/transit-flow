"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import {
  SimTrip,
  SimulationData,
  SimulationState,
  buildSimulationUrl,
  buildCustomSimulationTrips,
  getCustomRouteIdFromSelection,
  nextSpeed,
} from "@/lib/simulation";
import type { Map as MapboxMap } from "mapbox-gl";
import { usePlayback } from "./usePlayback";
import { type CustomRoute } from "@/lib/gtfs";

const DEFAULT_ROUTES = ["KI", "LW", "LE", "BR", "ST", "RH", "MI"];
const DEFAULT_START_HOUR = 6; // 6 AM

function startHourToHHMM(hour: number): string {
  const h = Math.floor(hour) % 24;
  const m = Math.round((hour % 1) * 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function useSimulation(
  customRoutes: CustomRoute[],
  map: MapboxMap | null,
) {
  const [startHour, setStartHour] = useState<number>(DEFAULT_START_HOUR);

  const startSec = startHour * 3600;
  const endSec = startSec + 86400; // always 24-hour window

  const [state, setState] = useState<SimulationState>({
    trips: [],
    startTime: startSec,
    endTime: endSec,
    playing: false,
    speed: 10,
    loading: false,
    error: null,
  });

  const [selectedRoutes, setSelectedRoutes] =
    useState<string[]>(DEFAULT_ROUTES);
  const [date, setDate] = useState<string>(
    new Date().toISOString().split("T")[0],
  );

  const stop = useCallback(
    () => setState((prev) => ({ ...prev, playing: false })),
    [],
  );
  const playback = usePlayback(
    state.trips,
    state.startTime,
    state.endTime,
    state.playing,
    state.speed,
    date,
    map,
    stop,
  );
  const hasEverLoadedRef = useRef(false);
  const requestRef = useRef<AbortController | null>(null);
  useEffect(() => () => requestRef.current?.abort(), []);

  // ── Controls ───────────────────────────────────────────────────────────────
  const togglePlay = useCallback(() => {
    setState((prev) => ({ ...prev, playing: !prev.playing, error: null }));
  }, []);

  const clearSimulation = useCallback(() => {
    requestRef.current?.abort();
    hasEverLoadedRef.current = false;
    setState((prev) => ({
      ...prev,
      trips: [],
      playing: false,
      loading: false,
      error: null,
    }));
  }, []);

  const cycleSpeed = useCallback(() => {
    setState((prev) => ({ ...prev, speed: nextSpeed(prev.speed) }));
  }, []);

  // ── Load simulation ────────────────────────────────────────────────────────
  const loadSimulation = useCallback(
    async (params?: {
      routes?: string[];
      startHour?: number;
      date?: string;
    }) => {
      requestRef.current?.abort();
      const controller = new AbortController();
      requestRef.current = controller;
      const routes = params?.routes ?? selectedRoutes;
      const hour = params?.startHour ?? startHour;
      const start = startHourToHHMM(hour);
      const d = params?.date ?? date;
      const customRouteIds = routes
        .map(getCustomRouteIdFromSelection)
        .filter((id): id is string => id !== null);
      const goRoutes = routes.filter(
        (route) => getCustomRouteIdFromSelection(route) === null,
      );

      hasEverLoadedRef.current = true;
      setState((prev) => ({
        ...prev,
        loading: true,
        error: null,
        playing: false,
        trips: [],
      }));

      try {
        const customTrips = buildCustomSimulationTrips(
          customRoutes,
          customRouteIds,
          { start, date: d },
        );
        const windowStart = hour * 3600;
        let data: SimulationData = {
          startSeconds: windowStart,
          endSeconds: windowStart + 86400,
          trips: [],
        };

        if (goRoutes.length > 0) {
          const url = buildSimulationUrl({ routes: goRoutes, start, date: d });
          const res = await fetch(url, { signal: controller.signal });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          data = await res.json();
        }
        if (controller.signal.aborted) return;
        const trips = [...data.trips, ...customTrips];

        setState((prev) => ({
          ...prev,
          trips,
          startTime: data.startSeconds,
          endTime: data.endSeconds,
          loading: false,
        }));
      } catch (err) {
        if (controller.signal.aborted) return;
        setState((prev) => ({
          ...prev,
          loading: false,
          error:
            err instanceof Error ? err.message : "Failed to load simulation",
        }));
      }
    },
    [selectedRoutes, startHour, date, customRoutes],
  );

  function selectGoRoutes() {
    clearSimulation();
    setSelectedRoutes((previous) => {
      const goRoutes = previous.filter(
        (route) => getCustomRouteIdFromSelection(route) === null,
      );
      return goRoutes.length ? goRoutes : DEFAULT_ROUTES;
    });
  }

  // ── Lookup a trip by id (for vehicle popup) ────────────────────────────────
  const getTripById = useCallback(
    (tripId: string): SimTrip | undefined => {
      return state.trips.find((t) => t.trip_id === tripId);
    },
    [state.trips],
  );

  return {
    ...state,
    selectedRoutes,
    date,
    startHour,
    hasEverLoaded: hasEverLoadedRef.current,
    ...playback,
    setSelectedRoutes,
    selectGoRoutes,
    setDate,
    setStartHour,

    togglePlay,
    cycleSpeed,
    loadSimulation,
    clearSimulation,
    getTripById,
  };
}
