/**
 * Live latency probes for the admin dashboard.
 *
 * Each probe is timed at request time with caching disabled, so the number is
 * a real round trip from this function instance — a spot check, not a
 * percentile. Request p50/p95 across real traffic lives in Vercel
 * Observability; see the link on the dashboard.
 */

import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

export interface ProbeResult {
  name: string;
  target: string;
  ok: boolean;
  ms: number | null;
  detail?: string;
}

const TIMEOUT_MS = 3_000;

async function timed(
  name: string,
  target: string,
  run: (signal: AbortSignal) => Promise<string | void>
): Promise<ProbeResult> {
  const started = performance.now();
  try {
    const detail = await run(AbortSignal.timeout(TIMEOUT_MS));
    return { name, target, ok: true, ms: Math.round(performance.now() - started), detail: detail || undefined };
  } catch (err) {
    const e = err as { name?: string; message?: string };
    const timedOut = e?.name === "TimeoutError" || e?.name === "AbortError";
    return {
      name,
      target,
      ok: false,
      ms: timedOut ? null : Math.round(performance.now() - started),
      detail: timedOut ? `timed out after ${TIMEOUT_MS / 1000}s` : (e?.message ?? "failed"),
    };
  }
}

function withTimeout<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  return Promise.race([
    p,
    new Promise<never>((_, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason), { once: true })
    ),
  ]);
}

async function httpProbe(url: string, signal: AbortSignal): Promise<string> {
  const res = await fetch(url, { cache: "no-store", signal });
  // Drain the body so the timing includes the full response.
  await res.arrayBuffer();
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return `HTTP ${res.status}`;
}

/**
 * @param origin  This deployment's origin (from the request), for probing our
 *                own API routes over the network like a browser would.
 */
export async function runHealthProbes(origin: string): Promise<ProbeResult[]> {
  const metrolinxKey = process.env.METROLINX_API_KEY;

  return Promise.all([
    timed("Database", "Neon · SELECT 1", (signal) =>
      withTimeout(db.execute(sql`SELECT 1`), signal).then(() => undefined)
    ),

    timed("Metrolinx API", "ServiceUpdate/ServiceAlert/All", async (signal) => {
      if (!metrolinxKey) throw new Error("METROLINX_API_KEY not set");
      const res = await fetch(
        `https://api.openmetrolinx.com/OpenDataAPI/api/V1/ServiceUpdate/ServiceAlert/All?key=${encodeURIComponent(metrolinxKey)}`,
        { cache: "no-store", signal, headers: { Accept: "application/json" } }
      );
      // Never surface the URL — it carries the key.
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { Metadata?: { ErrorCode?: string } };
      const code = json.Metadata?.ErrorCode;
      // The API answers 200 even for auth failures; the real status is here.
      if (code && code !== "200" && code !== "204") throw new Error(`ErrorCode ${code}`);
      return "HTTP 200";
    }),

    timed("Stop search", "/api/stops?q=union", (signal) =>
      httpProbe(`${origin}/api/stops?q=union`, signal)
    ),

    timed("Service updates", "/api/service-updates", (signal) =>
      httpProbe(`${origin}/api/service-updates`, signal)
    ),
  ]);
}
