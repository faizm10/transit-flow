"use client";
import { useSyncExternalStore } from "react";
import SimulationHUD from "./SimulationHUD";
import { Dispatch } from "./Dispatch";
import { Conditions } from "../overlays/Conditions";
import type { Map as MapboxMap } from "mapbox-gl";
import type { useSimulation } from "@/hooks/useSimulation";
import type { CustomRoute } from "@/lib/gtfs";

export default function PlaybackPanels({
  sim,
  map,
  customRoutes,
  selectedVehicleTripId,
  setSelectedVehicleTripId,
  openRouteTest,
}: {
  map: MapboxMap | null;
  sim: ReturnType<typeof useSimulation>;
  customRoutes: CustomRoute[];
  selectedVehicleTripId: string | null;
  setSelectedVehicleTripId: (id: string | null) => void;
  openRouteTest: (id: string) => void;
}) {
  const { time: currentTime } = useSyncExternalStore(
    sim.clock.subscribe,
    sim.clock.snapshot,
    sim.clock.snapshot,
  );
  return (
    <>
      {!!sim.trips.length && (
        <Conditions
          time={currentTime}
          events={sim.clock.engine.incidents.filter(
            (e) => currentTime >= e.start && currentTime < e.start + e.duration,
          )}
        />
      )}
      <SimulationHUD
        trips={sim.trips}
        live={sim.live}
        setLive={sim.setLive}
        results={sim.clock.engine.results()}
        currentTime={currentTime}
        startTime={sim.startTime}
        endTime={sim.endTime}
        playing={sim.playing}
        speed={sim.speed}
        loading={sim.loading}
        hasEverLoaded={sim.hasEverLoaded}
        error={sim.error}
        selectedRoutes={sim.selectedRoutes}
        customRoutes={customRoutes}
        date={sim.date}
        startHour={sim.startHour}
        placement="dock"
        onTogglePlay={sim.togglePlay}
        onScrub={sim.setCurrentTime}
        onCycleSpeed={sim.cycleSpeed}
        onLoadSimulation={sim.loadSimulation}
        onRoutesChange={sim.setSelectedRoutes}
        onDateChange={sim.setDate}
        onStartHourChange={sim.setStartHour}
        onClear={sim.clearSimulation}
        onTestRoute={openRouteTest}
      >
        <Dispatch
          sim={sim}
          map={map}
          time={currentTime}
          selected={selectedVehicleTripId}
          select={setSelectedVehicleTripId}
        />
      </SimulationHUD>
    </>
  );
}
