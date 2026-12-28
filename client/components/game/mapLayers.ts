import type { Metric, Zone } from "@/lib/game/need";
import type { Map as StreetMap, GeoJSONSource } from "mapbox-gl";
import type { LiveVehicle } from "@/lib/operations";
import type { Weekday, ScheduledVehicle } from "@/lib/game/weekday";
import { vehicleSprite } from "@/lib/vehicleLayers";
import { geometry, palette } from "@/lib/game/lines";
import type { Service } from "@/lib/game/economy";
import type { GapEndpoint } from "@/lib/networkGaps";

type Coord = [number, number];
export const coordinate = (s: GapEndpoint): Coord => [s.lon, s.lat];

export function installLayers(map: StreetMap, dark: boolean) {
  for (const id of [
    "bus-locations",
    "go-tracks",
    "go-buses",
    "ttc",
    "need",
    "routes",
    "stops",
    "vehicles",
  ]) {
    map.addSource(id, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
  }
  const smooth = { "line-cap": "round", "line-join": "round" } as const;
  map.addLayer({
    id: "career-ttc",
    type: "line",
    source: "ttc",
    layout: { ...smooth, "line-sort-key": ["case", ["get", "rapid"], 1, 0] },
    paint: {
      "line-width": ["case", ["get", "rapid"], 3.5, 1],
      "line-color": [
        "coalesce",
        ["get", "color"],
        dark ? "#f19a9c" : "#c4373b",
      ],
      "line-opacity": ["case", ["get", "rapid"], 0.85, 0.35],
    },
  });
  map.addLayer({
    id: "career-bus",
    type: "line",
    source: "go-buses",
    layout: smooth,
    paint: {
      "line-width": 1.6,
      "line-color": dark ? "#88c9bc" : "#167465",
      "line-opacity": 0.48,
    },
  });
  map.addLayer({
    id: "career-rail",
    type: "line",
    source: "go-tracks",
    layout: smooth,
    paint: {
      "line-width": 2,
      "line-color": dark ? "#9caab9" : "#475569",
      "line-opacity": 0.58,
    },
  });
  map.addLayer({
    id: "need-areas",
    type: "circle",
    source: "need",

    paint: {
      "circle-radius": [
        "interpolate",
        ["linear"],
        ["zoom"],
        7,
        ["get", "size"],
        10,
        ["*", 2.5, ["get", "size"]],
        14,
        ["*", 7, ["get", "size"]],
      ],
      "circle-color": ["get", "color"],
      "circle-opacity": 0.61,
      "circle-stroke-width": 0.5,
      "circle-stroke-color": ["get", "color"],
      "circle-stroke-opacity": 0.35,
    },
  });
  map.addLayer({
    id: "route-outline",
    type: "line",
    source: "routes",
    layout: smooth,
    paint: { "line-width": 8, "line-color": "#fff", "line-opacity": 0.92 },
  });
  for (const draft of [false, true]) {
    map.addLayer({
      id: draft ? "proposal" : "service",
      type: "line",
      source: "routes",
      layout: smooth,
      filter: ["==", ["get", "draft"], draft],
      paint: {
        "line-width": 5,
        "line-color": ["get", "color"],
        ...(draft ? { "line-dasharray": [2, 1.3] } : {}),
      },
    });
  }
  map.addLayer({
    id: "rail-sleepers",
    source: "routes",
    type: "line",
    filter: ["==", ["get", "rail"], true],
    paint: { "line-width": 2, "line-dasharray": [3, 2], "line-color": "#fff" },
  });
  map.addLayer({
    id: "stops",
    source: "stops",
    type: "circle",
    paint: {
      "circle-radius": 5,
      "circle-color": "#fff",
      "circle-stroke-color": ["get", "color"],
      "circle-stroke-width": 3,
    },
  });
  map.addLayer({
    id: "names",
    source: "stops",
    type: "symbol",
    layout: {
      "text-field": ["get", "label"],
      "text-size": 13,
      "text-variable-anchor": ["top", "bottom", "right", "left"],
      "text-radial-offset": 1.1,
      "text-font": ["DIN Offc Pro Bold", "Arial Unicode MS Bold"],
    },
    paint: {
      "text-color": dark ? "#fff" : "#12221c",
      "text-halo-color": dark ? "#111827" : "#fff",
      "text-halo-width": 2,
    },
  });
  map.addLayer({
    id: "bus-pins",
    source: "bus-locations",
    type: "circle",
    layout: { visibility: "none" },
    paint: {
      "circle-color": "#fff",
      "circle-radius": [
        "interpolate",
        ["linear"],
        ["zoom"],
        7,
        2,
        10,
        4.5,
        14,
        7,
      ],
      "circle-stroke-color": "#09573d",
      "circle-stroke-width": [
        "interpolate",
        ["linear"],
        ["zoom"],
        7,
        1.3,
        11,
        2.5,
      ],
    },
  });
  map.addLayer({
    id: "bus-labels",
    source: "bus-locations",
    type: "symbol",
    minzoom: 11.5,
    layout: {
      visibility: "none",
      "text-field": ["get", "name"],
      "text-size": 12,
      "text-variable-anchor": ["bottom", "top", "right", "left"],
      "text-radial-offset": 1.25,
      "text-font": ["DIN Offc Pro Medium", "Arial Unicode MS Regular"],
    },
    paint: {
      "text-color": dark ? "#fff" : "#123627",
      "text-halo-color": dark ? "#111827" : "#fff",
      "text-halo-width": 2,
    },
  });
  map.addImage("background-bus", vehicleSprite(false, 0, true), {
    pixelRatio: 3,
  });
  map.addImage("background-train", vehicleSprite(true, 0, true), {
    pixelRatio: 3,
  });
  for (const type of [2, 3])
    for (let level = 0; level <= 3; level++) {
      map.addImage(type + "-" + level, vehicleSprite(type === 2, level), {
        pixelRatio: 3,
      });
    }
  map.addLayer({
    id: "vehicles",
    source: "vehicles",
    type: "symbol",
    layout: {
      "icon-image": ["get", "icon"],
      "icon-rotate": ["get", "bearing"],
      "icon-rotation-alignment": "map",
      "icon-size": ["case", ["get", "background"], 0.46, 1],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "symbol-sort-key": ["case", ["get", "background"], 0, 1],
    },
  });
}
export function showStops(map: StreetMap, stops: GapEndpoint[]) {
  map.getSource<GeoJSONSource>("bus-locations")?.setData({
    type: "FeatureCollection",
    features: stops.map((stop) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: coordinate(stop) },
      properties: { code: stop.code, name: stop.name },
    })),
  });
}
export function showExisting(map: StreetMap, day: Weekday | null) {
  const lines = Object.values(day?.lines ?? {});
  for (const type of [2, 3]) {
    map
      .getSource<GeoJSONSource>(type === 2 ? "go-tracks" : "go-buses")
      ?.setData({
        type: "MultiLineString",
        coordinates: lines.filter((l) => l.type === type).map((l) => l.path),
      });
  }
}
export interface TtcRoute {
  rapid: boolean;
  color: string | null;
  path: Coord[];
}
export function showTtc(map: StreetMap, routes: TtcRoute[]) {
  map.getSource<GeoJSONSource>("ttc")?.setData({
    type: "FeatureCollection",
    features: routes.map(({ rapid, color, path }) => ({
      type: "Feature",
      geometry: { type: "LineString", coordinates: path },
      properties: { rapid, color },
    })),
  });
}
export function showRoutes(
  map: StreetMap,
  lines: Service[],
  preview: Service | undefined,
  drawing: boolean,
  picks: GapEndpoint[],
  path?: Coord[],
) {
  const routes: GeoJSON.FeatureCollection<GeoJSON.LineString> = {
    type: "FeatureCollection",
    features: [],
  };
  const stops: GeoJSON.FeatureCollection<GeoJSON.Point> = {
    type: "FeatureCollection",
    features: [],
  };
  function add(coords: Coord[], color: string, draft: boolean, rail = false) {
    routes.features.push({
      type: "Feature",
      geometry: { type: "LineString", coordinates: coords },
      properties: { color, draft, rail },
    });
  }
  const services = lines.slice();
  if (preview && !services.some((s) => s.id === preview.id))
    services.push(preview);
  for (const [index, line] of services.entries()) {
    const draft = index === lines.length;
    const color = draft ? "#007552" : palette[index % palette.length];
    add(geometry(line), color, draft, line.vehicle === "rail");
    if (drawing) continue;
    for (const stop of line.stops) {
      const label =
        preview?.id === line.id
          ? stop.name.replace(
              / GO Bus| GO$| Bus Terminal| Transitway Station| @.*/g,
              "",
            )
          : "";
      stops.features.push({
        type: "Feature",
        properties: { color, label },
        geometry: { type: "Point", coordinates: coordinate(stop) },
      });
    }
  }
  if (drawing && picks.length >= 2)
    add(path ?? picks.map(coordinate), "#095de3", true);
  map.getSource<GeoJSONSource>("routes")?.setData(routes);
  map.getSource<GeoJSONSource>("stops")?.setData(stops);
}
export function showVehicles(
  map: StreetMap,
  players: LiveVehicle[],
  existing: ScheduledVehicle[],
) {
  const data: GeoJSON.FeatureCollection<GeoJSON.Point> = {
    type: "FeatureCollection",
    features: [],
  };
  function add(
    v: Pick<ScheduledVehicle, "pos" | "bearing">,
    icon: string,
    background: boolean,
  ) {
    data.features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: v.pos },
      properties: { background, icon, bearing: v.bearing },
    });
  }
  for (const v of existing)
    add(v, v.routeType === 2 ? "background-train" : "background-bus", true);
  for (const v of players)
    add(v, v.routeType + "-" + Math.ceil((3 * v.load) / v.capacity), false);
  map.getSource<GeoJSONSource>("vehicles")?.setData(data);
}

export function showNeed(map: StreetMap, zones: Zone[], metric: Metric) {
  map.getSource<GeoJSONSource>("need")?.setData({
    type: "FeatureCollection",
    features: [...zones].reverse().map(({ stop, score, level }) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: coordinate(stop) },
      properties: {
        code: stop.code,
        score,
        size: Math.min(10, Math.sqrt(score) / 19 + 1),
        color:
          metric === "Service"
            ? "#336daa"
            : metric === "Homes"
              ? "#9261af"
              : "#ed795b",
      },
    })),
  });
}
