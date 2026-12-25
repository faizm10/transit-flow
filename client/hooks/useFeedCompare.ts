"use client";

/**
 * State for /compare: two feed summaries and the difference between them.
 *
 * Uploaded zips never leave the browser. Each is reduced to a summary in a
 * worker, one at a time, so choosing two large feeds at once does not double
 * the memory in use. The comparison on screen stays put until its replacement
 * is ready, and a cancelled or failed file leaves it untouched.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { CompareMessage, CompareRequest, FeedDiff, FeedSummary } from "@/lib/gtfsCompare/types";

export type Side = "old" | "new";

/** The GO releases the page opens with. Add one with `npm run build:compare-feed`. */
const GO_FEEDS: Record<Side, string> = {
  old: "/gotransit/compare/2026-05.json",
  new: "/gotransit/compare/2026-08.json",
};

export interface PendingFile {
  fileName: string;
  /** null while it waits for the other file to finish. */
  pct: number | null;
}

export interface Comparison {
  old: FeedSummary;
  new: FeedSummary;
  diff: FeedDiff;
}

type PerSide<T> = Record<Side, T>;
type Feeds = PerSide<FeedSummary | null>;

class Cancelled extends Error {}

/** Run one request in its own worker; aborting terminates it at once. */
function runWorker(
  request: CompareRequest,
  signal: AbortSignal,
  onProgress?: (pct: number) => void
): Promise<Extract<CompareMessage, { type: "summary" | "diff" }>> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Cancelled());
    const worker = new Worker(new URL("../lib/workers/gtfsCompare.worker.ts", import.meta.url));
    const finish = (settle: () => void) => {
      signal.removeEventListener("abort", onAbort);
      worker.terminate();
      settle();
    };
    const onAbort = () => finish(() => reject(new Cancelled()));
    signal.addEventListener("abort", onAbort);
    worker.onmessage = ({ data }: MessageEvent<CompareMessage>) => {
      if (data.type === "progress") onProgress?.(data.pct);
      else if (data.type === "error") finish(() => reject(new Error(data.message)));
      else finish(() => resolve(data));
    };
    worker.onerror = () =>
      finish(() => reject(new Error("This feed could not be processed. It may be too large for this browser.")));
    worker.postMessage(request);
  });
}

async function fetchSummary(url: string, signal: AbortSignal): Promise<FeedSummary> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export function useFeedCompare() {
  const [feeds, setFeeds] = useState<Feeds>({ old: null, new: null });
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [pending, setPending] = useState<PerSide<PendingFile | null>>({ old: null, new: null });
  const [errors, setErrors] = useState<PerSide<string | null>>({ old: null, new: null });
  const [loadFailed, setLoadFailed] = useState(false);
  const [isCustom, setIsCustom] = useState(false);

  const jobs = useRef<PerSide<AbortController | null>>({ old: null, new: null });
  /** Tail of the parse queue. */
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const loading = useRef<AbortController | null>(null);

  const cancel = useCallback((side: Side) => {
    jobs.current[side]?.abort();
    jobs.current[side] = null;
    setPending((p) => ({ ...p, [side]: null }));
  }, []);

  const loadGo = useCallback(async () => {
    cancel("old");
    cancel("new");
    loading.current?.abort();
    const controller = new AbortController();
    loading.current = controller;
    setErrors({ old: null, new: null });
    setLoadFailed(false);
    try {
      const [oldFeed, newFeed] = await Promise.all([
        fetchSummary(GO_FEEDS.old, controller.signal),
        fetchSummary(GO_FEEDS.new, controller.signal),
      ]);
      if (controller.signal.aborted) return;
      setFeeds({ old: oldFeed, new: newFeed });
      setIsCustom(false);
    } catch {
      if (!controller.signal.aborted) setLoadFailed(true);
    }
  }, [cancel]);

  useEffect(() => {
    void loadGo();
    const running = jobs.current;
    return () => {
      loading.current?.abort();
      running.old?.abort();
      running.new?.abort();
    };
  }, [loadGo]);

  const chooseFile = useCallback(
    (side: Side, file: File) => {
      cancel(side);
      const controller = new AbortController();
      jobs.current[side] = controller;
      setErrors((e) => ({ ...e, [side]: null }));
      setPending((p) => ({ ...p, [side]: { fileName: file.name, pct: null } }));

      const run = async () => {
        try {
          const result = await runWorker({ type: "summarize", file }, controller.signal, (pct) =>
            setPending((p) => ({ ...p, [side]: { fileName: file.name, pct } }))
          );
          if (result.type !== "summary") return;
          setFeeds((f) => ({ ...f, [side]: result.summary }));
          setIsCustom(true);
        } catch (err) {
          if (err instanceof Cancelled) return;
          setErrors((e) => ({
            ...e,
            [side]: err instanceof Error ? err.message : "This feed could not be read.",
          }));
        }
        if (jobs.current[side] === controller) {
          jobs.current[side] = null;
          setPending((p) => ({ ...p, [side]: null }));
        }
      };
      queue.current = queue.current.then(run);
    },
    [cancel]
  );

  const swap = useCallback(() => setFeeds((f) => ({ old: f.new, new: f.old })), []);

  // ── Compare whenever both sides are in ────────────────────────────────────
  useEffect(() => {
    const { old: oldFeed, new: newFeed } = feeds;
    if (!oldFeed || !newFeed) return;
    const controller = new AbortController();
    runWorker({ type: "diff", oldFeed, newFeed }, controller.signal)
      .then((result) => {
        if (result.type === "diff") setComparison({ old: oldFeed, new: newFeed, diff: result.diff });
      })
      .catch((err) => {
        if (!(err instanceof Cancelled)) setLoadFailed(true);
      });
    return () => controller.abort();
  }, [feeds]);

  return { feeds, comparison, pending, errors, loadFailed, isCustom, chooseFile, cancel, swap, loadGo };
}
