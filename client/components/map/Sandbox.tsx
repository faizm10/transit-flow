"use client";

import { useState, useEffect, useCallback, useMemo, useRef, type RefObject } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import mapboxgl from "mapbox-gl";
import { Loader2, MapPinOff } from "lucide-react";
import { toast } from "sonner";
import { v4 as uuidv4 } from "uuid";
import { MapHandle } from "@/components/Map";
import BrowsePanel from "@/components/panels/BrowsePanel";
import DesignPanel, { type DesignTab } from "@/components/panels/DesignPanel";
import ScheduleModal from "@/components/panels/ScheduleModal";
import TestRouteModal from "@/components/panels/TestRouteModal";
import TestPanel from "@/components/panels/TestPanel";
import MapCameraControls from "@/components/map/MapCameraControls";
import PanelToggle from "@/components/map/PanelToggle";
import { useShell, useUnsaved } from "@/components/map/shellContext";
import NetworkImpactModal from "@/components/panels/NetworkImpactModal";
import JourneyTestMapBar from "@/components/overlays/JourneyTestMapBar";
import { journeyOverlay } from "@/lib/journey/mapOverlay";
import type { Journey } from "@/lib/journey/types";
import PlaybackPanels from "@/components/panels/PlaybackPanels";
import RouteTooltip from "@/components/overlays/RouteTooltip";
import RouteInfoCard from "@/components/overlays/RouteInfoCard";

import DrawGuide from "@/components/overlays/DrawGuide";
import ServiceStatusPill from "@/components/overlays/ServiceStatusPill";
import OpenRailwayMapOverlayControls from "@/components/overlays/OpenRailwayMapOverlayControls";
import { OPENRAILWAYMAP_OVERLAY_ENABLED, GAP_FINDER_BETA_ENABLED } from "@/lib/features";
import { useStations } from "@/hooks/useStations";
import { useSimulation } from "@/hooks/useSimulation";
import { useCityFeeds } from "@/hooks/useCityFeeds";
import { useServiceAlerts } from "@/hooks/useServiceAlerts";
import { isRailCode } from "@/lib/mapServiceAlerts";
import GapFinderBeta from "@/components/overlays/GapFinderBeta";
import { gapPath, type NetworkGap } from "@/lib/networkGaps";
import AddCityFeedModal from "@/components/panels/AddCityFeedModal";
import type { CityFeedMeta } from "@/lib/cityGtfs";
import { networkRouteFilters } from "@/lib/mapEntry";
import { type CustomRoute, type CustomSchedule, type CustomStop, type EnrichedRoute, type RouteFilters, type StopSearchResult } from "@/lib/gtfs";
import { customRouteSelectionId } from "@/lib/simulation";
import { fetchTrafficAwareRoad } from "@/lib/mapboxDirections";
import { CUSTOM_ROUTE_COLORS } from "@/lib/routeColors";

// Dynamically import Map to avoid SSR issues with mapbox-gl
const Map = dynamic(() => import("@/components/Map"), { ssr: false });

type Mode = "browse" | "build" | "test" | "schedule" | "simulate" | null;

interface ClickedRoute {
  shortName: string;
  variantId: string;
  variantLabel?: string;
  fromStop?: string;
  toStop?: string;
  tripCount?: number;
  color?: string;
  routeType?: "bus" | "train";
  isCustom?: boolean;
}

const VALID_MODES: Mode[] = ["browse", "build", "test", "schedule", "simulate"];

function designParamToTab(d: string | null): DesignTab | null {
  if (d === "new") return "new";
  if (d === "extend") return "existing";
  if (d === "stations") return "stations";
  return null;
}

function designTabToUrl(tab: DesignTab): "new" | "extend" | "stations" {
  if (tab === "existing") return "extend";
  if (tab === "new") return "new";
  return "stations";
}

function customRouteMapGeometry(route: CustomRoute): [number, number][] | null {
  if (route.geometry && route.geometry.length >= 2) return route.geometry;
  const stopGeometry = route.stops.map((stop) => [stop.lon, stop.lat] as [number, number]);
  return stopGeometry.length >= 2 ? stopGeometry : null;
}

// Lookup enriched route data from the already-fetched routes cache
let routesCache: Record<string, { fromStop: string; toStop: string; totalTrips: number; variants: { variant_id: string; label: string }[] }> | null = null;

async function getRoutesCache() {
  if (routesCache) return routesCache;
  try {
    const res = await fetch("/api/routes");
    const data = await res.json();
    routesCache = {};
    for (const r of data.routes ?? []) {
      routesCache[r.short_name] = {
        fromStop: r.from_stop,
        toStop: r.to_stop,
        totalTrips: r.total_trips,
        variants: r.variants,
      };
    }
  } catch {
    routesCache = {};
  }
  return routesCache!;
}

interface SandboxProps {
  /** The page's query string. It picks the panel. */
  query: string;
  routes: CustomRoute[];
  saveRoute: (route: CustomRoute) => void;
  deleteRoute: (id: string) => void;
  onShare: (route: CustomRoute) => void;
  /** True after the player closes the panel, so bare /map must not reopen Explore. */
  panelClosed: RefObject<boolean>;
}

/** Explore, Design and Test: the free side of the map page. */
export default function Sandbox({
  query,
  routes: customRoutes,
  saveRoute,
  deleteRoute,
  onShare,
  panelClosed,
}: SandboxProps) {
  const router = useRouter();
  const searchParams = useMemo(() => new URLSearchParams(query), [query]);
  const { allowLeave, collapsed, setCollapsed } = useShell();

  const mapRef = useRef<MapHandle | null>(null);
  /** The docked side panel. Simulation and Gap Finder render into it. */
  const [dock, setDock] = useState<HTMLElement | null>(null);
  const [gapOpen, setGapOpen] = useState(false);
  const [mode, setMode] = useState<Mode>(null);
  const [selectedStation, setSelectedStation] = useState<StopSearchResult | null>(null);
  const [timetableRoute, setTimetableRoute] = useState<EnrichedRoute | null>(null);
  const [cameraMap, setCameraMap] = useState<mapboxgl.Map | null>(null);
  const mapLoaded = cameraMap !== null;
  const [hoveredRoute, setHoveredRoute] = useState<{ shortName: string; variantId: string } | null>(null);
  const [clickedRoute, setClickedRoute] = useState<ClickedRoute | null>(null);
  const [mapError, setMapError] = useState<"webgl" | "token" | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [drawnGeometry, setDrawnGeometry] = useState<[number, number][] | null>(null);
  const [editingRoute, setEditingRoute] = useState<CustomRoute | undefined>();
  const [touchedLine, setTouchedLine] = useState(false);
  useUnsaved(
    "line",
    isDrawing || touchedLine || (drawnGeometry !== null && drawnGeometry !== editingRoute?.geometry),
  );
  /** Stops handed to the builder from Gap Finder. */
  const [gapSeed, setGapSeed] = useState<
    { stops: CustomStop[]; key: string; mode: "bus" | "train"; geometry?: [number, number][] } | null
  >(null);
  const [designTab, setDesignTab] = useState<DesignTab>(() => {
    if (typeof window === "undefined") return "new";
    const sp = new URLSearchParams(window.location.search);
    return (
      designParamToTab(sp.get("design"))
      ?? (sp.get("goRoute")?.trim() ? ("existing" as DesignTab) : null)
      ?? "new"
    );
  });
  const [extendSeedRoute, setExtendSeedRoute] = useState<EnrichedRoute | undefined>();
  /** Resolves GO line for Extend deep link (goRoute=) */
  const [extendSeedStatus, setExtendSeedStatus] = useState<"idle" | "loading" | "done" | "notfound">("idle");
  // true when one of the wizards signals a train route is being designed
  const [isTrainDesignMode, setIsTrainDesignMode] = useState(false);
  const [selectedVehicleTripId, setSelectedVehicleTripId] = useState<string | null>(null);
  const [routeFilters, setRouteFilters] = useState<RouteFilters>(networkRouteFilters());

  // ── Live GO service alerts ───────────────────────────────────────────────
  const { data: serviceAlerts, loaded: serviceAlertsLoaded } = useServiceAlerts();
  const [showAlertsOnMap, setShowAlertsOnMap] = useState(false);
  const railAlerts = (serviceAlerts?.alerts ?? []).filter((a) =>
    a.routes.some(isRailCode)
  );

  const { stations: customStations, saveStation, deleteStation } = useStations();
  // ── "Test this route" journey comparison ─────────────────────────────────
  // The modal stays mounted (keeping its results) while the user looks at the
  // map: "picking" waits for one map click, "map" shows the drawn journeys.
  const [testRouteId, setTestRouteId] = useState<string | null>(null);
  const [testView, setTestView] = useState<"modal" | "picking" | "map">("modal");
  const testRoute = testRouteId ? customRoutes.find((r) => r.id === testRouteId) ?? null : null;

  const [impactRouteId, setImpactRouteId] = useState<string | null>(null);
  const impactRoute = impactRouteId ? customRoutes.find((r) => r.id === impactRouteId) ?? null : null;

  const openRouteTest = useCallback((routeId: string) => {
    mapRef.current?.setJourneyOverlay(null);
    setTestRouteId(routeId);
    setTestView("modal");
  }, []);

  const closeRouteTest = useCallback(() => {
    mapRef.current?.stopPinMode();
    mapRef.current?.setJourneyOverlay(null);
    setTestRouteId(null);
    setTestView("modal");
  }, []);

  const pickTestPlaceOnMap = useCallback((onPick: (lat: number, lon: number) => void) => {
    setTestView("picking");
    mapRef.current?.startPinMode((lat, lon) => {
      mapRef.current?.stopPinMode();
      onPick(lat, lon);
      setTestView("modal");
    });
  }, []);

  const showTestJourneysOnMap = useCallback((base: Journey | null, withRoute: Journey | null) => {
    mapRef.current?.setJourneyOverlay(
      journeyOverlay([
        { scenario: "base", journey: base },
        { scenario: "with", journey: withRoute },
      ]),
    );
    setTestView("map");
  }, []);

  // ── Uploaded city-GTFS overlays ──────────────────────────────────────────
  const {
    feeds: cityFeeds,
    visibleIds: visibleCityFeedIds,
    loadingIds: loadingCityFeedIds,
    parseProgress: cityFeedParseProgress,
    overlay: cityFeedsOverlay,
    isAuthenticated: cityFeedsAuthed,
    parseZip: parseCityFeedZip,
    cancelParse: cancelCityFeedParse,
    saveFeed: saveCityFeed,
    addLocalFeed: addLocalCityFeed,
    deleteFeed: deleteCityFeed,
    toggleFeed: toggleCityFeed,
  } = useCityFeeds();
  const [cityFeedModalOpen, setCityFeedModalOpen] = useState(false);

  const handleZoomCityFeed = useCallback((feed: CityFeedMeta) => {
    const [w, s, e, n] = feed.stats.bbox;
    if (![w, s, e, n].every(Number.isFinite)) return;
    mapRef.current?.getMap()?.fitBounds([[w, s], [e, n]], { padding: 80, maxZoom: 12 });
  }, []);

  const handleToggleCityFeed = useCallback(
    (id: string, visible: boolean) => {
      toggleCityFeed(id, visible).catch((err: unknown) => {
        toast.error(err instanceof Error ? err.message : "Could not load feed");
      });
    },
    [toggleCityFeed]
  );

  const requestDeleteCityFeed = useCallback(
    (id: string, name: string) => {
      toast.warning(`Delete "${name}"?`, {
        description: "This removes the saved city feed from your account.",
        action: {
          label: "Delete",
          onClick: () => {
            deleteCityFeed(id)
              .then(() => toast.success("City feed deleted"))
              .catch((err: unknown) =>
                toast.error(err instanceof Error ? err.message : "Could not delete feed")
              );
          },
        },
        cancel: { label: "Cancel", onClick: () => undefined },
      });
    },
    [deleteCityFeed]
  );

  // Patch just the schedule field of a custom route
  const handleSaveSchedule = useCallback((routeId: string, schedule: CustomSchedule) => {
    const route = customRoutes.find((r) => r.id === routeId);
    if (!route) return;
    saveRoute({ ...route, schedule });
    toast.success("Schedule saved");
  }, [customRoutes, saveRoute]);
  const sim = useSimulation(customRoutes, mode === "simulate" ? cameraMap : null);

  useEffect(() => {
    if (mode !== "simulate") {
      setSelectedVehicleTripId(null);
      if (sim.playing) sim.togglePlay();
    }
  }, [mode]);

  useEffect(() => {
    if (!selectedVehicleTripId) return;
    if (!sim.trips.some((t) => t.trip_id === selectedVehicleTripId)) {
      setSelectedVehicleTripId(null);
    }
  }, [sim.trips, selectedVehicleTripId]);

  const patchSearch = useCallback(
    (updates: Record<string, string | null | undefined>) => {
      const p = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(updates)) {
        if (v === null || v === undefined || v === "") p.delete(k);
        else p.set(k, String(v));
      }
      const qs = p.toString();
      const href = qs ? `/map?${qs}` : "/map";
      const from = searchParams.get("mode");
      if (updates.mode) setCollapsed(false);
      // Moving between panels is a step Back can undo. Other changes are not.
      if (updates.mode && from && updates.mode !== from) router.push(href, { scroll: false });
      else router.replace(href, { scroll: false });
    },
    [router, searchParams, setCollapsed]
  );


  // Import a shared community route when ?community_route=<id> is present
  useEffect(() => {
    const communityRouteId = searchParams.get("community_route");
    if (!communityRouteId) return;

    fetch(`/api/community/posts/${communityRouteId}`)
      .then((r) => r.json())
      .then((data: { post?: { routeData?: CustomRoute; title?: string } }) => {
        const routeData = data.post?.routeData;
        if (!routeData) return;
        const importedRoute: CustomRoute = {
          ...routeData,
          id: uuidv4(),
          createdAt: new Date().toISOString(),
        };
        saveRoute(importedRoute);
        toast.success(`"${data.post?.title ?? importedRoute.name}" loaded into your routes`);
        patchSearch({ community_route: null });
      })
      .catch(() => {
        toast.error("Could not load the shared route");
        patchSearch({ community_route: null });
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // First visit to bare /map: open Explore + network entry. After user dismisses a mode, do not snap back.
  useEffect(() => {
    const entry = searchParams.get("entry");
    const modeParam = searchParams.get("mode");
    if (modeParam) return;
    if (searchParams.toString() === "" && panelClosed.current) {
      return;
    }
    if (!entry || entry === "network") {
      patchSearch({ entry: "network", mode: "browse" });
    }
  }, [searchParams, patchSearch]);

  const fetchExtendSeedIfNeeded = useCallback(
    async (goShort: string | null | undefined, tabIsExtend: boolean) => {
      const trimmed = goShort?.trim();
      if (!tabIsExtend || !trimmed) {
        setExtendSeedRoute(undefined);
        setExtendSeedStatus("idle");
        return;
      }
      const keyUpper = trimmed.toUpperCase();
      setExtendSeedStatus("loading");
      try {
        const res = await fetch("/api/routes");
        const data = await res.json();
        const routes: EnrichedRoute[] = data.routes ?? [];
        const match = routes.find((r) => r.short_name.toUpperCase() === keyUpper);
        if (match) {
          setExtendSeedRoute(match);
          setExtendSeedStatus("done");
        } else {
          setExtendSeedRoute(undefined);
          setExtendSeedStatus("notfound");
          toast.error(`GO route "${trimmed}" was not found`);
        }
      } catch {
        setExtendSeedRoute(undefined);
        setExtendSeedStatus("notfound");
        toast.error("Could not load GO routes");
      }
    },
    []
  );

  // ── Mode mirrors URL ───────────────────────────────────────────────────
  useEffect(() => {
    const m = searchParams.get("mode") as Mode | null;
    if (!m || !VALID_MODES.includes(m)) {
      setMode(null);
      return;
    }
    setMode(m);
  }, [searchParams]);

  // The tabs and Back both change mode through the URL, so tidy up here.
  useEffect(() => {
    setTimetableRoute(null);
    setSelectedStation(null);
    if (mode !== "browse") {
      setClickedRoute(null);
      mapRef.current?.setRouteHighlight(null);
    }
    if (mode !== "build") return;
    return () => {
      cleanupDesignTools();
      setEditingRoute(undefined);
      setDrawnGeometry(null);
      setTouchedLine(false);
    };
  }, [mode]);

  // ── Design tab + Extend seed when build is committed in URL ───────────────
  useEffect(() => {
    if (searchParams.get("mode") !== "build") {
      setExtendSeedRoute(undefined);
      setExtendSeedStatus("idle");
      return;
    }
    const parsedDesign =
      searchParams.get("design") ? designParamToTab(searchParams.get("design")) : null;
    const resolvedTab =
      parsedDesign
        ?? (searchParams.get("goRoute")?.trim() ? ("existing" as DesignTab) : null);

    if (!resolvedTab) {
      setExtendSeedRoute(undefined);
      setExtendSeedStatus("idle");
      patchSearch({
        mode: "build",
        entry: "fresh",
        design: "new",
        goRoute: null,
      });
      return;
    }

    setDesignTab(resolvedTab);
    const go = searchParams.get("goRoute");
    void fetchExtendSeedIfNeeded(go, resolvedTab === "existing");
  }, [searchParams, fetchExtendSeedIfNeeded, patchSearch]);

  // ── Sync custom routes to map ───────────────────────────────────────────
  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map || !mapLoaded) return;
    const source = map.getSource("custom-routes") as mapboxgl.GeoJSONSource | undefined;
    if (!source) return;
    source.setData({
      type: "FeatureCollection",
      features: customRoutes
        .map((r) => {
          const geometry = customRouteMapGeometry(r);
          if (!geometry) return null;
          return {
            type: "Feature" as const,
            geometry: { type: "LineString" as const, coordinates: geometry },
            properties: {
              color: r.color,
              name: r.name || "Custom route",
              id: r.id,
              type: r.type,
              fromStop: r.stops[0]?.name ?? "",
              toStop: r.stops[r.stops.length - 1]?.name ?? "",
            },
          };
        })
        .filter((feature): feature is NonNullable<typeof feature> => feature !== null),
    });
  }, [customRoutes, mapLoaded]);

  // ── Sync custom stations to map ────────────────────────────────────────
  useEffect(() => {
    if (!mapLoaded) return;
    mapRef.current?.updateStations(customStations);
  }, [customStations, mapLoaded]);

  // ── Sync uploaded city-GTFS overlays to map ─────────────────────────────
  useEffect(() => {
    if (!mapLoaded) return;
    mapRef.current?.setCityFeedData(cityFeedsOverlay.lines, cityFeedsOverlay.stops);
  }, [cityFeedsOverlay, mapLoaded]);

  // ── Sync live service alerts to the map overlay ────────────────────────
  useEffect(() => {
    if (!mapLoaded) return;
    mapRef.current?.setServiceAlerts(showAlertsOnMap ? railAlerts : null);
    // railAlerts is a fresh array each render; key the effect on its contents
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapLoaded, showAlertsOnMap, JSON.stringify(railAlerts.map((a) => a.id))]);

  // Turn the overlay off if the alerts clear out from under it.
  useEffect(() => {
    if (showAlertsOnMap && railAlerts.length === 0 && serviceAlertsLoaded) {
      setShowAlertsOnMap(false);
    }
  }, [showAlertsOnMap, railAlerts.length, serviceAlertsLoaded]);

  // Drop the Gap Finder seed once we've actually left the builder (not before
  // build mode has had a chance to activate).
  const gapSeedConsumedRef = useRef(false);
  useEffect(() => {
    if (mode === "build" && gapSeed) gapSeedConsumedRef.current = true;
    else if (mode !== "build" && gapSeedConsumedRef.current) {
      gapSeedConsumedRef.current = false;
      setGapSeed(null);
    }
  }, [mode, gapSeed]);

  // ── Sync route visibility filters to map layers ─────────────────────────
  useEffect(() => {
    if (!mapLoaded) return;
    mapRef.current?.setVisibleRouteFilter(routeFilters.goRouteShortNames, routeFilters.customRouteIds);
  }, [mapLoaded, routeFilters]);

  // ── Map event handlers ──────────────────────────────────────────────────
  const handleMapLoad = useCallback((map: mapboxgl.Map) => {
    setCameraMap(map);
  }, []);

  const handleMapDestroy = useCallback(() => {
    setCameraMap(null);
  }, []);

  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map || !mapLoaded || mode !== "browse" || !selectedStation) return;

    const { lon, lat, stop_name: name } = selectedStation;
    const point: [number, number] = [lon, lat];
    const pin = new mapboxgl.Marker({ color: "#007A33" }).setLngLat(point).addTo(map);
    pin.getElement().setAttribute("aria-label", name);
    pin.getElement().title = name;
    map.easeTo({
      center: point,
      zoom: Math.max(map.getZoom(), 13),
      duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 650,
    });
    return () => { pin.remove(); };
  }, [mapLoaded, mode, selectedStation]);

  // Click works in ALL modes — always highlights + shows info card
  const handleRouteClick = useCallback(async (variantId: string, shortName: string) => {
    setSelectedVehicleTripId(null);
    mapRef.current?.setRouteHighlight([variantId]);
    setSelectedStation(null);
    const selection = { shortName, variantId };
    setClickedRoute(selection);

    const cache = await getRoutesCache();
    const routeData = cache[shortName];
    const variant = routeData?.variants.find((v) => v.variant_id === variantId);

    setClickedRoute((current) => current === selection ? {
      ...selection,
      variantLabel: variant?.label,
      fromStop: routeData?.fromStop,
      toStop: routeData?.toStop,
      tripCount: routeData?.totalTrips,
    } : current);
  }, []);

  const handleCustomRouteClick = useCallback((route: {
    id: string;
    name: string;
    color: string;
    type: "bus" | "train";
    fromStop?: string;
    toStop?: string;
  }) => {
    setSelectedVehicleTripId(null);
    mapRef.current?.setRouteHighlight(null);
    setClickedRoute({
      shortName: route.name,
      variantId: route.id,
      variantLabel: route.type === "train" ? "Custom train route" : "Custom bus route",
      fromStop: route.fromStop,
      toStop: route.toStop,
      color: route.color,
      routeType: route.type,
      isCustom: true,
    });
  }, []);

  const handleRouteHover = useCallback((variantId: string | null, shortName: string | null) => {
    if (!variantId || !shortName) {
      setHoveredRoute(null);
    } else {
      setHoveredRoute({ shortName, variantId });
    }
  }, []);

  // ── Vehicle handlers ────────────────────────────────────────────────────
  const handleVehicleClick = useCallback((tripId: string) => {
    setClickedRoute(null);
    mapRef.current?.setRouteHighlight(null);
    setSelectedVehicleTripId((prev) => (prev === tripId ? null : tripId));
  }, []);

  const handleVehicleHover = useCallback((_tripId: string | null) => {
    // hover state is handled via Mapbox feature-state in Map.tsx
  }, []);

  // ── Browse panel handlers ───────────────────────────────────────────────
  const handleRouteSelect = useCallback((_shortName: string, variantIds: string[]) => {
    setSelectedStation(null);
    mapRef.current?.setRouteHighlight(variantIds);
    setClickedRoute(null);
  }, []);

  const handleRouteClear = useCallback(() => {
    mapRef.current?.setRouteHighlight(null);
    setClickedRoute(null);
  }, []);

  const handleRouteFilterChange = useCallback((filters: RouteFilters) => {
    setRouteFilters(filters);
    mapRef.current?.setVisibleRouteFilter(filters.goRouteShortNames, filters.customRouteIds);
    mapRef.current?.setRouteHighlight(null);
    setHoveredRoute(null);
    setClickedRoute(null);
  }, []);

  // ── Draw mode handlers ──────────────────────────────────────────────────
  function startDrawing() {
    mapRef.current?.startDraw((coords) => {
      setDrawnGeometry(coords);
      setIsDrawing(false);
    });
    setIsDrawing(true);
  }

  function cancelDrawing() {
    mapRef.current?.stopDraw();
    setIsDrawing(false);
  }

  function finishDrawing() {
    mapRef.current?.finishDraw();
    setIsDrawing(false);
  }

  // ── Route edit / preview handlers (fed into BuilderWizard) ────────────────
  const handleEditRequest = useCallback(
    (coords: [number, number][], onChange: (coords: [number, number][]) => void) => {
      setTouchedLine(true);
      mapRef.current?.startEdit(coords, onChange);
    },
    []
  );

  const handleEditDone = useCallback(() => {
    mapRef.current?.stopEdit();
  }, []);

  const handlePreviewRoute = useCallback((coords: [number, number][], color: string, frameStops?: CustomStop[]) => {
    const map = mapRef.current?.getMap();
    if (!map || !mapLoaded) return false;

    mapRef.current?.showPreviewRoute(coords, color);
    if (!frameStops?.length) return true;

    const bounds = new mapboxgl.LngLatBounds();
    for (const stop of frameStops) bounds.extend([stop.lon, stop.lat]);
    const viewport = map.getContainer().getBoundingClientRect();
    const padding = { top: 56, bottom: 32, left: 40, right: 48 };
    if (viewport.width - padding.left - padding.right >= 32 && viewport.height - padding.top - padding.bottom >= 32) {
      map.fitBounds(bounds, {
        padding,
        retainPadding: false,
        maxZoom: 13,
        duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 600,
      });
    }
    return true;
  }, [mapLoaded]);

  const handleClearPreview = useCallback(() => {
    mapRef.current?.clearPreviewRoute();
  }, []);

  // ── Builder handlers ────────────────────────────────────────────────────
  function handleSaveRoute(route: CustomRoute) {
    saveRoute(route);

    // ── Imperative map update ──────────────────────────────────────────────
    // React's useEffect fires asynchronously after commit, which creates a
    // visual gap: clearPreviewRoute() runs immediately (preview disappears)
    // but the custom-routes GeoJSON source isn't updated until the effect fires.
    // Fix: update both the GeoJSON source and the visibility filter right now,
    // before clearing the preview, so the route is always visible.
    const map = mapRef.current?.getMap();
    if (map && mapLoaded) {
      const existingIdx = customRoutes.findIndex((r) => r.id === route.id);
      const updatedRoutes =
        existingIdx >= 0
          ? customRoutes.map((r, i) => (i === existingIdx ? route : r))
          : [...customRoutes, route];

      const source = map.getSource("custom-routes") as mapboxgl.GeoJSONSource | undefined;
      if (source) {
        source.setData({
          type: "FeatureCollection",
          features: updatedRoutes
            .map((r) => {
              const geometry = customRouteMapGeometry(r);
              if (!geometry) return null;
              return {
                type: "Feature" as const,
                geometry: { type: "LineString" as const, coordinates: geometry },
                properties: {
                  color: r.color,
                  name: r.name || "Custom route",
                  id: r.id,
                  type: r.type,
                  fromStop: r.stops[0]?.name ?? "",
                  toStop: r.stops[r.stops.length - 1]?.name ?? "",
                },
              };
            })
            .filter((f): f is NonNullable<typeof f> => f !== null),
        });
      }

      // If the filter is an explicit allow-list, add the new route id now
      // (the React setRouteFilters + effect path also does this, but async)
      if (routeFilters.customRouteIds !== null) {
        const updatedIds = Array.from(
          new Set([...routeFilters.customRouteIds, route.id])
        );
        mapRef.current?.setVisibleRouteFilter(
          routeFilters.goRouteShortNames,
          updatedIds
        );
      }
    }

    setRouteFilters((current) => {
      if (current.customRouteIds === null) return current;
      return {
        ...current,
        customRouteIds: Array.from(new Set([...current.customRouteIds, route.id])),
      };
    });
    mapRef.current?.stopEdit();     // clean up if edit was active
    mapRef.current?.clearPreviewRoute();
    panelClosed.current = true;
    allowLeave();
    patchSearch({ mode: null, design: null, goRoute: null, entry: null });
    toast.success(`"${route.name || "Custom route"}" saved`, {
      action: { label: "Test this route", onClick: () => openRouteTest(route.id) },
    });
  }

  function cleanupDesignTools() {
    mapRef.current?.stopDraw();
    mapRef.current?.stopEdit();
    mapRef.current?.stopPinMode();
    mapRef.current?.clearPreviewRoute();
    setIsDrawing(false);
  }

  function handleDesignTabChange(tab: DesignTab) {
    cleanupDesignTools();
    setDesignTab(tab);
    const goPreserve =
      tab === "existing" ? searchParams.get("goRoute")?.trim() ?? null : null;
    if (tab === "existing") {
      setEditingRoute(undefined);
      setDrawnGeometry(null);
    }
    patchSearch({
      mode: "build",
      entry: tab === "existing" ? "network" : "fresh",
      design: designTabToUrl(tab),
      goRoute:
        tab === "existing" && goPreserve
          ? goPreserve
          : null,
    });
  }

  function closeDesignPanel() {
    panelClosed.current = true;
    patchSearch({ mode: null, design: null, goRoute: null, entry: null });
  }

  // ── Mode switcher (URL drives mode via patchSearch → useEffect) ─────────────
  function handleModeToggle(m: Mode) {
    if (mode === m) {
      panelClosed.current = true;
      patchSearch({ mode: null, design: null, goRoute: null, entry: null });
      return;
    }

    if (m === "browse") {
      patchSearch({
        mode: "browse",
        entry: "network",
        design: null,
        goRoute: null,
      });
    } else if (m === "test") {
      patchSearch({
        mode: "test",
        entry: "network",
        design: null,
        goRoute: null,
      });
    } else if (m === "schedule") {
      patchSearch({
        mode: "schedule",
        entry: "network",
        design: null,
        goRoute: null,
      });
    } else if (m === "simulate") {
      patchSearch({
        mode: "simulate",
        entry: "network",
        design: null,
        goRoute: null,
      });
    } else if (m === "build") {
      const raw = searchParams.get("design");
      const parsed = raw ? designParamToTab(raw) : null;
      const go = searchParams.get("goRoute");

      if (parsed) {
        patchSearch({
          mode: "build",
          entry: parsed === "existing" ? "network" : "fresh",
          design: designTabToUrl(parsed),
          goRoute:
            parsed === "existing" && go?.trim()
              ? go.trim()
              : null,
        });
      } else if (go?.trim()) {
        patchSearch({
          mode: "build",
          entry: "network",
          design: "extend",
          goRoute: go.trim(),
        });
      } else {
        patchSearch({
          mode: "build",
          entry: "fresh",
          design: "new",
          goRoute: null,
        });
      }
    }
  }

  // Clicking "Explore this route" on info card opens browse panel
  function handleExploreFromCard() {
    if (!clickedRoute) return;
    if (clickedRoute.isCustom) {
      const route = customRoutes.find((r) => r.id === clickedRoute.variantId);
      if (route) {
        setEditingRoute(route);
        setDrawnGeometry(route.geometry ?? null);
        patchSearch({
          mode: "build",
          entry: "fresh",
          design: designTabToUrl("new"),
          goRoute: null,
        });
      }
      return;
    }
    patchSearch({
      mode: "browse",
      entry: "network",
      design: null,
      goRoute: null,
    });
    // Highlight stays applied on map
  }

  function deleteCustomRoute(routeId: string) {
    deleteRoute(routeId);
    setRouteFilters((current) => current.customRouteIds === null
      ? current
      : { ...current, customRouteIds: current.customRouteIds.filter((id) => id !== routeId) });
    if (editingRoute?.id === routeId) {
      panelClosed.current = true;
      allowLeave();
      patchSearch({ mode: null, design: null, goRoute: null, entry: null });
    }
    mapRef.current?.stopEdit();
    mapRef.current?.clearPreviewRoute();
    mapRef.current?.setRouteHighlight(null);
    setClickedRoute(null);
    toast.success("Route deleted");
  }

  function requestDeleteCustomRoute(routeId: string, routeName: string) {
    toast.warning(`Delete "${routeName}"?`, {
      description: "This removes the saved custom route from this browser.",
      action: {
        label: "Delete",
        onClick: () => deleteCustomRoute(routeId),
      },
      cancel: {
        label: "Cancel",
        onClick: () => undefined,
      },
    });
  }

  function handleDeleteFromCard() {
    if (!clickedRoute?.isCustom) return;
    requestDeleteCustomRoute(clickedRoute.variantId, clickedRoute.shortName);
  }

  const handleDesignFromGap = useCallback(
    (gap: NetworkGap) => {
      const toStop = (e: NetworkGap["stops"][number], seq: number): CustomStop => ({
        id: uuidv4(),
        name: e.name.replace(/\s+Bus$/, ""),
        lat: e.lat,
        lon: e.lon,
        sequence: seq,
      });
      const stops = gap.stops.map((stop, i) => toStop(stop, i + 1));
      const openDesigner = (geometry?: [number, number][]) => {
        setGapSeed({
          stops,
          key: `gap-${gap.id}-${Date.now()}`,
          mode: gap.mode,
          geometry,
        });
        setDesignTab("new");
        patchSearch({ mode: "build", design: "new", entry: "fresh", goRoute: null });
      };

      void (async () => {
        const pending = toast.loading("Routing along current traffic…");
        try {
          const route = await fetchTrafficAwareRoad(gapPath(gap));
          mapRef.current?.showPreviewRoute(route.geometry, CUSTOM_ROUTE_COLORS[0]);
          openDesigner(route.geometry);
          toast.success(`${gap.headline}: routed on the road network.`, { id: pending });
        } catch (err) {
          mapRef.current?.clearPreviewRoute();
          openDesigner();
          toast.error(err instanceof Error ? err.message : "Couldn't route this corridor on roads.", { id: pending });
        }
      })();
    },
    [patchSearch]
  );

  const panelOpen = mode === "browse" || mode === "build" || mode === "test";
  const docked = panelOpen || mode === "simulate" || gapOpen;
  const simulateRoute = (routeId: string | null) => {
    if (routeId) {
      sim.clearSimulation();
      const code = customRouteSelectionId(routeId);
      if (!sim.selectedRoutes.includes(code)) sim.setSelectedRoutes([...sim.selectedRoutes, code]);
    } else {
      sim.selectGoRoutes();
    }
    handleModeToggle("simulate");
  };
  // Hide info card when browse panel is open (panel shows richer info)
  const showInfoCard = clickedRoute && !isDrawing && mode !== "browse";

  return (
    <div className={docked ? "sandbox" : "sandbox closed"}>
      <aside ref={setDock} className="dock" aria-label="Map tools">
            {mode === "browse" && (
              <BrowsePanel
                onRouteSelect={handleRouteSelect}
                onRouteClear={handleRouteClear}
                mapRoute={clickedRoute?.isCustom ? null : clickedRoute}
                selectedStationId={selectedStation?.stop_id}
                onClearStation={() => setSelectedStation(null)}
                onStationSelect={(stop) => {
                  handleRouteClear();
                  setSelectedStation({ ...stop });
                }}
                customRoutes={customRoutes}
                routeFilters={routeFilters}
                onRouteFilterChange={handleRouteFilterChange}
                onDeleteCustomRoute={requestDeleteCustomRoute}
                onShareCustomRoute={(id) => {
                  const route = customRoutes.find((r) => r.id === id);
                  if (route) onShare(route);
                }}
                onTestCustomRoute={openRouteTest}
                onCheckNetworkImpact={setImpactRouteId}
                onOpenTimetables={() => handleModeToggle("schedule")}
                onOpenSimulation={() => simulateRoute(null)}
                onOpenRouteTimetable={setTimetableRoute}
                onExtendRoute={(shortName) => {
                  setClickedRoute(null);
                  patchSearch({ mode: "build", entry: "network", design: "extend", goRoute: shortName });
                }}
                cityFeeds={cityFeeds}
                visibleCityFeedIds={visibleCityFeedIds}
                loadingCityFeedIds={loadingCityFeedIds}
                onToggleCityFeed={handleToggleCityFeed}
                onDeleteCityFeed={requestDeleteCityFeed}
                onZoomCityFeed={handleZoomCityFeed}
                onAddCityFeed={() => setCityFeedModalOpen(true)}
              />
            )}
            {mode === "test" && (
              <TestPanel
                customRoutes={customRoutes}
                onTestJourney={openRouteTest}
                onCheckImpact={setImpactRouteId}
                onSimulate={simulateRoute}
                onEditTimetable={() => handleModeToggle("schedule")}
                onDesign={() => handleModeToggle("build")}
              />
            )}
            {mode === "build" && (
                <DesignPanel
                  activeTab={designTab}
                  onActiveTabChange={handleDesignTabChange}
                  newSeedStops={gapSeed?.stops}
                  newSeedGeometry={gapSeed?.geometry}
                  newWizardKey={gapSeed?.key}
                  newLockRouteType={gapSeed?.mode}
                  extendInitialRoute={extendSeedRoute}
                  extendWizardKey={
                    extendSeedRoute?.route_id
                      ?? searchParams.get("goRoute")?.trim()
                      ?? "pick"
                  }
                  extendTabLoading={
                    designTab === "existing"
                    && Boolean(searchParams.get("goRoute")?.trim())
                    && extendSeedStatus === "loading"
                  }
                  onSaveRoute={handleSaveRoute}
                  onDrawRequest={startDrawing}
                  onCancelDraw={cancelDrawing}
                  isDrawing={isDrawing}
                  onEditRequest={handleEditRequest}
                  onEditDone={handleEditDone}
                  onPreviewRoute={handlePreviewRoute}
                  onClearPreview={handleClearPreview}
                  onStartPinMode={(cb) => mapRef.current?.startPinMode(cb)}
                  onStopPinMode={() => mapRef.current?.stopPinMode()}
                  onCancel={closeDesignPanel}
                  drawGeometry={drawnGeometry ?? undefined}
                  editingRoute={editingRoute}
                  onTrainModeChange={setIsTrainDesignMode}
                  customStations={customStations}
                  onSaveStation={saveStation}
                  onDeleteStation={deleteStation}
                />
              )}
      </aside>
      <div className="canvas">
      <Map
        ref={mapRef}
        onLoad={handleMapLoad}
        onMapDestroy={handleMapDestroy}
        onRouteClick={handleRouteClick}
        onCustomRouteClick={handleCustomRouteClick}
        onRouteHover={handleRouteHover}
        onVehicleClick={handleVehicleClick}
        onVehicleHover={handleVehicleHover}
        isTrainDesignMode={isTrainDesignMode}
        onError={setMapError}
      />
      {cameraMap && <MapCameraControls map={cameraMap} />}
      <PanelToggle onOpen={docked ? undefined : () => handleModeToggle("browse")} />

      {/* ── Map loading / failure ───────────────────────────────────────── */}
      {mapError ? (
        <div className="absolute inset-0 z-10 flex items-center justify-center p-6">
          <div role="alert" className="tf-map-panel max-w-sm space-y-2 px-5 py-4 text-center">
            <MapPinOff className="mx-auto h-6 w-6 text-[var(--landing-faint)]" aria-hidden />
            <p className="text-sm font-semibold text-[var(--landing-ink)]">The map couldn&apos;t start</p>
            <p className="text-xs leading-relaxed text-[var(--landing-muted)]">
              {mapError === "webgl"
                ? "Your browser has WebGL turned off or unavailable, which the map needs. Try another browser or enable hardware acceleration."
                : "The map service isn't configured on this deployment."}{" "}
              Your saved routes are safe, and the panels still work.
            </p>
          </div>
        </div>
      ) : !mapLoaded ? (
        <div className="pointer-events-none absolute inset-x-0 top-1/2 z-10 flex justify-center">
          <p role="status" className="tf-map-panel flex items-center gap-2 px-3 py-2 text-xs text-[var(--landing-muted)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading map…
          </p>
        </div>
      ) : null}

      {!isDrawing && (
        <ServiceStatusPill
          className={panelOpen && !collapsed ? "max-md:hidden" : undefined}
          data={serviceAlerts}
          loaded={serviceAlertsLoaded}
          canToggle={railAlerts.length > 0}
          showOnMap={showAlertsOnMap}
          onShowOnMapChange={setShowAlertsOnMap}
        />
      )}

      {OPENRAILWAYMAP_OVERLAY_ENABLED && (
        <OpenRailwayMapOverlayControls
          mapLoaded={mapLoaded}
          isTrainDesignMode={isTrainDesignMode}
          isDrawing={isDrawing}
          mapRef={mapRef}
        />
      )}

      {GAP_FINDER_BETA_ENABLED && (
        <GapFinderBeta
          mapRef={mapRef}
          mapLoaded={mapLoaded}
          hidden={isDrawing}
          onDesignRoute={handleDesignFromGap}
          dock={dock}
          onOpenChange={(open) => {
            setGapOpen(open);
            if (open) setCollapsed(false);
            if (open && panelOpen) {
              panelClosed.current = true;
              patchSearch({ mode: null, design: null, goRoute: null, entry: null });
            }
          }}
        />
      )}

      {/* ── Schedule modal ──────────────────────────────────────────────── */}
      <ScheduleModal
        key={timetableRoute ? `go-${timetableRoute.short_name}` : "all-routes"}
        open={mode === "schedule" || (mode === "browse" && timetableRoute !== null)}
        initialGoRoute={timetableRoute}
        customRoutes={customRoutes}
        onSaveSchedule={handleSaveSchedule}
        onClose={() => timetableRoute ? setTimetableRoute(null) : handleModeToggle("schedule")}
      />

      {/* ── "Test this route" journey comparison ───────────────────────── */}
      <TestRouteModal
        key={testRoute?.id ?? "none"}
        route={testRoute}
        open={testView === "modal"}
        onClose={closeRouteTest}
        onPickOnMap={pickTestPlaceOnMap}
        onShowOnMap={showTestJourneysOnMap}
        onCheckNetworkImpact={() => {
          const id = testRouteId;
          closeRouteTest();
          setImpactRouteId(id);
        }}
      />
      <NetworkImpactModal
        key={`impact-${impactRoute?.id ?? "none"}`}
        route={impactRoute}
        onClose={() => setImpactRouteId(null)}
      />
      {testRoute && testView !== "modal" && (
        <JourneyTestMapBar
          view={testView}
          routeName={testRoute.name || "Your route"}
          routeColor={testRoute.color}
          onBack={() => {
            mapRef.current?.stopPinMode();
            setTestView("modal");
          }}
          onClose={closeRouteTest}
        />
      )}

      {/* ── Route hover tooltip (top-right) ─────────────────────────────── */}
      {hoveredRoute && !isDrawing && !clickedRoute && (
        <RouteTooltip
          shortName={hoveredRoute.shortName}
          variantLabel={hoveredRoute.variantId}
        />
      )}

      {/* ── Route info card (bottom-center, on click) ────────────────────── */}
      {showInfoCard && (
        <RouteInfoCard
          shortName={clickedRoute.shortName}
          variantId={clickedRoute.variantId}
          variantLabel={clickedRoute.variantLabel}
          fromStop={clickedRoute.fromStop}
          toStop={clickedRoute.toStop}
          tripCount={clickedRoute.tripCount}
          color={clickedRoute.color}
          routeType={clickedRoute.routeType}
          title={clickedRoute.isCustom ? clickedRoute.shortName : undefined}
          actionLabel={clickedRoute.isCustom ? "Edit this route" : undefined}
          deleteLabel={clickedRoute.isCustom ? "Delete route" : undefined}
          placement={mode === "simulate" ? "top-left" : "bottom-center"}
          onDelete={clickedRoute.isCustom ? handleDeleteFromCard : undefined}
          onShare={clickedRoute.isCustom ? () => {
            const route = customRoutes.find((r) => r.id === clickedRoute.variantId);
            if (route) onShare(route);
          } : undefined}
          onClose={() => {
            setClickedRoute(null);
            mapRef.current?.setRouteHighlight(null);
          }}
          onExplore={handleExploreFromCard}
        />
      )}

      {/* ── Draw guide overlay ──────────────────────────────────────────── */}
      {isDrawing && (
        <DrawGuide onFinish={finishDrawing} onCancel={cancelDrawing} mode={isTrainDesignMode ? "rail" : "route"} />
      )}

      {mode === "simulate" && (
        <PlaybackPanels dock={dock} map={cameraMap} sim={sim} customRoutes={customRoutes} selectedVehicleTripId={selectedVehicleTripId}
          setSelectedVehicleTripId={setSelectedVehicleTripId} openRouteTest={openRouteTest} />
      )}

      {/* ── First-run hint: the flow in one line ───────────────────────── */}
      {!mode && !gapOpen && !clickedRoute && mapLoaded && (
        <div className={`pointer-events-none absolute bottom-8 left-1/2 z-20 w-max max-w-[min(420px,calc(100vw-32px))] -translate-x-1/2 text-center`}>
          <p className="tf-map-panel px-4 py-2.5 text-sm leading-snug text-[var(--landing-muted)]">
            <strong className="font-semibold text-[var(--landing-ink)]">Explore</strong> GO lines,{" "}
            <strong className="font-semibold text-[var(--landing-ink)]">design</strong> a route,{" "}
            <strong className="font-semibold text-[var(--landing-ink)]">test</strong> it on real trips, then{" "}
            <strong className="font-semibold text-[var(--landing-ink)]">share</strong> it. Tap any line for details.
          </p>
        </div>
      )}

      <AddCityFeedModal
        open={cityFeedModalOpen}
        onClose={() => setCityFeedModalOpen(false)}
        isAuthenticated={cityFeedsAuthed}
        parseProgress={cityFeedParseProgress}
        parseZip={parseCityFeedZip}
        cancelParse={cancelCityFeedParse}
        saveFeed={saveCityFeed}
        addLocalFeed={addLocalCityFeed}
        onAdded={(meta) => {
          toast.success(`${meta.name} added to the map`);
          handleZoomCityFeed(meta);
        }}
      />

      </div>
    </div>
  );
}
