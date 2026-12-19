"use client";

import { useState } from "react";
import { CalendarClock, ChevronRight, FlaskConical, Network, Pencil, PlayCircle, Route as RouteIcon } from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { List, ListItem } from "@astryxdesign/core/List";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import type { CustomRoute } from "@/lib/gtfs";

interface TestPanelProps {
  customRoutes: CustomRoute[];
  onTestJourney: (routeId: string) => void;
  onCheckImpact: (routeId: string) => void;
  /** Open the simulator, with this route preselected when given. */
  onSimulate: (routeId: string | null) => void;
  onEditTimetable: () => void;
  onDesign: () => void;
}

function ActionRow({
  icon: Icon,
  title,
  detail,
  onClick,
}: {
  icon: typeof RouteIcon;
  title: string;
  detail: string;
  onClick: () => void;
}) {
  return (
    <ListItem
      label={title}
      description={detail}
      onClick={onClick}
      startContent={<Icon className="size-4" aria-hidden />}
      endContent={<ChevronRight className="size-4" aria-hidden />}
    />
  );
}

/**
 * Step 3 of the flow: pick one of your routes, then test it. Journey tests,
 * the network impact report and the simulator all start here.
 */
export default function TestPanel({
  customRoutes,
  onTestJourney,
  onCheckImpact,
  onSimulate,
  onEditTimetable,
  onDesign,
}: TestPanelProps) {
  const [pickedId, setPickedId] = useState<string | null>(null);
  // Default to the newest route; fall back if the picked one was deleted.
  const selected =
    customRoutes.find((r) => r.id === pickedId) ?? customRoutes[customRoutes.length - 1] ?? null;

  return (
    <div className="flex min-h-0 flex-col">
      <div className="border-b border-[var(--landing-border)] px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--landing-ink)]">
          <FlaskConical className="h-4 w-4 text-[var(--landing-accent)]" aria-hidden /> Test your route
        </h2>
        <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--landing-muted)]">
          See whether a design helps real trips before you share it.
        </p>
      </div>

      {customRoutes.length === 0 ? (
        <div className="space-y-3 px-4 py-5 text-center">
          <p className="text-xs leading-relaxed text-[var(--landing-muted)]">
            You haven&apos;t designed a route yet. Design one first, then come back to test it.
          </p>
          <Button label="Design a route" variant="primary" size="sm" onClick={onDesign} icon={<Pencil aria-hidden />} width="100%" />
          <Button label="Simulate GO service" variant="ghost" size="sm" onClick={() => onSimulate(null)} icon={<PlayCircle aria-hidden />} />
        </div>
      ) : (
        <div className="min-h-0 space-y-3 overflow-y-auto px-3 py-3">
          {selected && (
            <RadioList label="Route to test" value={selected.id} onChange={setPickedId} width="100%" size="sm">
              {customRoutes.map((route) => (
                <RadioListItem
                  key={route.id}
                  value={route.id}
                  label={route.name || "Custom route"}
                  description={`${route.stops.length} stops`}
                  startContent={
                    <span aria-hidden className="grid size-6 place-items-center rounded-sm text-[10px] font-semibold text-white" style={{ backgroundColor: route.color }}>
                      {route.type === "train" ? "R" : "B"}
                    </span>
                  }
                />
              ))}
            </RadioList>
          )}

          {selected && (
            <Card padding={0}>
              <List aria-label="Test actions" density="compact" hasDividers>
                <ActionRow
                  icon={RouteIcon}
                  title="Try a journey"
                  detail="Compare one trip, or a range of times, with and without it."
                  onClick={() => onTestJourney(selected.id)}
                />
                <ActionRow
                  icon={Network}
                  title="Check network impact"
                  detail="Station-to-station journeys across GO, with and without it."
                  onClick={() => onCheckImpact(selected.id)}
                />
                <ActionRow
                  icon={PlayCircle}
                  title="Simulate service"
                  detail="Watch its vehicles run alongside GO on the map."
                  onClick={() => onSimulate(selected.id)}
                />
              </List>
            </Card>
          )}

          <Collapsible trigger="More options" defaultIsOpen={false}>
            <List aria-label="Other test actions" density="compact">
              <ActionRow
                icon={CalendarClock}
                title="Edit timetables"
                detail="Change frequency or departure times, or view GO timetables."
                onClick={onEditTimetable}
              />
            </List>
          </Collapsible>
        </div>
      )}
    </div>
  );
}
