import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DRAWINGS_PAGE_SIZE, type DrawingFilter, type DrawingRow } from "@/lib/drawingStats";
import type { Settled } from "@/lib/dashboardStats";
import { Notice, Panel } from "./Section";
import { DrawingCard } from "./DrawingCard";

interface Totals {
  routes: number;
  stations: number;
  deletedRoutes: number;
  devices: number;
  anonDevices: number;
  accounts: number;
  routes7d: number;
}

interface Props {
  totals: Settled<Totals>;
  page: Settled<{ rows: DrawingRow[]; total: number }>;
  pageNumber: number;
  filter: DrawingFilter;
  /** Current dashboard query, so paging drawings keeps the users table's page. */
  baseQuery: Record<string, string>;
}

const FILTERS: [DrawingFilter, string][] = [
  ["all", "All"],
  ["account", "Signed in"],
  ["anon", "Anonymous"],
];

function href(base: Record<string, string>, page: number, filter: DrawingFilter) {
  const q = new URLSearchParams(base);
  q.delete("dpage");
  q.delete("drawings");
  if (page > 1) q.set("dpage", String(page));
  if (filter !== "all") q.set("drawings", filter);
  const s = q.toString();
  return `/dashboard${s ? `?${s}` : ""}#drawings`;
}

export function DrawingsPanel({ totals, page, pageNumber, filter, baseQuery }: Props) {
  if (!totals.ok || !page.ok) {
    return (
      <Panel title="Map drawings" description="Routes and stations people draw on the map">
        <div className="p-6">
          <Notice title="Map drawings aren't migrated yet">
            Apply <code>client/drizzle/0004_map_drawings.sql</code> in the Neon SQL editor.
          </Notice>
        </div>
      </Panel>
    );
  }

  const t = totals.data;
  const { rows, total } = page.data;
  const pageCount = Math.max(1, Math.ceil(total / DRAWINGS_PAGE_SIZE));
  const stats = [
    { label: "Routes drawn", value: t.routes, sub: `${t.deletedRoutes} deleted` },
    { label: "Stations placed", value: t.stations },
    { label: "Browsers", value: t.devices, sub: `${t.anonDevices} anonymous` },
    { label: "Accounts", value: t.accounts },
    { label: "Routes changed · 7d", value: t.routes7d },
  ];

  return (
    <Panel
      title="Map drawings"
      description="Routes people draw on the map, signed in or not. Synced from each browser."
      action={
        <nav aria-label="Filter drawings" className="flex rounded-lg bg-gray-100 p-0.5 text-xs">
          {FILTERS.map(([value, label]) => (
            <Link
              key={value}
              href={href(baseQuery, 1, value)}
              aria-current={filter === value ? "true" : undefined}
              className={
                filter === value
                  ? "rounded-md bg-white px-2.5 py-1 font-medium text-gray-900 shadow-sm"
                  : "rounded-md px-2.5 py-1 text-gray-500 hover:text-gray-800"
              }
            >
              {label}
            </Link>
          ))}
        </nav>
      }
    >
      <dl className="grid grid-cols-2 border-b border-gray-100 sm:grid-cols-3 lg:grid-cols-5">
        {stats.map((s) => (
          <div key={s.label} className="px-6 py-4">
            <dt className="text-xs font-medium text-gray-400">{s.label}</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-gray-900">{s.value.toLocaleString()}</dd>
            {s.sub && <dd className="text-xs text-gray-400">{s.sub}</dd>}
          </div>
        ))}
      </dl>

      {rows.length === 0 ? (
        <p className="px-6 py-10 text-center text-sm text-gray-400">
          {total === 0 ? (
            "No routes drawn yet. They appear here a few seconds after someone saves one on the map."
          ) : (
            <>
              No routes on page {pageNumber}.{" "}
              <Link href={href(baseQuery, 1, filter)} className="font-medium text-[#007A33] hover:underline">
                Back to page 1
              </Link>
            </>
          )}
        </p>
      ) : (
        <ul className="grid gap-4 p-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {rows.map((d) => (
            <DrawingCard key={`${d.deviceId}:${d.clientId}`} drawing={d} />
          ))}
        </ul>
      )}

      {pageCount > 1 && (
        <nav aria-label="Drawings pagination" className="flex items-center justify-between border-t border-gray-100 px-6 py-3 text-sm">
          {pageNumber > 1 ? (
            <Link href={href(baseQuery, pageNumber - 1, filter)} className="inline-flex items-center gap-1 text-gray-600 hover:text-gray-900">
              <ChevronLeft className="h-4 w-4" aria-hidden /> Previous
            </Link>
          ) : <span />}
          <span className="text-gray-400">Page {pageNumber} of {pageCount}</span>
          {pageNumber < pageCount ? (
            <Link href={href(baseQuery, pageNumber + 1, filter)} className="inline-flex items-center gap-1 text-gray-600 hover:text-gray-900">
              Next <ChevronRight className="h-4 w-4" aria-hidden />
            </Link>
          ) : <span />}
        </nav>
      )}
    </Panel>
  );
}
