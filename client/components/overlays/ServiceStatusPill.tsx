"use client";

import { AlertTriangle, ChevronRight } from "lucide-react";
import { Card } from "@astryxdesign/core/Card";
import { List, ListItem } from "@astryxdesign/core/List";
import { StatusDot, type StatusDotVariant } from "@astryxdesign/core/StatusDot";

import type { ServiceUpdatesResult } from "@/lib/serviceUpdates";
import { Switch } from "@astryxdesign/core/Switch";

type Tone = "clear" | "alert" | "unknown";

interface Status {
  tone: Tone;
  label: string;
  detail: string;
}

/**
 * Reads the same feed as /service-updates and states only what that feed can
 * support.
 *
 * The distinction that matters is between "nothing is wrong" and "we cannot
 * tell". Only the Metrolinx API is authoritative enough to claim all-clear:
 * the gotransit.com scrape is a best-effort fallback whose selectors drift
 * with the site, so zero alerts from it means the scrape found nothing, which
 * is not the same as nothing being wrong. Saying "All clear" on that basis
 * would be the kind of green light people plan journeys around.
 */
function toStatus(data: ServiceUpdatesResult | null): Status {
  if (!data || data.source === "error") {
    return {
      tone: "unknown",
      label: "Status unavailable",
      detail: "Could not reach GO service updates",
    };
  }

  const count = data.alerts.length;
  if (count > 0) {
    const disrupting = data.alerts.filter(
      (a) => a.type === "delay" || a.type === "cancellation"
    ).length;
    return {
      tone: "alert",
      label: count === 1 ? "1 service alert" : `${count} service alerts`,
      detail:
        disrupting > 0
          ? `${disrupting} affecting service`
          : "No delays or cancellations reported",
    };
  }

  if (data.source === "metrolinx-api") {
    return {
      tone: "clear",
      label: "All clear",
      detail: "No active GO service alerts",
    };
  }

  return {
    tone: "unknown",
    label: "Service updates",
    detail: "Live alerts unavailable — showing scraped data",
  };
}

const STATUS_VARIANTS: Record<Tone, StatusDotVariant> = {
  clear: "success",
  alert: "warning",
  unknown: "neutral",
};

interface ServiceStatusPillProps {
  data: ServiceUpdatesResult | null;
  /** Parent's fetch state — nothing renders until the first response lands. */
  loaded: boolean;
  /** Show the "Show on map" toggle row (true when rail lines actually have alerts). */
  canToggle: boolean;
  showOnMap: boolean;
  onShowOnMapChange: (next: boolean) => void;
  /** Extra classes, e.g. to hide the card on mobile while a panel is open. */
  className?: string;
}

/**
 * One floating card, top-right of the map: the live service-status line (links
 * to /service-updates) and, when rail lines have alerts, a switch that overlays
 * them on the map.
 */
export default function ServiceStatusPill({
  data,
  loaded,
  canToggle,
  showOnMap,
  onShowOnMapChange,
  className,
}: ServiceStatusPillProps) {
  // Nothing until the first response: a card that flips from "All clear" to
  // "2 alerts" a second after load is worse than one that arrives once.
  if (!loaded) return null;

  const { tone, label, detail } = toStatus(data);

  return (
    <Card
      padding={0}
      className={`absolute right-4 top-20 z-20 w-64 overflow-hidden shadow-md max-md:right-2 max-md:top-2 max-md:w-auto max-md:max-w-[calc(100vw-14rem)] ${className ?? ""}`}
    >
      <List aria-label="GO service" density="compact">
        <ListItem
          href="/service-updates"
          label={label}
          startContent={<StatusDot label={label} variant={STATUS_VARIANTS[tone]} aria-hidden />}
          endContent={<ChevronRight className="size-4 shrink-0" aria-hidden />}
          description={<span className="max-md:sr-only">{detail}</span>}
        />
      </List>
      {canToggle && (
        <div className="border-t border-border px-3 py-2 max-md:hidden">
          <Switch
            value={showOnMap}
            onChange={onShowOnMapChange}
            label="Show on map"
            labelIcon={<AlertTriangle aria-hidden />}
            labelPosition="start"
            labelSpacing="spread"
            width="100%"
            size="sm"
          />
        </div>
      )}
    </Card>
  );
}
