"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import type { MapMouseEvent } from "mapbox-gl";
import { Scan } from "lucide-react";
import { busStops, geometry, opportunities } from "@/lib/game/lines";
import type { Service } from "@/lib/game/economy";
import type { GapEndpoint } from "@/lib/networkGaps";
import { zoneText, type Metric, type Zone } from "@/lib/game/need";
import { coordinate, showRoutes, showNeed, showStops } from "./mapLayers";
import { useStreetMap } from "./CareerMap";

interface NetworkProps {
  lines: Service[];
  preview?: Service;
  zones?: Zone[];
  metric?: Metric;
  drawing?: boolean;
  /** Keep a view carried over from the sandbox instead of fitting the region. */
  hold?: boolean;
  available?: GapEndpoint[];
  onPlace?: (lat: number, lon: number) => void;
  picks?: GapEndpoint[];
  onStop?: (stop: GapEndpoint) => void;
  path?: [number, number][];
}

const noPicks: GapEndpoint[] = [];
const region = opportunities.flatMap((service) =>
  service.stops.map(coordinate),
);

export default function Network({
  lines,
  preview,
  zones,
  metric = "Off",
  drawing = false,
  hold = false,
  available = busStops,
  onPlace,
  picks = noPicks,
  onStop,
  path,
}: NetworkProps) {
  const surface = useStreetMap();
  const visible = lines;
  const locations = useMemo(
    () => new Map(available.map((stop) => [stop.code, stop])),
    [available],
  );
  const focus = useMemo(
    () => (preview ? [preview] : visible),
    [preview, visible],
  );
  // Camera updates follow route selection, never frequency edits or passenger ticks.
  const frame = drawing
    ? "drawing:" + picks.map((stop) => stop.code).join(",")
    : focus.map((s) => s.id).join(",");
  const points = useMemo(() => {
    if (drawing)
      return picks.length
        ? [...picks.map(coordinate), ...(path ?? [])]
        : region;
    return focus.length ? focus.flatMap(geometry) : region;
  }, [drawing, picks, focus, path]);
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
      if (coords.length === 1) {
        // Keep the wider view when picking stops on the map.
        if (!map.getBounds()?.contains(coords[0]))
          map.jumpTo({ center: coords[0] });
        return;
      }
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
  const held = hold && surface?.kept;
  useEffect(() => {
    if (!held && (!drawing || !onPlace)) fit(true);
  }, [fit, frame, path, drawing, onPlace, held]);
  useEffect(() => {
    if (!surface || held) return;
    const observer = new ResizeObserver(() => fit(false));
    observer.observe(surface.map.getContainer());
    return () => observer.disconnect();
  }, [fit, surface, held]);
  useEffect(() => {
    if (surface)
      showRoutes(surface.map, visible, preview, drawing, picks, path);
  }, [surface, visible, preview, drawing, picks, path]);

  useEffect(() => {
    if (!surface) return;
    const { map } = surface;
    if (drawing) showStops(map, available);
    for (const layer of ["bus-pins", "bus-labels"])
      map.setLayoutProperty(
        layer,
        "visibility",
        drawing && !onPlace ? "visible" : "none",
      );
  }, [surface, drawing, available, onPlace]);

  useEffect(() => {
    if (surface) showNeed(surface.map, zones ?? [], metric);
  }, [surface, zones, metric]);

  useEffect(() => {
    if (!surface || (!drawing && !zones) || !onStop) return;
    const { map } = surface;
    const canvas = map.getCanvas();
    if (drawing && onPlace) {
      const drop = (e: MapMouseEvent) => {
        const { lat, lng } = e.lngLat.wrap();
        onPlace(lat, lng);
      };
      canvas.style.cursor = "crosshair";
      map.on("click", drop);
      return () => {
        map.off("click", drop);
        canvas.style.cursor = "";
      };
    }
    const tip = new surface.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
      className: "bus-tip",
    });
    function nearest({ point }: MapMouseEvent) {
      if (!map.getLayer("bus-pins")) return;
      const { x, y } = point;
      const matches = map.queryRenderedFeatures(
        [
          [x - 6, y - 6],
          [x + 6, y + 6],
        ],
        {
          layers: !drawing && zones ? ["bus-pins", "need-areas"] : ["bus-pins"],
        },
      );
      let best: GapEndpoint | undefined;
      let distance = Infinity;
      for (const match of matches) {
        const stop = locations.get(match.properties?.code);
        if (!stop) continue;
        const d = map.project(coordinate(stop)).dist(point);
        if (d < distance) {
          best = stop;
          distance = d;
        }
      }
      return best;
    }
    function clear() {
      canvas.style.cursor = "";
      tip.remove();
    }
    function hover(event: MapMouseEvent) {
      const stop = nearest(event);
      if (!stop) return clear();
      canvas.style.cursor = "pointer";
      const zone = zones?.find((z) => z.stop.code === stop.code);
      tip
        .setLngLat(coordinate(stop))
        .setText(
          zone
            ? stop.name + " · " + zone.level + " need · " + zoneText(zone)
            : stop.name,
        )
        .addTo(map);
    }
    function pick(event: MapMouseEvent) {
      const stop = nearest(event);
      if (stop) onStop?.(stop);
    }
    map.on("click", pick);
    map.on("mousemove", hover);
    map.on("mouseout", clear);
    map.on("movestart", clear);
    return () => {
      map.off("click", pick);
      map.off("mousemove", hover);
      map.off("mouseout", clear);
      map.off("movestart", clear);
      clear();
    };
  }, [surface, drawing, onStop, zones, locations, onPlace]);

  // Only the selected stops need DOM markers. The full network is a map layer.
  useEffect(() => {
    if (!surface || !drawing) return;
    const markers = picks.map((stop, i) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "stop-pin";
      button.setAttribute("aria-label", stop.name);
      button.textContent = String(i + 1);
      button.onclick = (event) => {
        event.stopPropagation();
        onStop?.(stop);
      };
      const marker = new surface.Marker({ element: button })
        .setLngLat(coordinate(stop))
        .addTo(surface.map);
      button.setAttribute("role", "button");
      return marker;
    });
    return () => {
      for (const marker of markers) marker.remove();
    };
  }, [surface, drawing, picks, onStop]);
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
