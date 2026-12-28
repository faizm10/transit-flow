/** Mapbox Directions allows up to 25 coordinates per request. */
function sampleCoords(coords: [number, number][]): [number, number][] {
  if (coords.length <= 25) return coords;
  return coords.filter(
    (_, i) =>
      i === 0 ||
      i === coords.length - 1 ||
      i % Math.ceil(coords.length / 23) === 0,
  );
}

export type DirectionsProfile = "driving" | "driving-traffic";

export async function fetchMapboxDirections(
  coords: [number, number][],
  profile: DirectionsProfile = "driving",
  signal?: AbortSignal,
): Promise<{
  geometry: [number, number][];
  distanceM: number;
  durationSecs: number;
  legSeconds?: number[];
}> {
  const token = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN;
  if (!token) throw new Error("Mapbox token missing");
  const sampled = sampleCoords(coords);
  const coordStr = sampled.map(([lon, lat]) => `${lon},${lat}`).join(";");
  const url =
    `https://api.mapbox.com/directions/v5/mapbox/${profile}/${coordStr}` +
    `?access_token=${token}&geometries=geojson&overview=full`;
  const res = await fetch(url, {signal});
  if (!res.ok) throw new Error(`Directions API ${res.status}`);
  const data = await res.json();
  const geometry = data.routes?.[0]?.geometry?.coordinates as [number, number][] | undefined;
  const distance = data.routes?.[0]?.distance as number | undefined;
  const duration = data.routes?.[0]?.duration as number | undefined;
  if (!geometry || geometry.length < 2) {
    throw new Error("No route found between these points");
  }
  const legs = data.routes?.[0]?.legs;
  const valid = Array.isArray(legs) && legs.length === coords.length - 1 &&
    legs.every((leg: { duration: number }) => Number.isFinite(leg.duration) && leg.duration >= 0);
  return {
    geometry,
    legSeconds: valid ? legs.map((leg: { duration: number }) => leg.duration) : undefined,
    distanceM: distance ?? 0,
    durationSecs: duration ?? 0,
  };
}

/** Current traffic when the profile is available, otherwise the ordinary road route. */
export async function fetchTrafficAwareRoad(
  coords: [number, number][],
): Promise<{
  geometry: [number, number][];
  distanceM: number;
  durationSecs: number;
}> {
  try {
    return await fetchMapboxDirections(coords, "driving-traffic");
  } catch {
    return await fetchMapboxDirections(coords, "driving");
  }
}
