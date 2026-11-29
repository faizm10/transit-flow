import type { IngestionLatency, Settled } from "@/lib/dashboardStats";
import { formatDuration, formatRelativeTime } from "@/lib/format";
import { Notice, Panel } from "./Section";

const STATUS_TONE: Record<string, string> = {
  succeeded: "bg-emerald-50 text-emerald-700",
  failed: "bg-rose-50 text-rose-700",
  cancelled: "bg-gray-100 text-gray-500",
};

export function IngestionPanel({ result }: { result: Settled<IngestionLatency> }) {
  return (
    <Panel title="Dataset processing time" description="Succeeded ingestion jobs, last 30 days">
      {!result.ok ? (
        <div className="p-6">
          <Notice title="Dataset platform tables unavailable">
            Apply <code>client/drizzle/0001_dataset_platform.sql</code> to enable this panel.
            <br />
            {result.error}
          </Notice>
        </div>
      ) : (
        <>
          <dl className="grid grid-cols-3 divide-x divide-gray-100 border-b border-gray-100">
            {[
              { label: "p50", value: result.data.p50Ms },
              { label: "p95", value: result.data.p95Ms },
              { label: "Jobs", value: null, raw: result.data.sampleSize },
            ].map((s) => (
              <div key={s.label} className="px-6 py-4">
                <dt className="text-xs font-medium uppercase tracking-wide text-gray-400">{s.label}</dt>
                <dd className="mt-1 text-xl font-semibold tabular-nums text-gray-900">
                  {"raw" in s ? s.raw : s.value === null ? "—" : formatDuration(s.value)}
                </dd>
              </div>
            ))}
          </dl>
          {result.data.recent.length === 0 ? (
            <p className="px-6 py-8 text-center text-sm text-gray-400">No finished jobs yet.</p>
          ) : (
            <ul className="divide-y divide-gray-50">
              {result.data.recent.map((j) => (
                <li key={j.jobId} className="flex items-center gap-3 px-6 py-2.5 text-sm">
                  <span className="min-w-0 flex-1 truncate text-gray-700">{j.datasetName ?? "Untitled dataset"}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_TONE[j.status] ?? "bg-gray-100 text-gray-500"}`}>
                    {j.status}
                  </span>
                  <span className="w-16 text-right tabular-nums text-gray-500">
                    {j.durationMs === null ? "—" : formatDuration(j.durationMs)}
                  </span>
                  <span className="hidden w-24 text-right text-xs text-gray-400 sm:block">
                    {j.finishedAt ? formatRelativeTime(j.finishedAt) : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Panel>
  );
}
