import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, MapPin } from "lucide-react";
import { requireOwnerPage } from "@/lib/authz";
import { drawingHref, getDrawing } from "@/lib/drawingStats";
import type { CustomRoute, CustomStation } from "@/lib/gtfs";
import { formatRelativeTime, formatTimestamp } from "@/lib/format";
import { Panel } from "@/components/dashboard/Section";
import { DrawingCard, DrawingOwner, DrawingThumb } from "@/components/dashboard/DrawingCard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Drawing · Dashboard",
  robots: { index: false, follow: false },
};

type Params = Promise<{ deviceId: string; kind: string; clientId: string }>;

function decode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

const SCHEDULE_LABEL: Record<string, string> = {
  banded: "Frequency bands",
  frequency: "Frequency",
  fixed: "Fixed departures",
  timetable: "Timetable",
};

export default async function DrawingPage({ params }: { params: Params }) {
  await requireOwnerPage();

  const raw = await params;
  const deviceId = decode(raw.deviceId);
  const kind = decode(raw.kind);
  const clientId = decode(raw.clientId);
  if (!deviceId || !clientId || (kind !== "route" && kind !== "station")) notFound();

  const result = await getDrawing(deviceId, kind, clientId).catch(() => null);
  if (!result) notFound();
  const { drawing, others } = result;

  const route = kind === "route" ? (drawing.data as Partial<CustomRoute>) : null;
  const station = kind === "station" ? (drawing.data as Partial<CustomStation>) : null;
  const title = drawing.name || (route ? "Untitled route" : "Untitled station");
  const stops = Array.isArray(route?.stops) ? route.stops : [];
  const otherRoutes = others.filter((o) => o.kind === "route");
  const otherStations = others.filter((o) => o.kind === "station");

  const facts: [string, string][] = [
    ["Type", drawing.routeType ? drawing.routeType[0].toUpperCase() + drawing.routeType.slice(1) : "—"],
    ...(route ? ([["Stops", String(drawing.stopCount)]] as [string, string][]) : []),
    ...(route ? ([["Schedule", route.schedule?.type ? (SCHEDULE_LABEL[route.schedule.type] ?? route.schedule.type) : "None"]] as [string, string][]) : []),
    ...(station ? ([["Location", `${station.lat?.toFixed(5)}, ${station.lon?.toFixed(5)}`]] as [string, string][]) : []),
    ["First seen", formatTimestamp(drawing.createdAt)],
    ["Last changed", `${formatRelativeTime(drawing.updatedAt)} · ${formatTimestamp(drawing.updatedAt)}`],
    ["Status", drawing.deletedAt ? `Deleted ${formatRelativeTime(drawing.deletedAt)}` : "On their map"],
    ["Browser id", drawing.deviceId],
  ];

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="border-b border-gray-200 bg-white px-4 py-4 sm:px-6 lg:px-10">
        <div className="mx-auto max-w-5xl">
          <Link href="/dashboard#drawings" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900">
            <ArrowLeft className="h-4 w-4" aria-hidden /> All drawings
          </Link>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {route?.color && (
              <span className="h-4 w-4 shrink-0 rounded-full" style={{ backgroundColor: route.color }} aria-hidden />
            )}
            <h1 className="min-w-0 truncate text-xl font-bold text-gray-900">{title}</h1>
            {drawing.deletedAt && (
              <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500">Deleted</span>
            )}
          </div>
          <div className="mt-1 flex min-w-0 text-sm text-gray-500">
            <span className="mr-1 shrink-0">Drawn by</span>
            <DrawingOwner drawing={drawing} />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 lg:px-10">
        <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
          {station ? (
            <div className="flex aspect-[2/1] flex-col items-center justify-center gap-2 bg-gray-100 text-sm text-gray-500">
              <MapPin className="h-6 w-6" aria-hidden />
              {station.lat !== undefined && station.lon !== undefined && (
                <a
                  href={`https://www.openstreetmap.org/?mlat=${station.lat}&mlon=${station.lon}#map=16/${station.lat}/${station.lon}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-[#007A33] hover:underline"
                >
                  Open location on a map<span className="sr-only"> (opens in a new tab)</span>
                </a>
              )}
            </div>
          ) : (
            <DrawingThumb drawing={drawing} width={1000} height={480} eager />
          )}
        </div>

        {route?.description && (
          <p className="rounded-2xl border border-gray-100 bg-white px-6 py-4 text-sm text-gray-700 shadow-sm">
            {route.description}
          </p>
        )}

        <dl className="grid gap-px overflow-hidden rounded-2xl border border-gray-100 bg-gray-100 shadow-sm sm:grid-cols-2 lg:grid-cols-3">
          {facts.map(([k, v]) => (
            <div key={k} className="bg-white px-5 py-3">
              <dt className="text-xs font-medium text-gray-400">{k}</dt>
              <dd className="mt-0.5 break-all text-sm text-gray-800">{v}</dd>
            </div>
          ))}
        </dl>

        {route && (
          <Panel title="Stops" description={`${stops.length} in order`}>
            {stops.length === 0 ? (
              <p className="px-6 py-8 text-center text-sm text-gray-400">No stops placed.</p>
            ) : (
              <ol className="divide-y divide-gray-50">
                {stops.map((s, i) => (
                  <li key={s.id ?? i} className="flex items-center gap-3 px-6 py-2.5 text-sm">
                    <span className="w-6 shrink-0 text-right tabular-nums text-gray-400">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate text-gray-800">{s.name || "Unnamed stop"}</span>
                    <span className="shrink-0 font-mono text-xs text-gray-400">
                      {typeof s.lat === "number" ? s.lat.toFixed(4) : "?"}, {typeof s.lon === "number" ? s.lon.toFixed(4) : "?"}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        )}

        <Panel
          title={drawing.userId ? "More from this person" : "More from this browser"}
          description={`${otherRoutes.length} route${otherRoutes.length === 1 ? "" : "s"} · ${otherStations.length} station${otherStations.length === 1 ? "" : "s"}`}
        >
          {others.length === 0 ? (
            <p className="px-6 py-8 text-center text-sm text-gray-400">Nothing else drawn.</p>
          ) : (
            <div className="space-y-6 p-6">
              {otherRoutes.length > 0 && (
                <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {otherRoutes.map((d) => (
                    <DrawingCard key={`${d.deviceId}:${d.clientId}`} drawing={d} />
                  ))}
                </ul>
              )}
              {otherStations.length > 0 && (
                <ul className="divide-y divide-gray-50 rounded-xl border border-gray-100">
                  {otherStations.map((s) => (
                    <li key={`${s.deviceId}:${s.clientId}`} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden />
                      <Link href={drawingHref(s)} className="min-w-0 flex-1 truncate text-gray-800 hover:text-[#007A33]">
                        {s.name || "Untitled station"}
                      </Link>
                      {s.deletedAt && <span className="text-xs text-gray-400">Deleted</span>}
                      <span className="text-xs text-gray-400">{formatRelativeTime(s.updatedAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Panel>
      </main>
    </div>
  );
}
