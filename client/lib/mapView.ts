import type { Map as MapboxMap } from "mapbox-gl";

/** The base map shared by the sandbox and career mode. */
export const isDark = () => document.documentElement.classList.contains("dark");
export const baseStyle = (dark: boolean) =>
  dark ? "mapbox://styles/mapbox/dark-v11" : "mapbox://styles/mapbox/light-v11";

export function tintWater(map: MapboxMap, dark: boolean) {
  if (!dark && map.getLayer("water"))
    map.setPaintProperty("water", "fill-color", "#a7c7ca");
}

/** Each mode has its own map. This carries the view from one to the next. */
type Camera = { center: [number, number]; zoom: number };
let camera: Camera | null = null;
export const savedCamera = () => camera;
export function saveCamera(map: MapboxMap) {
  const { lng, lat } = map.getCenter();
  camera = { center: [lng, lat], zoom: map.getZoom() };
}
