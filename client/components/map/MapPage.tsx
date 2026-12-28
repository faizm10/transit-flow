"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@astryxdesign/core/Button";
import ShareModal from "@/components/community/ShareModal";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useRoutes } from "@/hooks/useRoutes";
import type { CustomRoute } from "@/lib/gtfs";
import { MAP_LINKS } from "@/lib/mapLinks";
import { MapHeader, MapTabBar, type MapStep } from "./MapNav";
import { ShellContext } from "./shellContext";
import "./shell.css";

const loading = () => (
  <p role="status" className="mode-loading">
    Loading…
  </p>
);
const Sandbox = dynamic(() => import("./Sandbox"), { loading });
const CareerGame = dynamic(() => import("@/components/game/CareerGame"), {
  loading,
});

const modeIn = (query: string) => new URLSearchParams(query).get("mode");
const pathFor = (query: string) => (query ? `/map?${query}` : "/map");

/** Which tab a mode belongs to. */
function stepFor(mode: string | null): MapStep | null {
  if (mode === "browse" || mode === "schedule") return "explore";
  if (mode === "build") return "design";
  if (mode === "test" || mode === "simulate") return "test";
  return mode === "career" ? "career" : null;
}

const links: Record<MapStep, string> = {
  explore: MAP_LINKS.exploreNetwork,
  design: MAP_LINKS.designFresh,
  test: MAP_LINKS.test,
  career: MAP_LINKS.career,
};

/**
 * The sandbox and career mode share this page. The URL picks the mode, and the
 * header stays put while the panel and map below it change.
 */
export default function MapPage() {
  const router = useRouter();
  const requested = useSearchParams().toString();
  // `shown` trails the URL while we ask about unsaved work in Design.
  const [shown, setShown] = useState(requested);
  const [unsaved, setUnsaved] = useState<string[]>([]);
  const [leaving, setLeaving] = useState(false);
  const [exit, setExit] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const blocked =
    unsaved.length > 0 &&
    !leaving &&
    modeIn(shown) === "build" &&
    modeIn(requested) !== "build";
  if (!blocked && shown !== requested) {
    setShown(requested);
    if (modeIn(shown) !== modeIn(requested)) setCollapsed(false);
    if (leaving) setLeaving(false);
  }

  const mode = modeIn(shown);
  const active = stepFor(mode);
  const { routes, saveRoute, deleteRoute } = useRoutes();
  const [shareTarget, setShareTarget] = useState<CustomRoute | null>(null);
  /** Set when the panel is closed on purpose, so bare /map stays closed. */
  const panelClosed = useRef(false);

  const report = useCallback((source: string, value: boolean) => {
    setUnsaved((all) =>
      all.includes(source) === value
        ? all
        : value
          ? [...all, source]
          : all.filter((s) => s !== source),
    );
  }, []);
  const allowLeave = useCallback(() => setLeaving(true), []);
  const shell = useMemo(
    () => ({ report, allowLeave, collapsed, setCollapsed }),
    [report, allowLeave, collapsed],
  );

  const hasUnsaved = unsaved.length > 0;
  useEffect(() => {
    if (!hasUnsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasUnsaved]);

  useEffect(() => {
    if (mode !== "career") return;
    const before = document.title;
    document.title = "Career mode — TransitFlow";
    return () => {
      document.title = before;
    };
  }, [mode]);

  function go(step: MapStep) {
    if (active === "design" && step !== active && hasUnsaved)
      setExit(links[step]);
    else if (step !== active) router.push(links[step]);
    else if (collapsed) setCollapsed(false);
    else if (step !== "career") {
      panelClosed.current = true;
      router.replace("/map");
    }
  }

  // Links to other pages would drop unsaved work too.
  function guardLinks(event: MouseEvent) {
    if (!hasUnsaved || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const link = (event.target as Element).closest?.("a[href]");
    if (!(link instanceof HTMLAnchorElement) || link.target === "_blank")
      return;
    if (link.origin !== location.origin) return;
    event.preventDefault();
    event.stopPropagation();
    setExit(link.pathname + link.search);
  }

  function keep() {
    if (exit) setExit(null);
    else router.push(pathFor(shown));
  }
  function discard() {
    setLeaving(true);
    if (exit) {
      setExit(null);
      router.push(exit);
    }
  }

  const nav = {
    active,
    onStep: go,
    customRoutes: routes,
    onShare: setShareTarget,
  };
  return (
    <ShellContext.Provider value={shell}>
      <main
        className={`one-map marketing-shell${collapsed ? " panel-hidden" : ""}`}
        onClickCapture={guardLinks}
      >
        <MapHeader {...nav} />
        {mode === "career" ? (
          <CareerGame />
        ) : (
          <Sandbox
            query={shown}
            routes={routes}
            saveRoute={saveRoute}
            deleteRoute={deleteRoute}
            onShare={setShareTarget}
            panelClosed={panelClosed}
          />
        )}
        <MapTabBar {...nav} />
        <ShareModal route={shareTarget} onClose={() => setShareTarget(null)} />
        <Dialog
          open={blocked || exit !== null}
          onOpenChange={(open) => {
            if (!open) keep();
          }}
        >
          <DialogContent className="p-5" showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>Discard unsaved changes?</DialogTitle>
              <DialogDescription>
                Your route design hasn’t been saved.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-5 flex justify-end gap-2">
              <Button label="Discard" variant="secondary" onClick={discard} />
              <Button label="Keep editing" variant="primary" onClick={keep} />
            </div>
          </DialogContent>
        </Dialog>
      </main>
    </ShellContext.Provider>
  );
}
