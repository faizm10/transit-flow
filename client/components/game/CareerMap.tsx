"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Map as StreetMap, Marker, Popup } from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import PanelToggle from "@/components/map/PanelToggle";
import { dayType } from "@/lib/game/calendar";
import type { StartingNetwork } from "@/lib/game/career";
import type { Service } from "@/lib/game/economy";
import { replacedShapes } from "@/lib/game/goLines";
import { withoutLines, type Weekday } from "@/lib/game/weekday";
import {
  baseStyle,
  isDark,
  saveCamera,
  savedCamera,
  tintWater,
} from "@/lib/mapView";
import {
  installLayers,
  showExisting,
  showTtc,
  type TtcRoute,
} from "./mapLayers";

type Surface = {
  map: StreetMap;
  Marker: typeof Marker;
  Popup: typeof Popup;
  /** The view came from the sandbox. */
  kept: boolean;
};
const MapContext = createContext<Surface | null>(null);
const Timetable = createContext<Weekday | null>(null);
export const useStreetMap = () => useContext(MapContext);
export const useWeekday = () => useContext(Timetable);

// Keep one WebGL canvas alive across the menu, planning, operations and reports.
export function CareerMap({
  children,
  network,
  serviceDay,
  ttc,
  lines,
}: {
  children: ReactNode;
  network: StartingNetwork;
  serviceDay: number;
  ttc: boolean;
  lines: Service[];
}) {
  const container = useRef<HTMLDivElement>(null);
  const [surface, setSurface] = useState<Surface | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const kind = dayType(serviceDay);
  const [days, setDays] = useState<
    Partial<Record<ReturnType<typeof dayType>, Weekday>>
  >({});
  const day = days[kind] ?? null;
  const [missing, setMissing] = useState(false);
  // The player's version of a GO line takes the place of GO's own trips.
  const edited = lines.flatMap((s) => s.go ?? []).join(",");
  const timetable = useMemo(
    () =>
      network === "go" && day
        ? withoutLines(day, replacedShapes(edited ? edited.split(",") : []))
        : null,
    [network, day, edited],
  );
  useEffect(() => {
    if (network !== "go" || day) return;
    const controller = new AbortController();
    fetch("/gotransit/derived/career_" + kind + ".json", {
      signal: controller.signal,
    })
      .then((r) => r.json())
      .then((data: Weekday) => {
        if (!Array.isArray(data.trips) || !data.lines)
          throw Error("Invalid timetable");
        if (!controller.signal.aborted) {
          setDays((prev) => ({ ...prev, [kind]: data }));
          setMissing(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setMissing(true);
      });
    return () => controller.abort();
  }, [network, day, kind]);
  useEffect(() => {
    if (surface) showExisting(surface.map, timetable);
  }, [surface, timetable]);

  const [ttcRoutes, setTtcRoutes] = useState<TtcRoute[] | null>(null);
  useEffect(() => {
    if (!ttc || ttcRoutes) return;
    const controller = new AbortController();
    // Competition uses bundled data, so a failed download only hides the lines.
    fetch("/gotransit/derived/career_ttc.json", { signal: controller.signal })
      .then((r) => r.json())
      .then((routes: TtcRoute[]) => {
        if (!controller.signal.aborted) setTtcRoutes(routes);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [ttc, ttcRoutes]);
  useEffect(() => {
    if (surface) showTtc(surface.map, ttc && ttcRoutes ? ttcRoutes : []);
  }, [surface, ttc, ttcRoutes]);

  useEffect(() => {
    const token = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN;
    const element = container.current;
    if (
      !element ||
      !token ||
      token === "test-token" ||
      token === "your_public_mapbox_token"
    ) {
      setFailed(true);
      return;
    }
    let disposed = false;
    let map: StreetMap | undefined;
    let theme: MutationObserver | undefined;
    let resize: ResizeObserver | undefined;
    let styleReady = false;
    let started = false;
    let timeout: number;
    function unavailable() {
      if (disposed) return;
      setSurface(null);
      setFailed(true);
    }
    async function start() {
      const { default: gl } = await import("mapbox-gl");
      if (disposed) return;
      const root = document.documentElement;
      let dark = isDark();
      const camera = savedCamera();
      const instance = new gl.Map({
        container: element!,
        accessToken: token,
        style: baseStyle(dark),
        center: camera?.center ?? [-79.58, 43.62],
        zoom: camera?.zoom ?? 8.5,
        minZoom: 5,
        maxZoom: 18,
        attributionControl: false,
        dragRotate: false,
        touchPitch: false,
      });
      map = instance;
      instance.addControl(
        new gl.AttributionControl({ compact: true }),
        "bottom-right",
      );
      instance.addControl(
        new gl.NavigationControl({ showCompass: false }),
        "top-right",
      );
      instance.touchZoomRotate.disableRotation();
      instance.on("error", (e) => {
        if (
          !styleReady ||
          (e.error &&
            "status" in e.error &&
            [401, 403].includes(Number(e.error.status)))
        )
          unavailable();
      });
      instance.on("style.load", () => {
        if (disposed) return;
        styleReady = true;
        started = true;
        tintWater(instance, dark);
        installLayers(instance, dark);
        window.clearTimeout(timeout);
        setFailed(false);
        setSurface({
          map: instance,
          Marker: gl.Marker,
          Popup: gl.Popup,
          kept: camera !== null,
        });
      });
      instance.on("webglcontextlost", unavailable);
      theme = new MutationObserver(() => {
        const next = isDark();
        if (next === dark) return;
        dark = next;
        styleReady = false;
        setSurface(null);
        window.clearTimeout(timeout);
        timeout = window.setTimeout(unavailable, 15000);
        instance.setStyle(baseStyle(dark), {
          diff: false,
          localFontFamily: undefined,
          localIdeographFontFamily: undefined,
        });
      });
      theme.observe(root, { attributes: true, attributeFilter: ["class"] });
      // Hiding the side panel changes the map's width.
      resize = new ResizeObserver(() => instance.resize());
      resize.observe(instance.getContainer());
    }
    timeout = window.setTimeout(unavailable, 15000);
    start().catch(unavailable);
    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      theme?.disconnect();
      resize?.disconnect();
      if (map && started) saveCamera(map);
      map?.remove();
    };
  }, [attempt]);

  return (
    <MapContext.Provider value={surface}>
      <div
        className="network"
        aria-label="Greater Toronto and Hamilton transit map"
        role="region"
      >
        <div className="street-map" ref={container} />
        <PanelToggle />
        {surface && network === "go" && !day && missing && (
          <p className="map-note" role="status">
            GO timetable unavailable. Your own lines still work.
          </p>
        )}
        {!surface && (
          <div className="map-status" role="status">
            {failed ? (
              <>
                <strong>Street map unavailable</strong>
                <span>
                  You can still choose stops and run service from the panel.
                </span>
                <button
                  className="plain"
                  onClick={() => {
                    setFailed(false);
                    retry((n) => n + 1);
                  }}
                >
                  Retry map
                </button>
              </>
            ) : (
              "Loading street map…"
            )}
          </div>
        )}
      </div>
      <Timetable.Provider value={timetable}>{children}</Timetable.Provider>
    </MapContext.Provider>
  );
}
