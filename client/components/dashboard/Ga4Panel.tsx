import { ExternalLink } from "lucide-react";
import type { Ga4Result } from "@/lib/ga4";
import { formatRelativeTime } from "@/lib/format";
import { Notice, Panel } from "./Section";
import { Sparkline } from "./Sparkline";

export function Ga4Panel({ result, propertyId }: { result: Ga4Result; propertyId: string | null }) {
  const gaLink = propertyId ? (
    <a
      href={`https://analytics.google.com/analytics/web/#/p${encodeURIComponent(propertyId)}/reports/intelligenthome`}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-900"
    >
      Open GA4 <ExternalLink className="h-3 w-3" aria-hidden />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  ) : undefined;

  if (result.status !== "ok") {
    return (
      <Panel title="Views" description="Google Analytics 4" action={gaLink}>
        <div className="p-6">
          {result.status === "not_configured" ? (
            <Notice title="GA4 not configured">
              Set {result.missing.map((m, i) => (
                <span key={m}>{i > 0 && " and "}<code>{m}</code></span>
              ))}{" "}
              in Vercel (the same values as the README stats workflow&apos;s secrets). The service
              account needs Viewer access on the GA4 property.
            </Notice>
          ) : (
            <Notice tone="error" title="GA4 request failed">{result.message}</Notice>
          )}
        </div>
      </Panel>
    );
  }

  const stats = [
    { label: "Active users · 7d", value: result.last7d.activeUsers },
    { label: "Page views · 7d", value: result.last7d.pageViews },
    { label: "Active users · 28d", value: result.last28d.activeUsers },
    { label: "Page views · 28d", value: result.last28d.pageViews },
  ];
  const maxViews = Math.max(1, ...result.topPages.map((p) => p.views));

  return (
    <Panel
      title="Views"
      description={`Google Analytics 4 · updated ${formatRelativeTime(result.fetchedAt)} (cached 10 min)`}
      action={gaLink}
    >
      <dl className="grid grid-cols-2 divide-gray-100 border-b border-gray-100 lg:grid-cols-4 lg:divide-x">
        {stats.map((s) => (
          <div key={s.label} className="px-6 py-4">
            <dt className="text-xs font-medium text-gray-400">{s.label}</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-gray-900">{s.value.toLocaleString()}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-0 lg:grid-cols-2">
        <div className="border-b border-gray-100 p-4 lg:border-b-0 lg:border-r">
          <Sparkline data={result.daily} label="Page views — last 28 days" color="#7c3aed" />
        </div>
        <div className="px-6 py-4">
          <h3 className="mb-3 text-sm font-medium text-gray-500">Top pages · 28d</h3>
          {result.topPages.length === 0 ? (
            <p className="py-6 text-center text-sm text-gray-400">No page views recorded.</p>
          ) : (
            <ol className="space-y-2">
              {result.topPages.map((p) => (
                <li key={p.path} className="text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate font-mono text-xs text-gray-700" title={p.path}>{p.path}</span>
                    <span className="shrink-0 tabular-nums text-gray-500">
                      {p.views.toLocaleString()}
                      <span className="sr-only"> views</span>
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-100" aria-hidden>
                    <div className="h-full rounded-full bg-violet-500" style={{ width: `${(p.views / maxViews) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </Panel>
  );
}
