import type { Map as MapboxMap, GeoJSONSource } from "mapbox-gl";
import type { Operations } from "./operations";

// Draw original sprites at 3x so they stay crisp as the map zooms in.
export function vehicleSprite(
  train: boolean,
  bars: number,
  background = false,
) {
  const canvas = document.createElement("canvas");
  canvas.width = 60;
  canvas.height = train ? 120 : 84;
  const c = canvas.getContext("2d")!;
  c.scale(3, 3);
  const ink = background ? "#475569" : "#102b3c";
  function box(y: number, h: number, w: number, color: string, radius = 2) {
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(10 - w / 2, y, w, h, radius);
    c.fill();
  }
  const height = canvas.height / 3;
  const width = train ? 13 : 18;
  box(0, height, width + 2, "#fff", 5);
  box(1, height - 2, width, ink, 5);
  box(
    3,
    height - 6,
    width - 4,
    background ? "#b8c4d2" : train ? "#e2f6ff" : "#ffd269",
    3,
  );
  box(5, 4, width - 6, ink, 1);
  if (train) {
    box(21, 2, 13, ink, 0);
    box(25, 8, 7, "#568099");
  }
  for (let i = 0; i < 3; i++)
    box(18 - i * 3, 2, width - 6, bars > i ? ink : "#ffffff", 0);
  return c.getImageData(0, 0, canvas.width, canvas.height);
}

/** Style changes drop images, so this also runs after one. */
export function addVehicleImages(map: MapboxMap) {
  for (const type of [2, 3])
    for (let i = 0; i <= 3; i++) {
      const id = "tf-" + type + "-" + i;
      if (!map.hasImage(id))
        map.addImage(id, vehicleSprite(type === 2, i), { pixelRatio: 3 });
    }
}

export function addVehicleLayers(map: MapboxMap) {
  const empty = { type: "FeatureCollection" as const, features: [] };
  map.addSource("sim-vehicles", { type: "geojson", data: empty });
  map.addSource("sim-crowds", { type: "geojson", data: empty });
  map.addLayer({
    id: "waiting",
    type: "circle",
    source: "sim-crowds",
    paint: {
      "circle-radius": [
        "interpolate",
        ["linear"],
        ["get", "waiting"],
        0,
        1,
        15,
        4,
        100,
        8,
        500,
        14,
      ],
      "circle-color": "#173951",
      "circle-stroke-color": "#fff",
      "circle-stroke-width": 1,
      "circle-opacity": 0.8,
    },
  });
  map.addLayer({
    id: "boarding",
    type: "circle",
    source: "sim-crowds",
    filter: ["==", ["get", "board"], true],
    paint: {
      "circle-color": "#39e1b2",
      "circle-opacity": 0.35,
      "circle-radius": 16,
      "circle-stroke-width": 2,
      "circle-stroke-color": "#00845c",
    },
  });
  map.addLayer({
    id: "queues",
    type: "symbol",
    source: "sim-crowds",
    minzoom: 10.5,
    layout: {
      "text-field": ["concat", ["to-string", ["get", "waiting"]], " waiting"],
      "text-size": 11,
      "text-offset": [0, 1.7],
    },
    paint: {
      "text-color": "#0b2235",
      "text-halo-width": 1.5,
      "text-halo-color": "#fff",
    },
  });
  addVehicleImages(map);
  map.addLayer({
    id: "sim-vehicles-dot",
    type: "symbol",
    source: "sim-vehicles",
    layout: {
      "icon-image": ["get", "icon"],
      "icon-rotate": ["get", "bearing"],
      "icon-rotation-alignment": "map",
      "icon-size": [
        "interpolate",
        ["linear"],
        ["zoom"],
        6,
        0.62,
        10,
        0.88,
        15,
        1.6,
      ],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    },
  });
  map.addLayer({
    id: "sim-vehicles-label",
    type: "symbol",
    source: "sim-vehicles",
    layout: {
      "text-field": ["get", "routeName"],
      "text-size": 11,
      "text-font": ["DIN Offc Pro Bold", "Arial Unicode MS Bold"],
      "text-offset": [0, -2],
      "text-anchor": "center",
    },
    paint: {
      "text-color": ["get", "color"],
      "text-halo-width": 1.6,
      "text-halo-color": "#fff",
    },
  });
}
/** Undefined once the map is removed, for example after a switch to career mode. */
export const liveSource = (map: MapboxMap | null, id: string) =>
  map?.getCanvas()?.isConnected
    ? (map.getSource(id) as GeoJSONSource | undefined)
    : undefined;
export function drawCrowds(
  map: MapboxMap | null,
  engine?: Operations,
  now = 0,
) {
  const source = liveSource(map, "sim-crowds");
  if (!source) return;
  const groups = new Map<
    string,
    { coords: [number, number]; waiting: number; board: boolean }
  >();
  if (engine)
    for (const q of engine.platforms.values()) {
      const board =
        now - q.lastBoard < 35 &&
        !matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!q.waiting && !board) continue;
      const key = q.stop.lon + "," + q.stop.lat;
      const group = groups.get(key) ?? {
        coords: [q.stop.lon, q.stop.lat],
        waiting: 0,
        board: false,
      };
      group.waiting += q.waiting;
      group.board ||= board;
      groups.set(key, group);
    }
  source.setData({
    type: "FeatureCollection",
    features: Array.from(groups.values(), (g) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: g.coords },
      properties: { waiting: g.waiting, board: g.board },
    })),
  });
}
