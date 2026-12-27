"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { Scan } from "lucide-react";
import { busStops, geometry, opportunities } from "@/lib/game/lines";
import type { Service } from "@/lib/game/economy";
import type { GapEndpoint } from "@/lib/networkGaps";
import { coordinate, showRoutes } from "./mapLayers";
import { useStreetMap } from "./CareerMap";

interface NetworkProps {
  lines: Service[];
  preview?: Service;
  intro?: boolean;
  drawing?: boolean;
  picks?: GapEndpoint[];
  onStop?: (stop: GapEndpoint) => void;
  path?: [number, number][];
}

const noPicks: GapEndpoint[] = [];

export default function Network({
  lines,
  preview,
  intro,
  drawing = false,
  picks = noPicks,
  onStop,
  path,
}: NetworkProps) {
  const surface = useStreetMap();
  const visible = intro ? opportunities : lines;
  const focus = useMemo(
    () => (preview ? [preview] : visible),
    [preview, visible],
  );
  // Camera updates follow route selection, never frequency edits or passenger ticks.
  const frame =
    drawing || !focus.length ? "all" : focus.map((s) => s.id).join(",");
  const points = useMemo(
    () =>
      drawing || !focus.length
        ? busStops.map(coordinate)
        : focus.flatMap(geometry),
    [drawing, focus],
  );
  const bounds = useRef(points);
  useEffect(() => {
    bounds.current = points;
  }, [points]);
  const fit = useCallback(
    (animate: boolean) => {
      if (!surface) return;
      const map = surface.map;
      const coords = bounds.current;
      const xs = coords.map((p) => p[0]),
        ys = coords.map((p) => p[1]);
      const small = map.getContainer().clientHeight < 350;
      map.resize();
      map.fitBounds(
        [
          [Math.min(...xs), Math.min(...ys)],
          [Math.max(...xs), Math.max(...ys)],
        ],
        {
          maxZoom: 12,
          padding: small
            ? { top: 30, right: 48, bottom: 30, left: 40 }
            : Math.min(86, Math.round(map.getContainer().clientWidth * 0.15)),
          duration:
            animate && !matchMedia("(prefers-reduced-motion: reduce)").matches
              ? 400
              : 0,
        },
      );
    },
    [surface],
  );
  useEffect(() => {
    fit(true);
  }, [fit, frame]);
  useEffect(() => {
    if (!surface) return;
    const observer = new ResizeObserver(() => fit(false));
    observer.observe(surface.map.getContainer());
    return () => observer.disconnect();
  }, [fit, surface]);
  useEffect(() => {
    if (surface)
      showRoutes(surface.map, visible, preview, drawing, picks, path);
  }, [surface, visible, preview, drawing, picks, path]);

  // The button stays mounted between picks so keyboard focus survives a selection.
  const buttons = useMemo(() => {
    if (!surface || !drawing) return [];
    return busStops.map((stop) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "stop-pin";
      button.title = stop.name;
      button.setAttribute("aria-label", stop.name);
      return { stop, button };
    });
  }, [surface, drawing]);
  useEffect(() => {
    if (!surface) return;
    const markers = buttons.map(({ button, stop }) => {
      const marker = new surface.Marker({ element: button })
        .setLngLat(coordinate(stop))
        .addTo(surface.map);
      button.setAttribute("role", "button");
      return marker;
    });
    return () => {
      for (const marker of markers) marker.remove();
    };
  }, [buttons, surface]);
  useEffect(() => {
    for (const { button, stop } of buttons) {
      const index = picks.indexOf(stop);
      button.setAttribute("aria-pressed", String(index >= 0));
      button.textContent = index < 0 ? "" : String(index + 1);
      button.onclick = () => onStop?.(stop);
    }
  }, [buttons, picks, onStop]);
  if (!surface) return null;
  return (
    <button
      type="button"
      className="fit-routes"
      onClick={() => fit(true)}
      aria-label="Fit routes to map"
      title="Fit routes to map"
    >
      <Scan size={18} />
    </button>
  );
}
