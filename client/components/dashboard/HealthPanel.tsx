import { ExternalLink } from "lucide-react";
import type { ProbeResult } from "@/lib/health";
import { Panel } from "./Section";

/** Green under 300ms, amber under 1s, red above — or red on failure. */
function tone(p: ProbeResult) {
  if (!p.ok) return { dot: "bg-rose-500", text: "text-rose-600", label: "Failing" };
  if (p.ms !== null && p.ms >= 1000) return { dot: "bg-rose-400", text: "text-rose-600", label: "Slow" };
  if (p.ms !== null && p.ms >= 300) return { dot: "bg-amber-400", text: "text-amber-700", label: "OK" };
  return { dot: "bg-emerald-500", text: "text-emerald-700", label: "Healthy" };
}

export function HealthPanel({ probes, checkedAt }: { probes: ProbeResult[]; checkedAt: string }) {
  return (
    <Panel
      title="Latency & health"
      description={`Live round trip from this server · checked ${new Date(checkedAt).toLocaleTimeString("en-CA", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })}`}
      action={
        <a
          href="https://vercel.com/dashboard"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-900"
        >
          Request p50/p95 in Vercel Observability
          <ExternalLink className="h-3 w-3" aria-hidden />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      }
    >
      <ul className="grid divide-y divide-gray-50 sm:grid-cols-2 sm:divide-y-0">
        {probes.map((p) => {
          const t = tone(p);
          return (
            <li key={p.name} className="flex items-center gap-3 px-6 py-4 sm:border-b sm:border-gray-50">
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${t.dot}`} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-gray-800">{p.name}</p>
                <p className="truncate text-xs text-gray-400" title={p.detail ?? p.target}>
                  {p.target}
                  {!p.ok && p.detail ? ` · ${p.detail}` : ""}
                </p>
              </div>
              <div className="text-right">
                <p className="text-lg font-semibold tabular-nums text-gray-900">
                  {p.ms === null ? "—" : `${p.ms}`}
                  {p.ms !== null && <span className="ml-0.5 text-xs font-normal text-gray-400">ms</span>}
                </p>
                <p className={`text-xs font-medium ${t.text}`}>{t.label}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
