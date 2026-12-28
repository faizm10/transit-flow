import type { Map as MapboxMap, GeoJSONSource } from "mapbox-gl";
import type { LiveVehicle } from "./operations";
import { formatSimDate } from "./simulation";
/** Stable numeric id from a trip_id string (for Mapbox feature-state) */
function tripIdToNum(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function drawVehicles(
  map: MapboxMap | null,
  vehicles: LiveVehicle[],
  date: string,
) {
  if (!map) return;
  const serviceDate = formatSimDate(date);
  const source = map.getSource("sim-vehicles") as GeoJSONSource | undefined;
  if (!source) return;
  source.setData({
    type: "FeatureCollection",
    features: vehicles.map((v) => ({
      type: "Feature",
      id: tripIdToNum(v.tripId),
      geometry: { type: "Point", coordinates: v.pos },
      properties: {
        color: v.color,
        icon: "tf-" + v.routeType + "-" + Math.ceil(3*v.load/v.capacity),
        bearing: v.bearing,
        routeName: v.routeName,
        lineName: v.lineName,
        tripId: v.tripId,
        destination: v.destination,
        startTime: v.startTime,
        endTime: v.endTime,
        nextStopName: v.nextStopName ?? "",
        secsToNextStop: Math.round(v.secsToNextStop),
        routeType: v.routeType, // 2=rail, 3=bus
        serviceDate,
      },
    })),
  });
}
