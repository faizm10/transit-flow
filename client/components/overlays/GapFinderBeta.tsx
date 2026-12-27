"use client";

import { useCallback, useEffect, useState, type RefObject } from "react";
import Link from "next/link";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Sparkles, X, ArrowRight } from "lucide-react";
import type { MapHandle } from "@/components/Map";
import { gapPath, fetchNetworkGaps, type NetworkGap } from "@/lib/networkGaps";

const CORRIDOR_COLOR = "#f59e0b"; // amber — the on-map corridor highlight

const millions = (cost: number) => "$" + (cost / 1e6).toFixed(1) + "M";

interface GapFinderBetaProps {
  mapRef: RefObject<MapHandle | null>;
  mapLoaded: boolean;
  /** Hand off to the route builder with this corridor as the starting point. */
  onDesignRoute: (gap: NetworkGap) => void;
  /** Fires when the panel opens/closes so the page can clear other panels. */
  onOpenChange?: (open: boolean) => void;
  /** Hidden while the user is drawing so it doesn't fight the draw guide. */
  hidden?: boolean;
}

export default function GapFinderBeta({
  mapRef,
  mapLoaded,
  onDesignRoute,
  onOpenChange,
  hidden,
}: GapFinderBetaProps) {
  const [open, setOpen] = useState(false);
  const [gaps, setGaps] = useState<NetworkGap[] | null>(null);
  const [error, setError] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!open || gaps || error) return;
    const ctrl = new AbortController();
    fetchNetworkGaps(ctrl.signal)
      .then((f) => setGaps(f.gaps))
      .catch(() => {
        if (!ctrl.signal.aborted) setError(true);
      });
    return () => ctrl.abort();
  }, [open, gaps, error]);

  const drawCorridor = useCallback(
    (gap: NetworkGap) => {
      const map = mapRef.current;
      if (!map) return;
      map.showPreviewRoute(gapPath(gap), CORRIDOR_COLOR);
      const lons = gap.stops.map(stop => stop.lon);
      const lats = gap.stops.map(stop => stop.lat);
      map.getMap()?.fitBounds(
        [
          [Math.min(...lons), Math.min(...lats)],
          [Math.max(...lons), Math.max(...lats)],
        ],
        { padding: window.innerWidth < 768 ? { top: 50, bottom: window.innerHeight * .65, left: 40, right: 40 } : { top: 80, bottom: 80, left: 370, right: 80 }, maxZoom: 11, duration: 600 }
      );
    },
    [mapRef]
  );

  const clearCorridor = useCallback(() => {
    mapRef.current?.clearPreviewRoute();
    setSelectedId(null);
  }, [mapRef]);

  const selectGap = useCallback(
    (gap: NetworkGap) => {
      if (selectedId === gap.id) {
        clearCorridor();
        return;
      }
      setSelectedId(gap.id);
      drawCorridor(gap);
    },
    [selectedId, clearCorridor, drawCorridor]
  );

  const openPanel = useCallback(() => {
    setOpen(true);
    onOpenChange?.(true);
  }, [onOpenChange]);

  const handleDesign = useCallback(
    (gap: NetworkGap) => {
      onDesignRoute(gap);
      setOpen(false);
      onOpenChange?.(false);
      // The page replaces this straight corridor with a road route.
    },
    [onDesignRoute, onOpenChange]
  );

  const closePanel = useCallback(() => {
    setOpen(false);
    onOpenChange?.(false);
    clearCorridor();
  }, [onOpenChange, clearCorridor]);

  if (!mapLoaded || hidden) return null;

  if (!open) {
    return (
      <div className="pointer-events-auto absolute left-4 top-4 z-30 max-md:left-2 max-md:top-14">
        <Card padding={0.5} className="shadow-md">
          <Button
            label="Gap Finder Beta"
            variant="ghost"
            size="sm"
            tooltip="Gap Finder"
            icon={<Sparkles className="text-[var(--landing-amber)]" aria-hidden />}
            onClick={openPanel}
            className="max-lg:px-2"
          >
            <span className="inline-flex items-center gap-2 md:max-[880px]:hidden">
              Gap Finder <Badge label="Beta" />
            </span>
          </Button>
        </Card>
      </div>
    );
  }

  return (
    <Card padding={0} className="pointer-events-auto absolute bottom-4 left-4 top-20 shadow-md z-30 flex w-80 max-w-[calc(100vw-2rem)] flex-col overflow-hidden max-md:inset-x-2 max-md:top-auto max-md:h-[60dvh] max-md:w-auto max-md:max-w-none max-md:bottom-[calc(3.75rem+env(safe-area-inset-bottom)+0.5rem)]">
      {/* header */}
      <div className="flex items-center gap-2 border-b border-[var(--landing-border)] px-4 py-3">
        <Sparkles className="h-4 w-4 shrink-0 text-[var(--landing-amber)]" />
        <div className="min-w-0 flex-1">
          <p className="font-[family-name:var(--font-hanken)] text-sm font-medium text-[var(--landing-ink)]">
            Gap Finder
          </p>
          <p className="text-[11px] text-[var(--landing-faint)]">
            Five regional bus proposals
          </p>
        </div>
        <Badge label="Beta" />
        <IconButton
          onClick={closePanel}
          label="Close Gap Finder"
          icon={<X aria-hidden />}
          variant="ghost"
          size="sm"
        />
      </div>

      {/* list */}
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {error && (
          <p className="px-3 py-6 text-center text-sm text-[var(--landing-faint)]">
            Couldn&apos;t load the corridor list.
          </p>
        )}
        {!error && !gaps && (
          <p className="px-3 py-6 text-center text-sm text-[var(--landing-faint)]">
            Loading…
          </p>
        )}
        {gaps?.map((gap, i) => {
          const isSel = gap.id === selectedId;
          return (
            <article key={gap.id} className={`rounded-lg p-3 text-xs leading-relaxed text-[var(--landing-muted)] ${isSel ? "bg-[var(--landing-wash)]" : ""}`}>
              <button type="button" aria-pressed={isSel} onClick={() => selectGap(gap)}
                className="block w-full cursor-pointer text-left hover:underline">
                <strong className="block text-sm text-[var(--landing-ink)]">{i + 1}. {gap.headline}</strong>
                {gap.note}
                <span className="my-2 block font-medium tabular-nums text-[var(--landing-ink)]">
                  GO {gap.current.minutes} min → est. {gap.proposedMin} min · {gap.current.transfers} fewer {gap.current.transfers === 1 ? "transfer" : "transfers"}
                </span>
                {gap.serves}
                <span className="block">Every {gap.headway} min · Est. {gap.annualCost.map(millions).join("–")}/yr</span>
                <span className="capitalize">{gap.confidence}</span> confidence
              </button>
              <details className="my-2">
                <summary className="cursor-pointer font-medium text-[var(--landing-ink)]">Why this route?</summary>
                <p>{gap.stops.map(stop => stop.name).join(" → ")}</p>
                <p>Commute and regional mode shares suggest about {Math.round(gap.demand)} daily trips across this market. Estimated operating cost per ride is ${gap.costPerRide}. Local connections may be faster.</p>
                <div className="flex flex-wrap gap-x-3">
                  {Object.entries(gap.sources).map(([name, url]) => (
                    <a key={name} href={url} target="_blank" rel="noreferrer" className="py-1 underline">{name}</a>
                  ))}
                </div>
              </details>
              {isSel && <Button label="Design this route" variant="primary" size="sm" endContent={<ArrowRight aria-hidden />} onClick={() => handleDesign(gap)} />}
            </article>
          );
        })}
      </div>
      <div className="border-t border-[var(--landing-border)] px-4 py-2 text-xs text-[var(--landing-muted)]">
        GO morning sample, Jan 6, 2027. Select a proposal to preview it.{" "}
        <Link
          href="/blog/gap-finder"
          target="_blank"
          className="font-medium text-[var(--landing-accent)] underline-offset-2 hover:underline"
        >
          How it works →
        </Link>
      </div>
    </Card>
  );
}
