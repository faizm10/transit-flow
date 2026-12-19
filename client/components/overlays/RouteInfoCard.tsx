"use client";

import { X, Train, Bus, ArrowRight, MapPin, Trash2, Share2 } from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { IconButton } from "@astryxdesign/core/IconButton";
import { colorForRoute, GO_RAIL_LINES } from "@/lib/routeColors";

interface RouteInfoCardProps {
  shortName: string;
  variantId: string;
  variantLabel?: string;
  fromStop?: string;
  toStop?: string;
  tripCount?: number;
  color?: string;
  routeType?: "bus" | "train";
  title?: string;
  actionLabel?: string;
  deleteLabel?: string;
  placement?: "bottom-center" | "top-left";
  onDelete?: () => void;
  onShare?: () => void;
  onClose: () => void;
  onExplore: () => void;
}

export default function RouteInfoCard({
  shortName,
  variantId,
  variantLabel,
  fromStop,
  toStop,
  tripCount,
  color: colorOverride,
  routeType,
  title,
  actionLabel = "Explore this route",
  deleteLabel = "Delete route",
  placement = "bottom-center",
  onDelete,
  onShare,
  onClose,
  onExplore,
}: RouteInfoCardProps) {
  const lineInfo = GO_RAIL_LINES[shortName];
  const isRail = routeType ? routeType === "train" : !!lineInfo;
  const color = colorOverride ?? lineInfo?.color ?? colorForRoute(shortName);
  const displayName = title ?? lineInfo?.name ?? (variantLabel || `Route ${shortName}`);
  const shellClass = placement === "top-left"
    ? "absolute left-4 top-20 z-30 w-[min(340px,calc(100vw-32px))] pointer-events-auto animate-in fade-in slide-in-from-left-3 duration-200 max-md:left-2 max-md:top-14"
    : "absolute bottom-8 left-1/2 -translate-x-1/2 z-30 w-[min(360px,calc(100vw-32px))] pointer-events-auto animate-in fade-in slide-in-from-bottom-3 duration-200 max-md:bottom-[calc(3.75rem+env(safe-area-inset-bottom)+0.5rem)]";

  return (
    <div className={shellClass}>
      <Card padding={0} className="overflow-hidden shadow-md">
        {/* Color header strip — the route's own identity colour */}
        <div className="h-1 w-full" style={{ backgroundColor: color }} />

        <div className="p-4">
          {/* Header row */}
          <div className="flex items-start justify-between mb-3">
            <div className="flex items-center gap-2.5">
              <div
                className="w-10 h-10 flex items-center justify-center text-white flex-shrink-0"
                style={{ backgroundColor: color }}
              >
                {isRail ? <Train className="w-4.5 h-4.5" /> : <Bus className="w-4.5 h-4.5" />}
              </div>
              <div>
                <p className="font-[family-name:var(--font-hanken)] font-medium text-[var(--landing-ink)] leading-tight">
                  {displayName}
                </p>
                {variantLabel && variantLabel !== displayName && (
                  <p className="text-xs text-[var(--landing-faint)] mt-0.5 truncate max-w-48">
                    {variantLabel}
                  </p>
                )}
              </div>
            </div>
            <IconButton label="Close route details" icon={<X aria-hidden />} variant="ghost" size="sm" onClick={onClose} />
          </div>

          {/* From → To */}
          {(fromStop || toStop) && (
            <div className="flex items-center gap-1.5 text-sm text-[var(--landing-muted)] mb-3 bg-[var(--landing-wash)] px-3 py-2">
              <MapPin className="w-3.5 h-3.5 flex-shrink-0 text-[var(--landing-faint)]" />
              <span className="truncate">{fromStop ?? "—"}</span>
              <ArrowRight className="w-3 h-3 flex-shrink-0 text-[var(--landing-faint)]" />
              <span className="truncate">{toStop ?? "—"}</span>
            </div>
          )}

          {/* Trip count */}
          {tripCount !== undefined && (
            <p className="font-[family-name:var(--landing-mono)] text-[0.6875rem] uppercase tracking-[0.05em] text-[var(--landing-faint)] mb-3">
              {tripCount.toLocaleString()} trips/week
            </p>
          )}

          <div className="grid gap-2">
            <Button label={actionLabel} variant="primary" endContent={<ArrowRight aria-hidden />} onClick={onExplore} />
            {onShare && <Button label="Share to community" variant="secondary" icon={<Share2 aria-hidden />} onClick={onShare} />}
            {onDelete && <Button label={deleteLabel} variant="destructive" icon={<Trash2 aria-hidden />} onClick={onDelete} />}
          </div>
        </div>
      </Card>
    </div>
  );
}
