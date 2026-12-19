"use client";

import { X, Train, Bus, MapPin, Clock } from "lucide-react";
import { Card } from "@astryxdesign/core/Card";
import { IconButton } from "@astryxdesign/core/IconButton";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { SimTrip } from "@/lib/simulation";
import { formatSimTime, formatSimDate } from "@/lib/simulation";
import { GO_RAIL_LINES } from "@/lib/routeColors";

interface VehicleInfoPopupProps {
  trip: SimTrip;
  currentTime: number;
  /** Simulation service date as "YYYY-MM-DD". */
  serviceDate?: string;
  onClose: () => void;
}

function secsToMinLabel(s: number): string {
  if (s < 60) return "< 1 min";
  return `${Math.round(s / 60)} min`;
}

export default function VehicleInfoPopup({
  trip,
  currentTime,
  serviceDate,
  onClose,
}: VehicleInfoPopupProps) {
  const lineInfo = GO_RAIL_LINES[trip.route_short_name];
  const color = trip.color;
  const isRail = trip.route_type === 2;

  // Find next upcoming stop
  const nextStop = trip.stops.find((s) => s.t > currentTime);

  // Overall trip progress
  const tripDur = trip.arriveSec - trip.departSec;
  const progress = tripDur > 0
    ? Math.max(0, Math.min(1, (currentTime - trip.departSec) / tripDur))
    : 0;

  // Time to destination
  const secsToDestination = Math.max(0, trip.arriveSec - currentTime);

  return (
    // top-20 = below nav bar; bottom-[88px] = above the simulation HUD (never overlap)
    <div className="absolute top-20 bottom-[88px] right-4 z-30 w-72 flex flex-col justify-start animate-in fade-in slide-in-from-right-3 duration-200 max-md:inset-x-2 max-md:top-14 max-md:bottom-auto max-md:w-auto">
      <Card padding={0} className="flex min-h-0 flex-col overflow-hidden shadow-md">
        {/* Color header */}
        <div className="h-1.5 w-full" style={{ backgroundColor: color }} />

        <div className="p-4 overflow-y-auto flex-1">
          {/* Header */}
          <div className="flex items-start justify-between mb-3">
            <div className="flex items-center gap-2.5">
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center text-white flex-shrink-0"
                style={{ backgroundColor: color }}
              >
                {isRail ? <Train className="w-5 h-5" /> : <Bus className="w-5 h-5" />}
              </div>
              <div>
                <p className="font-semibold text-[var(--landing-ink)] text-sm leading-tight">
                  {lineInfo?.name ?? `Route ${trip.route_short_name}`}
                </p>
                <p className="text-xs text-[var(--landing-faint)] mt-0.5 flex items-center gap-1">
                  <StatusDot label="In service" variant="success" aria-hidden />
                  In service{serviceDate ? ` · ${formatSimDate(serviceDate)}` : ""}
                </p>
              </div>
            </div>
            <IconButton label="Close vehicle details" icon={<X aria-hidden />} variant="ghost" size="sm" onClick={onClose} />
          </div>

          {/* Destination */}
          <div className="flex items-center gap-2 bg-[var(--landing-wash)] rounded-xl px-3 py-2.5 mb-3">
            <MapPin className="w-3.5 h-3.5 text-[var(--landing-faint)] flex-shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-[10px] text-[var(--landing-faint)] uppercase tracking-wide font-medium">Towards</p>
              <p className="text-sm font-semibold text-[var(--landing-ink)] truncate">{trip.end_stop_name}</p>
            </div>
          </div>

          {/* Trip progress bar */}
          <div className="mb-3">
            <ProgressBar value={progress * 100} label="Trip progress" isLabelHidden />
            <div className="flex justify-between mt-1.5 text-[10px] text-[var(--landing-faint)]">
              <span>{trip.start_stop_name}</span>
              <span>{trip.end_stop_name}</span>
            </div>
          </div>

          {/* Timing grid */}
          <div className="grid grid-cols-2 gap-2 mb-3">
            <div className="bg-[var(--landing-wash)] rounded-xl px-3 py-2">
              <p className="text-[10px] text-[var(--landing-faint)] uppercase tracking-wide font-medium mb-0.5">Departed</p>
              <p className="text-sm font-semibold text-[var(--landing-ink)] tabular-nums">{trip.start_time}</p>
            </div>
            <div className="bg-[var(--landing-wash)] rounded-xl px-3 py-2">
              <p className="text-[10px] text-[var(--landing-faint)] uppercase tracking-wide font-medium mb-0.5">Arrives</p>
              <p className="text-sm font-semibold text-[var(--landing-ink)] tabular-nums">{trip.end_time}</p>
            </div>
          </div>

          {/* Next stop */}
          {nextStop && (
            <div
              className="rounded-xl px-3 py-2.5 flex items-center gap-2.5"
              style={{ backgroundColor: color + "15" }}
            >
              <Clock className="w-3.5 h-3.5 flex-shrink-0" style={{ color }} />
              <div className="flex-1 min-w-0">
                <p className="text-[10px] font-medium uppercase tracking-wide" style={{ color }}>
                  Next stop
                </p>
                <p className="text-sm font-semibold text-[var(--landing-ink)] truncate">
                  {nextStop.stop_name ?? "—"}
                </p>
              </div>
              <div className="text-right flex-shrink-0">
                <p className="text-xs font-semibold tabular-nums" style={{ color }}>
                  {secsToMinLabel(nextStop.t - currentTime)}
                </p>
                <p className="text-[10px] text-[var(--landing-faint)] tabular-nums">{formatSimTime(nextStop.t)}</p>
              </div>
            </div>
          )}

          {/* ETA to destination */}
          {secsToDestination > 0 && (
            <p className="text-center text-xs text-[var(--landing-faint)] mt-2.5">
              <span className="font-medium text-[var(--landing-muted)]">{secsToMinLabel(secsToDestination)}</span>
              {" "}to destination · arrives {trip.end_time}
            </p>
          )}
        </div>
      </Card>
    </div>
  );
}
