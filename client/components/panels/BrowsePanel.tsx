"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Building2, Bus, CalendarClock, ChevronDown, ChevronUp, Loader2, Locate, MapPin, MoreHorizontal, Network, Pencil, Play, Plus, Route as RouteIcon, Search, Share2, Train, Trash2 } from "lucide-react";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { GO_RAIL_LINES } from "@/lib/routeColors";
import { type CustomRoute, type EnrichedRoute, type GTFSStop, type RouteFilters, type StopSearchResult } from "@/lib/gtfs";
import type { CityFeedMeta } from "@/lib/cityGtfs";
import type { CityFeedEntry } from "@/hooks/useCityFeeds";

interface BrowsePanelProps {
  onRouteSelect: (shortName: string, variantIds: string[]) => void;
  onRouteClear: () => void;
  customRoutes: CustomRoute[];
  routeFilters: RouteFilters;
  onRouteFilterChange: (filters: RouteFilters) => void;
  onDeleteCustomRoute: (routeId: string, routeName: string) => void;
  onShareCustomRoute: (routeId: string) => void;
  onTestCustomRoute: (routeId: string) => void;
  onCheckNetworkImpact: (routeId: string) => void;
  /** Open GO and custom-route timetables. */
  onOpenTimetables: () => void;
  onOpenSimulation: () => void;
  onOpenRouteTimetable: (route: EnrichedRoute) => void;
  onExtendRoute: (shortName: string) => void;
  mapRoute: { shortName: string; variantId: string } | null;
  selectedStationId?: string;
  onStationSelect: (stop: StopSearchResult) => void;
  onClearStation: () => void;
  cityFeeds: CityFeedEntry[];
  visibleCityFeedIds: Set<string>;
  loadingCityFeedIds: Set<string>;
  onToggleCityFeed: (id: string, visible: boolean) => void;
  onDeleteCityFeed: (id: string, name: string) => void;
  onZoomCityFeed: (feed: CityFeedMeta) => void;
  onAddCityFeed: () => void;
}

function matchesSearch(route: EnrichedRoute, lineName: string | undefined, q: string) {
  if (!q.trim()) return true;
  const s = q.toLowerCase();
  return (
    route.short_name.toLowerCase().includes(s) ||
    route.long_name.toLowerCase().includes(s) ||
    (lineName?.toLowerCase().includes(s) ?? false) ||
    route.from_stop.toLowerCase().includes(s) ||
    route.to_stop.toLowerCase().includes(s)
  );
}

function matchesCustomSearch(route: CustomRoute, q: string) {
  if (!q.trim()) return true;
  const s = q.toLowerCase();
  return (route.name || "custom route").toLowerCase().includes(s);
}

function tripsLabel(route: EnrichedRoute) {
  const n = route.weekly_trips ?? route.total_trips;
  return `${n.toLocaleString()}/wk`;
}

/** Caps list height on large screens; panel shrink-wraps when the list is short. */
const ROUTE_LIST_BOX =
  "mt-1 max-h-[min(26rem,calc(100dvh-11rem))] overflow-y-auto rounded-lg border border-[var(--landing-border)] bg-[var(--landing-elevated)]";

export default function BrowsePanel({
  onRouteSelect,
  onRouteClear,
  customRoutes,
  routeFilters,
  onRouteFilterChange,
  onDeleteCustomRoute,
  onShareCustomRoute,
  onTestCustomRoute,
  onCheckNetworkImpact,
  onOpenTimetables,
  onOpenSimulation,
  onOpenRouteTimetable,
  onExtendRoute,
  mapRoute,
  selectedStationId,
  onStationSelect,
  onClearStation,
  cityFeeds,
  visibleCityFeedIds,
  loadingCityFeedIds,
  onToggleCityFeed,
  onDeleteCityFeed,
  onZoomCityFeed,
  onAddCityFeed,
}: BrowsePanelProps) {
  const [routes, setRoutes] = useState<EnrichedRoute[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedCard, setExpandedCard] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState("trains");
  const selectedMapRoute = useRef<HTMLLIElement>(null);
  const mapRouteShortName = mapRoute?.shortName;
  const mapVariantId = mapRoute?.variantId;

  useEffect(() => {
    if (!mapRouteShortName) return;
    const route = routes.find((item) => item.short_name === mapRouteShortName);
    if (!route) return;
    setSearch("");
    setTab(route.is_rail ? "trains" : "buses");
    setExpandedCard(route.short_name);
  }, [mapRouteShortName, mapVariantId, routes]);

  useEffect(() => {
    if (mapRouteShortName && expandedCard === mapRouteShortName) {
      selectedMapRoute.current?.scrollIntoView({ block: "nearest" });
    }
  }, [mapRouteShortName, mapVariantId, expandedCard, tab]);

  useEffect(() => {
    fetch("/api/routes")
      .then((r) => r.json())
      .then((d) => {
        setRoutes(d.routes ?? []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const railRoutes = routes.filter((r) => r.is_rail);
  const busRoutes = routes.filter((r) => !r.is_rail);
  const allGoRouteShortNames = routes.map((r) => r.short_name);
  const allCustomRouteIds = customRoutes.map((r) => r.id);
  const visibleGoCount = routeFilters.goRouteShortNames === null
    ? routes.length
    : routes.filter((r) => routeFilters.goRouteShortNames?.includes(r.short_name)).length;
  const visibleCustomCount = routeFilters.customRouteIds === null
    ? customRoutes.length
    : customRoutes.filter((r) => routeFilters.customRouteIds?.includes(r.id)).length;
  const visibleRouteCount = visibleGoCount + visibleCustomCount;
  const totalRouteCount = routes.length + customRoutes.length;

  const query = search.trim();
  const matchingRoutes = useMemo(() => {
    const exactCode = query.toLowerCase();
    return routes
      .filter((route) => matchesSearch(route, GO_RAIL_LINES[route.short_name]?.name, query))
      .sort((a, b) => Number(b.short_name.toLowerCase() === exactCode) - Number(a.short_name.toLowerCase() === exactCode));
  }, [routes, query]);
  const matchingCustomRoutes = customRoutes.filter((route) => matchesCustomSearch(route, query));

  function isGoRouteVisible(shortName: string) {
    return routeFilters.goRouteShortNames === null || routeFilters.goRouteShortNames.includes(shortName);
  }

  function isCustomRouteVisible(id: string) {
    return routeFilters.customRouteIds === null || routeFilters.customRouteIds.includes(id);
  }

  function toggleGoRoute(shortName: string, visible: boolean) {
    const current = routeFilters.goRouteShortNames ?? allGoRouteShortNames;
    const next = visible
      ? Array.from(new Set([...current, shortName]))
      : current.filter((name) => name !== shortName);

    onRouteFilterChange({ ...routeFilters, goRouteShortNames: next });
  }

  function toggleCustomRoute(id: string, visible: boolean) {
    const current = routeFilters.customRouteIds ?? allCustomRouteIds;
    const next = visible
      ? Array.from(new Set([...current, id]))
      : current.filter((routeId) => routeId !== id);

    onRouteFilterChange({ ...routeFilters, customRouteIds: next });
  }

  function renderGoRoutes(list: EnrichedRoute[], inSearch = false) {
    if (loading) return <SkeletonList count={9} />;
    if (!list.length) return <EmptyFilter />;

    return (
      <div className={inSearch ? "mt-1 rounded-lg border border-[var(--landing-border)]" : ROUTE_LIST_BOX}>
        <ul className="divide-y divide-[var(--landing-border)]">
          {list.map((route) => {
            const lineInfo = GO_RAIL_LINES[route.short_name];
            const title = lineInfo?.name || route.long_name || route.short_name;
            const isExpanded = expandedCard === route.short_name;
            const variantIds = route.variants.map((v) => v.variant_id);
            const visible = isGoRouteVisible(route.short_name);

            return (
              <li key={route.short_name} ref={isExpanded && mapRouteShortName === route.short_name ? selectedMapRoute : undefined}>
                <div
                  className={`flex min-h-9 items-stretch ${
                    visible ? "" : "bg-[var(--landing-wash)] opacity-60"
                  }`}
                >
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-2 pr-1 text-left transition-colors hover:bg-[var(--landing-wash)]"
                    onClick={() => {
                      if (isExpanded) {
                        setExpandedCard(null);
                        onRouteClear();
                      } else {
                        setExpandedCard(route.short_name);
                        onRouteSelect(route.short_name, variantIds);
                      }
                    }}
                  >
                    <span
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[10px] font-bold text-white shadow-sm"
                      style={{ backgroundColor: lineInfo?.color ?? route.color }}
                    >
                      {route.short_name}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 items-baseline gap-1.5">
                        <span className="truncate text-xs font-medium text-[var(--landing-ink)]">{title}</span>
                        <span className="shrink-0 tabular-nums text-[10px] text-[var(--landing-faint)]">
                          {tripsLabel(route)}
                        </span>
                      </span>
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[var(--landing-faint)]" aria-hidden />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--landing-faint)]" aria-hidden />
                    )}
                  </button>
                  <VisibilityCheckbox
                    checked={visible}
                    label={`Show ${title} on map`}
                    onChange={(checked) => toggleGoRoute(route.short_name, checked)}
                  />
                </div>
                {isExpanded && (
                  <GoRouteDetails
                    route={route}
                    initialVariantId={mapRoute?.shortName === route.short_name ? mapRoute.variantId : undefined}
                    onTimetable={() => onOpenRouteTimetable(route)}
                    onExtend={() => onExtendRoute(route.short_name)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  function renderCustomRoutes(list: CustomRoute[]) {
    return (
      <div className={ROUTE_LIST_BOX}>
        <ul className="divide-y divide-[var(--landing-border)]">
          {list.map((route) => {
            const visible = isCustomRouteVisible(route.id);

            return (
              <li
                key={route.id}
                className={`flex min-h-9 items-center ${
                  visible ? "" : "bg-[var(--landing-wash)] opacity-60"
                }`}
              >
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-2 pr-1 text-left transition-colors hover:bg-[var(--landing-wash)]"
                  onClick={() => onRouteSelect(route.name || "Custom route", [])}
                >
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[9px] font-bold text-white shadow-sm"
                    style={{ backgroundColor: route.color }}
                  >
                    {route.type === "train" ? "R" : "B"}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--landing-ink)]">
                    {route.name || "Custom route"}
                  </span>
                </button>
                <DropdownMenu
                  renderTrigger={(triggerProps) => (
                    <button {...triggerProps} type="button"
                      className="flex w-8 shrink-0 items-center justify-center text-[var(--landing-faint)] hover:bg-[var(--landing-wash)] hover:text-[var(--landing-ink)] focus-visible:outline-2 focus-visible:outline-[var(--landing-accent)]"
                      aria-label={`Actions for ${route.name || "custom route"}`}>
                      <MoreHorizontal className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  )}
                  presentation="popover"
                  alignment="end"
                  menuWidth={208}
                  items={[
                    { label: "Try a journey", icon: <RouteIcon aria-hidden />, onClick: () => onTestCustomRoute(route.id) },
                    { label: "Check network impact", icon: <Network aria-hidden />, onClick: () => onCheckNetworkImpact(route.id) },
                    { label: "Share to community", icon: <Share2 aria-hidden />, onClick: () => onShareCustomRoute(route.id) },
                    { type: "divider" },
                    { label: "Delete", icon: <Trash2 aria-hidden />, variant: "destructive", onClick: () => onDeleteCustomRoute(route.id, route.name || "Custom route") },
                  ]}
                />
                <VisibilityCheckbox
                  checked={visible}
                  label={`Show ${route.name || "custom route"} on map`}
                  onChange={(checked) => toggleCustomRoute(route.id, checked)}
                />
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  const exactRouteCode = matchingRoutes[0]?.short_name.toLowerCase() === query.toLowerCase();
  const goResults = !loading && matchingRoutes.length > 0 && (
    <section aria-label="Matching GO routes">
      <h3 className="px-1 text-xs font-medium text-[var(--landing-ink)]">GO routes</h3>
      {renderGoRoutes(matchingRoutes, true)}
    </section>
  );

  return (
    <div className="flex min-h-0 flex-col">
      <header
        className="flex shrink-0 items-center gap-1.5 border-b border-[var(--landing-border)] px-2 py-1"
        title="Row highlights on the map; checkboxes toggle route visibility."
      >
        <h2 className="min-w-0 flex-1 truncate font-[family-name:var(--landing-mono)] text-[0.6875rem] uppercase tracking-[0.08em] font-medium text-[var(--landing-ink)]">
          GO Transit routes
        </h2>
        <span className="shrink-0 text-[10px] tabular-nums text-[var(--landing-faint)]">
          {totalRouteCount === 0 ? "…" : `${visibleRouteCount}/${totalRouteCount}`}
        </span>
        <div className="flex shrink-0 items-center gap-0.5 bg-[var(--landing-wash)] p-px text-[10px] font-semibold">
          <button
            type="button"
            className="rounded px-1 py-px text-[var(--landing-accent)] hover:bg-[var(--landing-bg)]"
            onClick={() => onRouteFilterChange({ goRouteShortNames: null, customRouteIds: null })}
          >
            All
          </button>
          <span className="text-[var(--landing-faint)]">|</span>
          <button
            type="button"
            className="rounded px-1 py-px text-[var(--landing-muted)] hover:bg-[var(--landing-bg)]"
            onClick={() => onRouteFilterChange({ goRouteShortNames: [], customRouteIds: [] })}
          >
            None
          </button>
        </div>
      </header>

      <div className="shrink-0 px-2 pb-1 pt-2">
        <TextInput
          type="search"
          label="Search routes or stations"
          isLabelHidden
          startIcon={<Search aria-hidden />}
          placeholder="Search routes or stations"
          value={search}
          onChange={(value) => { setSearch(value); onClearStation(); }}
          hasClear
          size="sm"
          width="100%"
        />
      </div>

      {query ? (
        <div className="min-h-0 space-y-3 overflow-y-auto px-2 pb-2" aria-label="Transit search results">
          {exactRouteCode && goResults}
          <StationSearchResults
            key={query}
            query={query}
            selectedStationId={selectedStationId}
            onSelect={(stop) => { setExpandedCard(null); onStationSelect(stop); }}
            routesFound={matchingRoutes.length > 0 || matchingCustomRoutes.length > 0}
            routesLoading={loading}
          />
          {!exactRouteCode && goResults}
          {matchingCustomRoutes.length > 0 && (
            <section aria-label="Matching custom routes">
              <h3 className="px-1 text-xs font-medium text-[var(--landing-ink)]">Your routes</h3>
              {renderCustomRoutes(matchingCustomRoutes)}
            </section>
          )}
        </div>
      ) : (
      <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-col overflow-y-auto">
        <div className="shrink-0 space-y-1 px-2 pb-1 pt-1">
          <TabsList aria-label="Browse transit" className="grid h-7 w-full grid-cols-4 gap-0 rounded-none bg-[var(--landing-wash)] p-px [&_[data-slot=tabs-trigger]]:rounded-none">
            <TabsTrigger value="trains" label="Train" icon={<Train className="h-3 w-3 shrink-0" aria-hidden />} className="gap-0.5 px-0 text-[10px] font-medium" />
            <TabsTrigger value="buses" label="Bus" icon={<Bus className="h-3 w-3 shrink-0" aria-hidden />} className="gap-0.5 px-0 text-[10px] font-medium" />
            <TabsTrigger value="mine" label="Mine" icon={<Pencil className="h-3 w-3 shrink-0" aria-hidden />} className="gap-0.5 px-0 text-[10px] font-medium" />
            <TabsTrigger value="cities" label="Feeds" icon={<Building2 className="h-3 w-3 shrink-0" aria-hidden />} className="gap-0.5 px-0 text-[10px] font-medium" />
          </TabsList>
        </div>

        <TabsContent value="trains" className="mt-0 px-2 pb-2">
          {renderGoRoutes(railRoutes)}
        </TabsContent>
        <TabsContent value="buses" className="mt-0 px-2 pb-2">
          {renderGoRoutes(busRoutes)}
        </TabsContent>

        <TabsContent value="mine" className="mt-0 px-2 pb-2">
          {customRoutes.length ? renderCustomRoutes(customRoutes) : (
            <p className="mt-2 rounded-lg border border-dashed border-[var(--landing-border-2)] px-3 py-3 text-center text-xs text-[var(--landing-muted)]">
              Custom routes from Design appear here.
            </p>
          )}
        </TabsContent>
        <TabsContent value="cities" className="mt-0 px-2 pb-2">
          <button
            type="button"
            onClick={onAddCityFeed}
            className="flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-[var(--landing-border-2)] px-3 py-2 text-[11px] font-medium text-[var(--landing-muted)] transition-colors hover:border-[var(--landing-accent)] hover:text-[var(--landing-accent)]"
          >
            <Plus className="h-3 w-3" aria-hidden />
            Add a city&apos;s GTFS
          </button>

          <div className={ROUTE_LIST_BOX}>
            <ul className="divide-y divide-[var(--landing-border)]">
              {cityFeeds.map((feed) => {
                const visible = visibleCityFeedIds.has(feed.id);
                const loading = loadingCityFeedIds.has(feed.id);
                const Icon = feed.builtin ? Train : Building2;
                return (
                  <li
                    key={feed.id}
                    className={`flex min-h-9 items-center ${
                      visible ? "" : "bg-[var(--landing-wash)] opacity-60"
                    }`}
                  >
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-2 pr-1 text-left transition-colors hover:bg-[var(--landing-wash)]"
                      onClick={() => onZoomCityFeed(feed)}
                      title="Zoom to this network"
                    >
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md shadow-sm ${
                          feed.builtin ? "text-black" : "text-white"
                        }`}
                        style={{ backgroundColor: feed.color }}
                      >
                        {loading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                        ) : (
                          <Icon className="h-3.5 w-3.5" aria-hidden />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-baseline gap-1.5">
                          <span className="truncate text-xs font-medium text-[var(--landing-ink)]">
                            {feed.name}
                          </span>
                          {!feed.saved && (
                            <span className="shrink-0 bg-[color-mix(in_oklab,var(--landing-amber)_16%,transparent)] px-1 text-[9px] font-semibold uppercase text-[var(--landing-amber)]">
                              unsaved
                            </span>
                          )}
                        </span>
                        <span className="block truncate text-[10px] tabular-nums text-[var(--landing-faint)]">
                          {feed.stats.routes.toLocaleString()} routes ·{" "}
                          {feed.stats.stops.toLocaleString()} stops ·{" "}
                          {feed.stats.trips.toLocaleString()} trips
                        </span>
                      </span>
                      <Locate className="h-3.5 w-3.5 shrink-0 text-[var(--landing-faint)]" aria-hidden />
                    </button>
                    {!feed.builtin && (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          onDeleteCityFeed(feed.id, feed.name);
                        }}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--landing-faint)] transition-colors hover:bg-[color-mix(in_oklab,var(--landing-red)_10%,transparent)] hover:text-[var(--landing-red)]"
                        aria-label={`Delete ${feed.name}`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                    <VisibilityCheckbox
                      checked={visible}
                      label={`Show ${feed.name} on map`}
                      onChange={(checked) => onToggleCityFeed(feed.id, checked)}
                    />
                  </li>
                );
              })}
            </ul>
          </div>
          {!cityFeeds.some((feed) => !feed.builtin) && (
            <p className="mt-2 px-1 text-center text-[10px] leading-relaxed text-[var(--landing-faint)]">
              Upload another agency&apos;s GTFS zip to overlay its network on the map.
              Saved feeds stay on your account.
            </p>
          )}
        </TabsContent>
      </Tabs>
      )}
      <footer className="grid shrink-0 grid-cols-2 gap-1 border-t border-[var(--landing-border)] px-2 py-1.5">
        <button type="button" onClick={onOpenTimetables}
          className="flex min-h-8 items-center justify-center gap-1.5 text-xs font-medium text-[var(--landing-accent)] hover:bg-[var(--landing-wash)] focus-visible:outline-2 focus-visible:outline-[var(--landing-accent)]">
          <CalendarClock className="size-3.5" aria-hidden /> Timetables
        </button>
        <button type="button" onClick={onOpenSimulation}
          className="flex min-h-8 items-center justify-center gap-1.5 text-xs font-medium text-[var(--landing-accent)] hover:bg-[var(--landing-wash)] focus-visible:outline-2 focus-visible:outline-[var(--landing-accent)]">
          <Play className="size-3.5" aria-hidden /> Simulate GO service
        </button>
      </footer>
    </div>
  );
}

function StationSearchResults({ query, selectedStationId, onSelect, routesFound, routesLoading }: {
  query: string;
  selectedStationId?: string;
  onSelect: (stop: StopSearchResult) => void;
  routesFound: boolean;
  routesLoading: boolean;
}) {
  const [stops, setStops] = useState<StopSearchResult[]>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (query.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/stops?q=${encodeURIComponent(query)}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Could not search stops");
        const data: { stops: StopSearchResult[] } = await response.json();
        setStops(data.stops);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }, 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query]);

  if (stops?.length) {
    return (
      <section aria-label="Matching stations and stops">
        <h3 className="px-1 text-xs font-medium text-[var(--landing-ink)]">Stations and stops</h3>
        <ul className="mt-1 divide-y divide-[var(--landing-border)] border border-[var(--landing-border)]">
          {stops.map((stop) => (
            <li key={stop.stop_id}>
              <button type="button" onClick={() => onSelect(stop)} aria-pressed={stop.stop_id === selectedStationId}
                className="flex min-h-10 w-full items-center gap-2 px-2 text-left text-xs text-[var(--landing-ink)] hover:bg-[var(--landing-wash)] aria-pressed:bg-[var(--landing-wash)] focus-visible:outline-2 focus-visible:outline-[var(--landing-accent)]">
                <MapPin className="size-4 shrink-0 text-[var(--landing-accent)]" aria-hidden />
                {stop.stop_name}
              </button>
            </li>
          ))}
        </ul>
      </section>
    );
  }
  const status = failed ? "Station search is unavailable. Try again in a moment."
    : query.length < 2 ? "Enter at least two characters to find stations."
    : !stops || routesLoading ? "Searching transit…"
    : !routesFound ? "No routes or stations found." : null;
  return status && <p role="status" className="px-1 py-1 text-xs text-[var(--landing-muted)]">{status}</p>;
}

function EmptyFilter() {
  return (
    <div className="mt-4 flex flex-col items-center gap-1 py-6 text-center">
      <Search className="h-6 w-6 text-[var(--landing-faint)]" aria-hidden />
      <p className="text-xs font-medium text-[var(--landing-muted)]">No routes match</p>
      <p className="text-[10px] text-[var(--landing-faint)]">Try a shorter search</p>
    </div>
  );
}

function GoRouteDetails({
  route,
  initialVariantId,
  onTimetable,
  onExtend,
}: {
  route: EnrichedRoute;
  initialVariantId?: string;
  onTimetable: () => void;
  onExtend: () => void;
}) {
  const [expanded, setExpanded] = useState<"stops" | "patterns" | null>(null);
  const [chosenVariantId, setChosenVariantId] = useState<string>();
  const variantId = chosenVariantId ?? initialVariantId ?? route.variants[0]?.variant_id;
  const actionClass = "flex min-h-8 items-center justify-center border border-[var(--landing-border-2)] bg-[var(--landing-bg)] px-1 text-[11px] font-medium text-[var(--landing-ink)] hover:border-[var(--landing-accent)] focus-visible:outline-2 focus-visible:outline-[var(--landing-accent)]";

  return (
    <div className="space-y-2 border-t border-[var(--landing-border)] bg-[var(--landing-wash)] px-2 py-2">
      {route.from_stop && route.to_stop && (
        <p className="text-xs text-[var(--landing-muted)]">{route.from_stop} → {route.to_stop}</p>
      )}
      <div className="grid grid-cols-[auto_auto_1fr] gap-1">
        <button type="button" className={actionClass} onClick={() => setExpanded(expanded === "stops" ? null : "stops")} aria-expanded={expanded === "stops"}>
          Stops
        </button>
        <button type="button" className={actionClass} onClick={onTimetable}>
          Timetable
        </button>
        <button type="button" className={actionClass} onClick={onExtend}>
          Extend this line
        </button>
      </div>

      {expanded === "stops" && (variantId ? (
        <div className="space-y-1.5">
          {route.variants.length > 1 && (
            <label className="flex flex-col gap-1 text-xs text-[var(--landing-muted)]">
              Stops for service pattern
              <select value={variantId} onChange={(event) => setChosenVariantId(event.target.value)}
                className="w-full border border-[var(--landing-border-2)] bg-[var(--landing-bg)] px-1 py-1.5 text-xs text-[var(--landing-ink)]">
                {route.variants.map((variant, index) => (
                  <option key={variant.variant_id} value={variant.variant_id}>
                    {variant.label} · {variant.route_variant || `Pattern ${index + 1}`}
                  </option>
                ))}
              </select>
            </label>
          )}
          <RouteStops key={variantId} variantId={variantId} />
        </div>
      ) : <p className="text-xs text-[var(--landing-muted)]">No stops are available for this line.</p>)}

      {route.variants.length > 0 && (
        <div>
          <button type="button" className="flex min-h-8 items-center gap-1 text-xs text-[var(--landing-muted)] hover:text-[var(--landing-ink)]"
            aria-expanded={expanded === "patterns"} onClick={() => setExpanded(expanded === "patterns" ? null : "patterns")}>
            <ChevronDown className={`h-3.5 w-3.5 ${expanded === "patterns" ? "rotate-180" : ""}`} aria-hidden />
            Service patterns ({route.variants.length})
          </button>
          {expanded === "patterns" && (
            <ul className="divide-y divide-[var(--landing-border)]">
              {route.variants.map((variant) => (
                <li key={variant.variant_id}>
                  <button type="button" className="flex min-h-8 w-full items-center justify-between gap-2 px-1 text-left text-xs text-[var(--landing-ink)] hover:bg-[var(--landing-bg)]"
                    onClick={() => { setChosenVariantId(variant.variant_id); setExpanded("stops"); }}>
                    <span>{variant.label}</span>
                    <span className="shrink-0 text-[var(--landing-muted)]">
                      {(variant.weekly_trip_count ?? variant.trip_count).toLocaleString()}/wk
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function RouteStops({ variantId }: { variantId: string }) {
  const [stops, setStops] = useState<GTFSStop[]>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/variant-stops?variant_id=${encodeURIComponent(variantId)}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("Could not load stops");
        return response.json() as Promise<{ stops: GTFSStop[] }>;
      })
      .then((data) => setStops(data.stops))
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [variantId]);

  if (!stops?.length) {
    return (
      <p role="status" className="text-xs text-[var(--landing-muted)]">
        {failed ? "Could not load stops. Close and reopen Stops to try again." : stops ? "No stops found for this service pattern." : "Loading stops…"}
      </p>
    );
  }

  return (
    <ol aria-label="Stops in order" className="divide-y divide-[var(--landing-border)] text-xs text-[var(--landing-ink)]">
      {stops.map((stop) => <li key={stop.stop_sequence} className="py-1.5">{stop.stop_name}</li>)}
    </ol>
  );
}

function VisibilityCheckbox({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      className="flex cursor-pointer items-center self-stretch px-2 hover:bg-[var(--landing-wash)]"
      onClick={(event) => event.stopPropagation()}
    >
      <span className="sr-only">{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.currentTarget.checked)}
        className="h-3.5 w-3.5 rounded border-[var(--landing-border-2)] accent-[var(--landing-accent)]"
      />
    </label>
  );
}

function SkeletonList({ count }: { count: number }) {
  return (
    <div className="mt-1 space-y-1.5">
      {Array.from({ length: count }).map((_, i) => (
        <Skeleton key={i} height={36} />
      ))}
    </div>
  );
}
