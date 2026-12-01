/**
 * Background sync of what this browser has drawn on /map.
 *
 * Custom routes and stations live in localStorage (hooks/useRoutes.ts,
 * hooks/useStations.ts). After any change, and once when the map loads, the
 * full snapshot is POSTed to /api/drawings so the owner dashboard can show it.
 * The browser is identified by a random id kept in localStorage; nothing else
 * about the visitor is sent. Failures are silent and retried on the next
 * change.
 *
 * Reads localStorage directly rather than React state, so a snapshot is never
 * sent before the stored drawings have loaded (an empty snapshot marks every
 * drawing from this browser as deleted).
 */

const DEVICE_KEY = "transitflow_device_id";
const ROUTES_KEY = "transitflow_custom_routes";
const STATIONS_KEY = "transitflow_custom_stations";
const DELAY_MS = 3000;

let timer: ReturnType<typeof setTimeout> | undefined;
let lastSent: string | null = null;
let listening = false;

/** Parsed array, [] when the key is unset, or null when it can't be read. */
function readList(key: string): unknown[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function deviceId(): string | null {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

function flush(): void {
  clearTimeout(timer);
  timer = undefined;

  const id = deviceId();
  const routes = readList(ROUTES_KEY);
  const stations = readList(STATIONS_KEY);
  if (!id || routes === null || stations === null) return;

  const body = JSON.stringify({ deviceId: id, routes, stations });
  if (body === lastSent) return;

  fetch("/api/drawings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    // Lets a send started as the tab closes finish; browsers cap keepalive
    // bodies at 64 KB.
    keepalive: body.length < 60_000,
  })
    .then((res) => {
      if (res.ok) lastSent = body;
    })
    .catch(() => {});
}

/** Queue a sync. Calls within a few seconds of each other send once. */
export function scheduleDrawingSync(): void {
  if (typeof window === "undefined") return;
  if (!listening) {
    listening = true;
    // Send a pending change if the tab is closed before the timer fires.
    window.addEventListener("pagehide", () => {
      if (timer !== undefined) flush();
    });
  }
  clearTimeout(timer);
  timer = setTimeout(flush, DELAY_MS);
}
