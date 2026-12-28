"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Map as MapboxMap } from "mapbox-gl";
import type { SimTrip } from "@/lib/simulation";
import { createOperations } from "@/lib/operations";
import { drawVehicles } from "@/lib/drawVehicles";
import { liveSource } from "@/lib/vehicleLayers";

export function usePlayback(
  trips: SimTrip[],
  start: number,
  end: number,
  playing: boolean,
  speed: number,
  date: string,
  map: MapboxMap | null,
  stop: () => void,
) {
  const [live, setLive] = useState(false);
  const previousTrips = useRef(trips);
  const [clock] = useState(() => {
    const listeners = new Set<() => void>();
    let engine = createOperations([], { live: false, seed: 1 });
    let current = start;
    let display = { time: start };
    let published = 0;
    let positions = engine.vehicles();
    return {
      get time() {
        return current;
      },
      get engine() {
        return engine;
      },
      get positions() {
        return positions;
      },
      snapshot: () => display,
      subscribe: (fn: () => void) => {
        listeners.add(fn);
        return () => {
          listeners.delete(fn);
        };
      },
      reset(next: typeof engine) {
        engine = next;
        published = 0;
      },
      update(at: number, force: boolean) {
        current = at;
        engine.advance(at);
        positions = engine.vehicles(at);
        if (force || performance.now() - published >= 250) {
          // A reload or a live-condition toggle replaces the engine even
          // when the paused clock stays at exactly the same time.
          display = { time: at };
          published = performance.now();
          for (const notify of listeners) notify();
        }
      },
    };
  });
  const seek = useCallback(
    (at: number, reset = false) => {
      if (reset || at < clock.time)
        clock.reset(createOperations(trips, { live, seed: 42 }));
      clock.update(at, true);
      drawVehicles(map, clock.positions, date);
    },
    [clock, trips, live, map, date],
  );
  useEffect(() => {
    seek(previousTrips.current === trips ? clock.time : start, true);
    previousTrips.current = trips;
    return () => {
      if (liveSource(map, "sim-vehicles")) drawVehicles(map, [], date);
    };
  }, [seek, start, clock, trips, map, date]);
  useEffect(() => {
    if (!playing) return;
    if (clock.time >= end) seek(start, true);
    let previous = performance.now();
    let handle = 0;
    function tick(now: number) {
      const t = Math.min(
        end,
        clock.time + (Math.max(0, now - previous) * speed) / 1000,
      );
      previous = now;
      clock.update(t, t >= end);
      drawVehicles(map, clock.positions, date);
      if (t >= end) stop();
      else handle = requestAnimationFrame(tick);
    }
    handle = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(handle);
  }, [clock, playing, speed, start, end, seek, stop, date, map]);
  return { clock, live, setLive, setCurrentTime: (t: number) => seek(t) };
}
