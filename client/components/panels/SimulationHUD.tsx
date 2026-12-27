"use client";

import { useEffect, useId, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Play, Pause, Train, Bus, ChevronDown, Pencil, X, Route as RouteIcon } from "lucide-react";
import { Banner } from "@astryxdesign/core/Banner";
import { Badge } from "@astryxdesign/core/Badge";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import type { ISODateString } from "@astryxdesign/core/Calendar";
import { DateInput } from "@astryxdesign/core/DateInput";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Slider } from "@astryxdesign/core/Slider";
import { Spinner } from "@astryxdesign/core/Spinner";
import { TimeInput } from "@astryxdesign/core/TimeInput";
import { formatISOTime } from "@astryxdesign/core/utils";
import { customRouteSelectionId, formatSimTime, getCustomRouteIdFromSelection } from "@/lib/simulation";
import { GO_RAIL_LINES } from "@/lib/routeColors";
import { type CustomRoute, type EnrichedRoute } from "@/lib/gtfs";

interface SimulationHUDProps {
  live: boolean;
  setLive: (live:boolean)=>void;
  results: ReturnType<import("@/lib/operations").Operations["results"]>;
  trips: { trip_id: string }[];
  currentTime: number;
  startTime: number;
  endTime: number;
  playing: boolean;
  speed: import("@/lib/simulation").PlaybackSpeed;
  children?: React.ReactNode;
  loading: boolean;
  error: string | null;
  hasEverLoaded: boolean;
  selectedRoutes: string[];
  customRoutes: CustomRoute[];
  date: string;
  startHour: number;
  placement?: "bottom-center" | "bottom-right" | "dock";
  onTogglePlay: () => void;
  onScrub: (t: number) => void;
  onCycleSpeed: () => void;
  onLoadSimulation: (params?: { routes?: string[]; startHour?: number; date?: string }) => void;
  onRoutesChange: (routes: string[]) => void;
  onDateChange: (date: string) => void;
  onStartHourChange: (hour: number) => void;
  onClear: () => void;
  /** Open "Test this route" for a custom route in the simulation. */
  onTestRoute?: (routeId: string) => void;
}

// Preset start times shown in the time picker
const START_PRESETS = [
  { label: "12 AM", hour: 0 },
  { label: "6 AM",  hour: 6 },
  { label: "8 AM",  hour: 8 },
  { label: "12 PM", hour: 12 },
  { label: "6 PM",  hour: 18 },
  { label: "8 PM",  hour: 20 },
  { label: "10 PM", hour: 22 },
];

function hourToHHMM(hour: number) {
  const minutes = Math.round(hour * 60) % (24 * 60);
  return formatISOTime({ hour: Math.floor(minutes / 60), minute: minutes % 60, second: 0 });
}

function hhmmToHour(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h + (m || 0) / 60;
}

function formatEndWindow(startHour: number) {
  const endHour = startHour + 24;
  return { label: formatSimTime(Math.round(endHour * 3600)), nextDay: endHour >= 24 };
}

function formatHudDate(iso: string): string {
  const [y, m, d] = iso.split("-").map((x) => Number(x));
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default function SimulationHUD({
  live, setLive, results, children,
  trips,
  currentTime,
  startTime,
  endTime,
  playing,
  speed,
  loading,
  error,
  hasEverLoaded,
  selectedRoutes,
  customRoutes,
  date,
  startHour,
  placement = "bottom-center",
  onTogglePlay,
  onScrub,
  onCycleSpeed,
  onLoadSimulation,
  onRoutesChange,
  onDateChange,
  onStartHourChange,
  onClear,
  onTestRoute,
}: SimulationHUDProps) {
  const [routePickerOpen, setRoutePickerOpen] = useState(false);
  const routePickerTrigger = useRef<HTMLButtonElement>(null);
  const dataSourceId = useId();
  const conditions = <label className="flex min-h-8 cursor-pointer items-center gap-2 text-xs">
    <input type="checkbox" checked={live} onChange={e=>setLive(e.target.checked)} />
    Live conditions
  </label>;
  const hasTrips = trips.length > 0;
  const includesCustomRoutes = selectedRoutes.some((route) => getCustomRouteIdFromSelection(route) !== null);
  const testableRoute = customRoutes.find((route) => selectedRoutes.includes(customRouteSelectionId(route.id)));
  const selectedHasBus = selectedRoutes.some((route) => /^\d/.test(route))
    || customRoutes.some((route) => route.type === "bus" && selectedRoutes.includes(customRouteSelectionId(route.id)));
  // "dock" anchors to the same corner and top offset as the Explore and Design
  // panels. Simulate used to open bottom-right while everything else opened
  // top-left, so every mode switch cost a moment of hunting for the panel.
  // The card keeps its own width — the setup form and the playback scrubber
  // need more room than the 288px route dock — but it starts in the same place.
  const baseShellClass = placement === "dock"
    ? "absolute left-4 top-20 z-30 max-w-[calc(100vw-2rem)] max-md:inset-x-2 max-md:top-auto max-md:max-w-none max-md:bottom-[calc(3.75rem+env(safe-area-inset-bottom)+0.5rem)]"
    : placement === "bottom-right"
      ? "absolute bottom-4 left-4 right-4 z-30 sm:left-auto sm:right-4 sm:bottom-6"
      : "absolute bottom-6 left-1/2 -translate-x-1/2 z-30";
  const cardWidthClass = placement === "bottom-right"
    ? "sm:w-[min(560px,calc(100vw-32px))]"
    : "";

  function handleDateChange(newDate: string) {
    if (!newDate || newDate === date) return;
    onDateChange(newDate);
    onLoadSimulation({ date: newDate, startHour });
  }

  // ── Onboarding / empty state ──────────────────────────────────────────────
  // Distinguish "never started" from "started but no service on this date"
  if (!hasTrips && !loading) {
    const noServiceOnDate = hasEverLoaded && !error;
    const endWindow = formatEndWindow(startHour);

    return (
      <div className={`${baseShellClass} w-[min(480px,calc(100vw-32px))] ${placement === "bottom-right" ? "w-auto sm:w-[min(480px,calc(100vw-32px))]" : ""}`}>
        <Card padding={4} className="max-h-[calc(100dvh-6rem)] overflow-y-auto shadow-md">
          <div className="flex items-center gap-3 mb-3">
            <Train className={`size-5 shrink-0 ${noServiceOnDate ? "text-[var(--landing-amber)]" : "text-[var(--landing-accent)]"}`} />
            <div>
              <h2 className="font-[family-name:var(--font-hanken)] font-medium text-[var(--landing-ink)] text-sm">
                {noServiceOnDate ? "No trips in this time window" : "Simulate scheduled service"}
              </h2>
              <p className="text-xs text-[var(--landing-faint)]">
                {noServiceOnDate
                  ? "Try another time, day, or set of routes."
                  : "Choose when to start and which routes to show."}
              </p>
            </div>
          </div>

          <div className="mb-3 grid gap-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Start time presets">
              {START_PRESETS.map(({ hour, label }) => (
                <Button
                  key={hour}
                  label={label}
                  aria-pressed={startHour === hour}
                  variant={startHour === hour ? "primary" : "secondary"}
                  size="sm"
                  onClick={() => onStartHourChange(hour)}
                />
              ))}
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
              <TimeInput
                label="Start time"
                value={hourToHHMM(startHour)}
                onChange={(value) => { if (value) onStartHourChange(hhmmToHour(value)); }}
                size="sm"
                width="100%"
              />
              <DateInput
                label="Date"
                value={date as ISODateString}
                onChange={(value) => { if (value) onDateChange(value); }}
                size="sm"
                width="100%"
              />
            </div>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              Ends {endWindow.label}
              {endWindow.nextDay && <Badge label="Next day" variant="warning" />}
            </p>
          </div>

          {error && <Banner title={error} status="error" className="mb-3" />}

          <Button
            variant="secondary"
            ref={routePickerTrigger}
            onClick={() => setRoutePickerOpen(true)}
            label="Choose simulation routes"
            aria-haspopup="dialog"
            aria-expanded={routePickerOpen}
            icon={<Bus aria-hidden />}
            endContent={<ChevronDown aria-hidden />}
            width="100%"
            className="mb-2"
          >
            {selectedRoutes.length} selected route{selectedRoutes.length !== 1 ? "s" : ""}
          </Button>
          <BottomSheet
            label="Simulation routes"
            isOpen={routePickerOpen}
            onOpenChange={setRoutePickerOpen}
            finalFocusRef={routePickerTrigger}
            padding={0}
            height="min(72dvh, 640px)"
            className="sm:max-w-lg"
          >
            <div className="flex min-h-0 flex-col">
              <header className="shrink-0 border-b border-border px-4 pb-3 pt-1">
                <h2 className="text-base font-medium">Simulation routes</h2>
                <p className="mt-1 text-xs text-muted-foreground">Pick train and bus lines, then apply to update the map.</p>
              </header>
              <RoutePicker
                selected={selectedRoutes}
                customRoutes={customRoutes}
                onApply={(routes) => {
                  onRoutesChange(routes);
                  setRoutePickerOpen(false);
                }}
              />
            </div>
          </BottomSheet>

          {conditions}
          <Button
            label="Start simulation"
            variant="primary"
            width="100%"
            onClick={() => onLoadSimulation({ startHour })}
            isDisabled={selectedRoutes.length === 0}
            aria-describedby={dataSourceId}
            icon={<Play className="size-4" aria-hidden />}
          />

          <p id={dataSourceId} className="mt-2 text-center text-xs text-[var(--landing-muted)]">
            <strong className="font-semibold text-[var(--landing-ink)]">Schedule-based</strong>
            <span> · Vehicle positions are simulated.</span>
            <span className="mt-1 block">
              {includesCustomRoutes
                ? "Uses the timetables and settings for your selected routes."
                : "Uses a typical GO timetable for the selected day of the week."}
            </span>
          </p>
        </Card>
      </div>
    );
  }

  // ── Loading state ─────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className={baseShellClass}>
        <Card padding={3} className="flex items-center gap-2.5 shadow-md">
          <Spinner label="Loading trips" />
          <span className="text-xs font-medium text-muted-foreground">Loading trips…</span>
        </Card>
      </div>
    );
  }

  // ── Active playback HUD ───────────────────────────────────────────────────
  return (
    <div className={`${baseShellClass} w-[min(500px,calc(100vw-24px))] ${placement === "bottom-right" ? `w-auto ${cardWidthClass}` : ""}`}>
      <Card padding={3} className="max-h-[63dvh] overflow-y-auto shadow-md">
        {/* Row 1: routes · clock · controls */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            ref={routePickerTrigger}
            onClick={() => setRoutePickerOpen(true)}
            label="Choose simulation routes"
            aria-haspopup="dialog"
            aria-expanded={routePickerOpen}
            icon={selectedHasBus ? <Bus aria-hidden /> : <Train aria-hidden />}
            endContent={<ChevronDown aria-hidden />}
          >
            {selectedRoutes.length} routes
          </Button>
          <BottomSheet
            label="Simulation routes"
            isOpen={routePickerOpen}
            onOpenChange={setRoutePickerOpen}
            finalFocusRef={routePickerTrigger}
            padding={0}
            height="min(72dvh, 640px)"
            className="sm:max-w-lg"
          >
            <div className="flex min-h-0 flex-col">
              <header className="shrink-0 border-b border-border px-4 pb-3 pt-1">
                <h2 className="text-base font-medium">Simulation routes</h2>
                <p className="mt-1 text-xs text-muted-foreground">Pick lines to show on the map. Apply reloads trips for your selection.</p>
              </header>
              <RoutePicker
                selected={selectedRoutes}
                customRoutes={customRoutes}
                onApply={(routes) => {
                  onRoutesChange(routes);
                  onLoadSimulation({ routes });
                  setRoutePickerOpen(false);
                }}
              />
            </div>
          </BottomSheet>

          <div className="min-w-0 flex-1 text-center">
            <p className="font-[family-name:var(--landing-mono)] whitespace-nowrap text-xl max-sm:text-sm font-medium leading-none text-[var(--landing-ink)] tabular-nums">
              {formatSimTime(currentTime)}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {onTestRoute && testableRoute && (
              <IconButton
                label={`Test ${testableRoute.name || "custom route"} on a journey`}
                icon={<RouteIcon aria-hidden />}
                onClick={() => onTestRoute(testableRoute.id)}
                variant="ghost"
                size="sm"
              />
            )}
            <Button label={`Playback speed, ${speed} times`} tooltip="Change playback speed" variant="secondary" size="sm" onClick={onCycleSpeed}>
              {speed}×
            </Button>
            <IconButton
              label={playing ? "Pause" : "Play"}
              icon={playing ? <Pause aria-hidden /> : <Play aria-hidden />}
              variant="primary"
              size="sm"
              onClick={onTogglePlay}
            />
            <IconButton label="Clear simulation" icon={<X aria-hidden />} variant="ghost" size="sm" onClick={onClear} />
          </div>
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs tabular-nums">
          {conditions}
          {live && <span>Modelled · {results.carried.toLocaleString()} boarded · {results.averageWait.toFixed(1)} min wait · {Math.round(results.onTimePct)}% on time · {Math.round(results.peak*100)}% peak · {results.leftBehind} left behind</span>}
        </div>
        {children}
        {/* Row 2: scrubber + meta */}
        <div className="mt-1.5 border-t border-[var(--landing-border)] pt-1.5">
          <div className="flex items-center gap-2">
            <span className="w-10 shrink-0 text-right text-[10px] font-semibold tabular-nums text-[var(--landing-faint)]">
              {formatSimTime(startTime)}
            </span>
            <Slider
              label="Simulation time"
              isLabelHidden
              min={startTime}
              max={endTime}
              step={60}
              value={currentTime}
              onChange={onScrub}
              formatValue={formatSimTime}
              width="100%"
            />
            <span className="flex w-12 shrink-0 items-center justify-end gap-0.5 text-[10px] font-semibold tabular-nums text-[var(--landing-faint)]">
              {formatSimTime(endTime)}
              {endTime > 86400 && (
                <span className="rounded-full bg-[color-mix(in_oklab,var(--landing-amber)_16%,transparent)] px-1 text-[8px] font-semibold text-[var(--landing-amber)]">+1</span>
              )}
            </span>
          </div>

          <div className="mt-1 flex items-center justify-center gap-2 text-[11px] text-[var(--landing-muted)]">
            <span>
              <span className="font-semibold text-[var(--landing-ink)] tabular-nums">{trips.length.toLocaleString()}</span>{" "}
              simulated trips
            </span>
            <span className="text-[var(--landing-faint)]">·</span>
            <DateInput
              label="Simulation date"
              isLabelHidden
              value={date as ISODateString}
              format={formatHudDate}
              onChange={(value) => { if (value) handleDateChange(value); }}
              size="sm"
            />
          </div>
        </div>
      </Card>
    </div>
  );
}

// ── Route picker sub-component ───────────────────────────────────────────────
function RoutePicker({
  selected,
  customRoutes,
  onApply,
}: {
  selected: string[];
  customRoutes: CustomRoute[];
  onApply: (r: string[]) => void;
}) {
  const [local, setLocal] = useState<string[]>(selected);
  const [routes, setRoutes] = useState<EnrichedRoute[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLocal(selected);
  }, [selected]);

  useEffect(() => {
    fetch("/api/routes")
      .then((r) => r.json())
      .then((d) => {
        setRoutes(d.routes ?? []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const railRoutes = routes.filter((route) => route.is_rail && route.short_name !== "UP");
  const busRoutes = routes.filter((route) => !route.is_rail);
  const railCodes = railRoutes.map((route) => route.short_name);
  const busCodes = busRoutes.map((route) => route.short_name);
  const customCodes = customRoutes.map((route) => customRouteSelectionId(route.id));
  const allRailSelected = railCodes.length > 0 && railCodes.every((c) => local.includes(c));
  const allBusSelected = busCodes.length > 0 && busCodes.every((c) => local.includes(c));
  const allCustomSelected = customCodes.length > 0 && customCodes.every((c) => local.includes(c));

  function toggle(code: string) {
    setLocal((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  }

  function toggleGroup(codes: string[], selectedAll: boolean) {
    setLocal((prev) =>
      selectedAll
        ? prev.filter((c) => !codes.includes(c))
        : [...new Set([...prev, ...codes])]
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-2 pt-2">
        {loading ? (
          <RoutePickerSkeleton />
        ) : (
          <>
            <PickerSection
              title="Train lines"
              icon={Train}
              actionLabel={allRailSelected ? "Clear" : "All"}
              onAction={() => toggleGroup(railCodes, allRailSelected)}
              disabled={railCodes.length === 0}
            >
              <div className="grid divide-y divide-border px-2">
                {railRoutes.map((route) => (
                  <RoutePickerRow
                    key={route.short_name}
                    code={route.short_name}
                    label={(GO_RAIL_LINES[route.short_name]?.name ?? route.long_name).replace(" Line", "")}
                    color={route.color}
                    selected={local.includes(route.short_name)}
                    onClick={() => toggle(route.short_name)}
                  />
                ))}
              </div>
            </PickerSection>

            <PickerSection
              title="Bus routes"
              icon={Bus}
              actionLabel={allBusSelected ? "Clear" : "All"}
              onAction={() => toggleGroup(busCodes, allBusSelected)}
              disabled={busCodes.length === 0}
            >
              <div className="grid max-h-[min(40vh,320px)] divide-y divide-border overflow-y-auto overscroll-contain px-2">
                {busRoutes.map((route) => (
                  <RoutePickerRow
                    key={route.short_name}
                    code={route.short_name}
                    label={route.long_name || `Route ${route.short_name}`}
                    color={route.color}
                    selected={local.includes(route.short_name)}
                    onClick={() => toggle(route.short_name)}
                  />
                ))}
              </div>
            </PickerSection>

            <PickerSection
              title="Custom routes"
              icon={Pencil}
              actionLabel={allCustomSelected ? "Clear" : "All"}
              onAction={() => toggleGroup(customCodes, allCustomSelected)}
              disabled={customCodes.length === 0}
            >
              {customRoutes.length === 0 ? (
                <p className="px-3 py-2.5 text-center text-[11px] text-[var(--landing-faint)]">
                  Saved custom routes appear here.
                </p>
              ) : (
                <div className="grid divide-y divide-border px-2">
                  {customRoutes.map((route) => {
                    const code = customRouteSelectionId(route.id);
                    return (
                      <RoutePickerRow
                        key={route.id}
                        code={route.type === "train" ? "TR" : "CU"}
                        label={route.name || "Custom route"}
                        color={route.color}
                        selected={local.includes(code)}
                        onClick={() => toggle(code)}
                      />
                    );
                  })}
                </div>
              )}
            </PickerSection>
          </>
        )}
      </div>

      <div className="shrink-0 border-t border-[var(--landing-border)] bg-[var(--landing-wash)]/95 px-3 py-2.5">
        <Button
          label={`Apply · ${local.length} route${local.length !== 1 ? "s" : ""}`}
          variant="primary"
          width="100%"
          onClick={() => onApply(local)}
          isDisabled={local.length === 0}
        />
      </div>
    </div>
  );
}

function PickerSection({
  title,
  icon: Icon,
  actionLabel,
  onAction,
  disabled,
  children,
}: {
  title: string;
  icon: ComponentType<{ className?: string }>;
  actionLabel: string;
  onAction: () => void;
  disabled: boolean;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="inline-flex items-center gap-1.5 font-[family-name:var(--landing-mono)] text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--landing-muted)]">
          <Icon className="h-3 w-3 text-[var(--landing-faint)]" aria-hidden />
          {title}
        </h3>
        <Button label={`${actionLabel === "All" ? "Select all" : "Clear"} ${title.toLowerCase()}`} variant="ghost" size="sm" onClick={onAction} isDisabled={disabled}>
          {actionLabel}
        </Button>
      </div>
      {children}
    </section>
  );
}

function RoutePickerRow({
  code,
  label,
  color,
  selected,
  onClick,
}: {
  code: string;
  label: string;
  color: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <div className="py-1.5">
      <CheckboxInput
        label={label}
        labelIcon={
          <span
            aria-hidden
            className="grid h-5 min-w-6 place-items-center rounded-full px-1 text-[10px] font-semibold text-white"
            style={{ backgroundColor: color }}
          >
            {code}
          </span>
        }
        value={selected}
        onChange={onClick}
        size="sm"
      />
    </div>
  );
}

function RoutePickerSkeleton() {
  return (
    <div className="grid gap-2" aria-label="Loading routes">
      <Skeleton height={36} />
      <Skeleton height={36} />
      <Skeleton height={36} />
    </div>
  );
}
