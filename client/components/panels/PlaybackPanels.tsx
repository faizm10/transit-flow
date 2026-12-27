"use client";
import { useSyncExternalStore } from "react";
import SimulationHUD from "./SimulationHUD";
import VehicleInfoPopup from "@/components/overlays/VehicleInfoPopup";
import type { useSimulation } from "@/hooks/useSimulation";
import type { CustomRoute } from "@/lib/gtfs";

export default function PlaybackPanels({
  sim,
  customRoutes,
  selectedVehicleTripId,
  setSelectedVehicleTripId,
  openRouteTest,
}: {
  sim: ReturnType<typeof useSimulation>;
  customRoutes: CustomRoute[];
  selectedVehicleTripId: string | null;
  setSelectedVehicleTripId: (id: string | null) => void;
  openRouteTest: (id: string) => void;
}) {
  const currentTime = useSyncExternalStore(
    sim.clock.subscribe,
    sim.clock.snapshot,
    sim.clock.snapshot,
  );
  return (
    <>
      {" "}
      {/* ── Vehicle info popup ──────────────────────────────────────────── */}
      {selectedVehicleTripId &&
        (() => {
          const trip = sim.getTripById(selectedVehicleTripId);
          if (!trip) return null;
          return (
            <VehicleInfoPopup
              trip={trip}
              currentTime={currentTime}
              serviceDate={sim.date}
              onClose={() => setSelectedVehicleTripId(null)}
            />
          );
        })()}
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
      />
    </>
  );
}
