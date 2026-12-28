"use client";

import { Button } from "@astryxdesign/core/Button";
import Link from "next/link";
import { FlaskConical, Gamepad2, Map as MapIcon, Pencil, Share2, TrainFront, Users } from "lucide-react";
import { AnimatedThemeToggler } from "@/components/ui/animated-theme-toggler";
import BugReportButton from "@/components/BugReportButton";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import type { CustomRoute } from "@/lib/gtfs";

/** The tabs of the map page. Share is an action, not a tab. */
export type MapStep = "explore" | "design" | "test" | "career";

const STEPS: { step: MapStep; label: string; hint: string; icon: typeof MapIcon }[] = [
  { step: "explore", label: "Explore", hint: "Browse GO lines and timetables", icon: MapIcon },
  { step: "design", label: "Design", hint: "Extend a line or draw a new route", icon: Pencil },
  { step: "test", label: "Test", hint: "Try journeys, network impact and simulation", icon: FlaskConical },
  { step: "career", label: "Career", hint: "Run your own lines on a budget", icon: Gamepad2 },
];

interface MapNavProps {
  active: MapStep | null;
  onStep: (step: MapStep) => void;
  customRoutes: CustomRoute[];
  onShare: (route: CustomRoute) => void;
}

function ShareMenu({
  customRoutes,
  onShare,
  onStep,
  side,
}: Pick<MapNavProps, "customRoutes" | "onShare" | "onStep"> & { side: "top" | "bottom" }) {
  const isMobile = side === "top";
  return (
    <DropdownMenu
      renderTrigger={(triggerProps) => (
        <Button
          {...triggerProps}
          label="Share a route"
          variant="ghost"
          size="sm"
          icon={!isMobile && <Share2 aria-hidden />}
          className={isMobile ? "h-auto min-w-0 flex-1" : undefined}
        >
          {isMobile ? <MobileStepLabel label="Share" icon={Share2} /> : "Share"}
        </Button>
      )}
      presentation="popover"
      placement={side === "top" ? "above" : "below"}
      alignment="end"
      menuWidth={240}
      header={(
        <p className="px-3 py-2 text-xs text-muted-foreground">
          {customRoutes.length === 0 ? "Nothing to share yet. Design a route first." : "Share to the community"}
        </p>
      )}
      items={[
        ...(customRoutes.length === 0 ? [
          { label: "Design a route", icon: <Pencil aria-hidden />, onClick: () => onStep("design") },
        ] : customRoutes.map((route) => ({
          id: route.id,
          label: route.name || "Custom route",
          icon: (
            <span aria-hidden className="flex size-5 items-center justify-center rounded text-[9px] font-bold text-white"
              style={{ backgroundColor: route.color }}>
              {route.type === "train" ? "R" : "B"}
            </span>
          ),
          onClick: () => onShare(route),
        }))),
        { type: "divider" },
        { label: "Browse community designs", icon: <Users aria-hidden />, href: "/community" },
      ]}
    />
  );
}

function MobileStepLabel({ label, icon: Icon }: { label: string; icon: typeof MapIcon }) {
  return (
    <span className="flex flex-col items-center gap-0.5 text-xs">
      <Icon className="size-5" aria-hidden />
      {label}
    </span>
  );
}

/** Shared by every mode, so switching tabs never moves the header. */
export function MapHeader({ active, onStep, customRoutes, onShare }: MapNavProps) {
  return (
    <header className="mast">
      <Link className="brand" href="/" aria-label="TransitFlow home">
        <TrainFront size={21} aria-hidden />
        TransitFlow
      </Link>
      <nav aria-label="TransitFlow steps" className="map-tabs">
        {STEPS.map(({ step, label, hint, icon: Icon }) => (
          <button
            key={step}
            type="button"
            title={hint}
            aria-current={active === step ? "step" : undefined}
            onClick={() => onStep(step)}
          >
            <Icon size={16} aria-hidden />
            {label}
          </button>
        ))}
        <ShareMenu customRoutes={customRoutes} onShare={onShare} onStep={onStep} side="bottom" />
      </nav>
      <div className="mast-tools">
        <AnimatedThemeToggler />
        <BugReportButton variant="icon" />
      </div>
    </header>
  );
}

/** On phones the same tabs sit at the bottom, within thumb reach. */
export function MapTabBar({ active, onStep, customRoutes, onShare }: MapNavProps) {
  return (
    <nav aria-label="TransitFlow steps" className="map-tabbar">
      {STEPS.map(({ step, label, icon }) => (
        <button
          key={step}
          type="button"
          aria-current={active === step ? "step" : undefined}
          onClick={() => onStep(step)}
        >
          <MobileStepLabel label={label} icon={icon} />
        </button>
      ))}
      <ShareMenu customRoutes={customRoutes} onShare={onShare} onStep={onStep} side="top" />
    </nav>
  );
}
