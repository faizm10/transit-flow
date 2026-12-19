"use client";

import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { FlaskConical, Map as MapIcon, Pencil, Share2, Train, Users } from "lucide-react";
import { AnimatedThemeToggler } from "@/components/ui/animated-theme-toggler";
import BugReportButton from "@/components/BugReportButton";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import type { CustomRoute } from "@/lib/gtfs";

/** The four steps of the main flow. Share is an action, not a panel. */
export type MapStep = "explore" | "design" | "test";

const STEPS: { step: MapStep; label: string; hint: string; icon: typeof MapIcon }[] = [
  { step: "explore", label: "Explore", hint: "Browse GO lines and timetables", icon: MapIcon },
  { step: "design", label: "Design", hint: "Extend a line or draw a new route", icon: Pencil },
  { step: "test", label: "Test", hint: "Try journeys, network impact and simulation", icon: FlaskConical },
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
          className={isMobile ? "min-h-14 min-w-0 flex-1" : undefined}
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

function HomeButton() {
  return (
    <Button href="/" label="TransitFlow home" variant="ghost" size="sm" icon={<Train aria-hidden />}>
      TransitFlow
    </Button>
  );
}

/**
 * Explore → Design → Test → Share. On phones the steps move to a bottom
 * bar so they stay reachable while leaving the map visible.
 */
export default function MapNav({ active, onStep, customRoutes, onShare }: MapNavProps) {
  return (
    <>
      <nav aria-label="TransitFlow steps" className="absolute left-1/2 top-4 z-30 hidden -translate-x-1/2 md:block">
        <Card padding={1} className="flex items-center gap-1 whitespace-nowrap shadow-md">
          <HomeButton />
          <span className="mx-0.5 h-5 w-px bg-border" aria-hidden />
          {STEPS.map(({ step, label, hint, icon: Icon }) => (
            <Button
              key={step}
              label={label}
              tooltip={hint}
              icon={<Icon aria-hidden />}
              variant={active === step ? "primary" : "ghost"}
              size="sm"
              aria-current={active === step ? "step" : undefined}
              onClick={() => onStep(step)}
            />
          ))}
          <ShareMenu customRoutes={customRoutes} onShare={onShare} onStep={onStep} side="bottom" />
          <span className="mx-0.5 h-5 w-px bg-border" aria-hidden />
          <AnimatedThemeToggler />
          <BugReportButton variant="icon" />
        </Card>
      </nav>

      <div className="absolute left-2 top-2 z-30 md:hidden">
        <Card padding={0.5} className="flex items-center gap-0.5 shadow-md">
          <HomeButton />
          <AnimatedThemeToggler />
          <BugReportButton variant="icon" />
        </Card>
      </div>

      <nav
        aria-label="TransitFlow steps"
        className="absolute inset-x-0 bottom-0 z-40 flex border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {STEPS.map(({ step, label, icon }) => (
          <Button
            key={step}
            label={label}
            variant={active === step ? "secondary" : "ghost"}
            aria-current={active === step ? "step" : undefined}
            onClick={() => onStep(step)}
            className="min-h-14 min-w-0 flex-1"
          >
            <MobileStepLabel label={label} icon={icon} />
          </Button>
        ))}
        <ShareMenu customRoutes={customRoutes} onShare={onShare} onStep={onStep} side="top" />
      </nav>
    </>
  );
}

/** Height reserved for the mobile bottom tab bar (keep in sync with the nav above). */
export const MOBILE_NAV_OFFSET = "max-md:bottom-[calc(3.75rem+env(safe-area-inset-bottom))]";
