/**
 * GA4 Data API, for the admin dashboard's views panel.
 *
 * Same credentials as scripts/update-readme-stats.js: GA4_PROPERTY_ID and
 * GOOGLE_SERVICE_ACCOUNT_JSON (a service account with Viewer on the property).
 * Missing or bad credentials resolve to a status object, never a throw, so
 * the dashboard degrades to a "not configured" card.
 */

import "server-only";
import { unstable_cache } from "next/cache";

export interface Ga4Overview {
  status: "ok";
  last7d: { activeUsers: number; pageViews: number };
  last28d: { activeUsers: number; pageViews: number };
  /** Page views per day over the last 28 days, oldest first. */
  daily: { day: string; count: number }[];
  topPages: { path: string; views: number; users: number }[];
  fetchedAt: string;
}

export type Ga4Result =
  | Ga4Overview
  | { status: "not_configured"; missing: string[] }
  | { status: "error"; message: string };

export function ga4PropertyId(): string | null {
  return process.env.GA4_PROPERTY_ID?.trim() || null;
}

const num = (v: string | null | undefined) => Number(v ?? 0) || 0;

async function fetchOverview(): Promise<Ga4Result> {
  const propertyId = ga4PropertyId();
  const rawCreds = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  const missing = [
    !propertyId && "GA4_PROPERTY_ID",
    !rawCreds && "GOOGLE_SERVICE_ACCOUNT_JSON",
  ].filter(Boolean) as string[];
  if (missing.length > 0) return { status: "not_configured", missing };

  let credentials: Record<string, unknown>;
  try {
    credentials = JSON.parse(rawCreds!);
  } catch {
    return { status: "error", message: "GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON" };
  }

  try {
    const { BetaAnalyticsDataClient } = await import("@google-analytics/data");
    const client = new BetaAnalyticsDataClient({ credentials });
    const property = `properties/${propertyId}`;
    const metrics = [{ name: "activeUsers" }, { name: "screenPageViews" }];

    const [[totals], [daily], [pages]] = await Promise.all([
      client.runReport({
        property,
        dateRanges: [
          { startDate: "7daysAgo", endDate: "today", name: "d7" },
          { startDate: "28daysAgo", endDate: "today", name: "d28" },
        ],
        metrics,
      }),
      client.runReport({
        property,
        dateRanges: [{ startDate: "28daysAgo", endDate: "today" }],
        dimensions: [{ name: "date" }],
        metrics: [{ name: "screenPageViews" }],
        orderBys: [{ dimension: { dimensionName: "date" } }],
      }),
      client.runReport({
        property,
        dateRanges: [{ startDate: "28daysAgo", endDate: "today" }],
        dimensions: [{ name: "pagePath" }],
        metrics: [{ name: "screenPageViews" }, { name: "activeUsers" }],
        orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }],
        limit: 10,
      }),
    ]);

    // With several date ranges and no dimensions, GA returns one row per
    // range, tagged by a synthetic "dateRange" dimension.
    const byRange = new Map<string, { activeUsers: number; pageViews: number }>();
    for (const row of totals.rows ?? []) {
      const range = row.dimensionValues?.[0]?.value ?? "";
      byRange.set(range, {
        activeUsers: num(row.metricValues?.[0]?.value),
        pageViews: num(row.metricValues?.[1]?.value),
      });
    }
    const empty = { activeUsers: 0, pageViews: 0 };

    return {
      status: "ok",
      last7d: byRange.get("d7") ?? empty,
      last28d: byRange.get("d28") ?? empty,
      daily: (daily.rows ?? []).map((r) => {
        const d = r.dimensionValues?.[0]?.value ?? ""; // YYYYMMDD
        return {
          day: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`,
          count: num(r.metricValues?.[0]?.value),
        };
      }),
      topPages: (pages.rows ?? []).map((r) => ({
        path: r.dimensionValues?.[0]?.value ?? "(unknown)",
        views: num(r.metricValues?.[0]?.value),
        users: num(r.metricValues?.[1]?.value),
      })),
      fetchedAt: new Date().toISOString(),
    };
  } catch (err) {
    // google-gax errors carry a gRPC `details` string; never echo credentials.
    const e = err as { details?: string; message?: string };
    return { status: "error", message: e?.details || e?.message || "GA4 request failed" };
  }
}

/** Cached for 10 minutes — GA4 numbers move slowly and the API has quotas. */
export const getGa4Overview = unstable_cache(fetchOverview, ["admin-ga4-overview"], {
  revalidate: 600,
});
