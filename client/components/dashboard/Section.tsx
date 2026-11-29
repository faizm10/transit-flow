import type { ReactNode } from "react";
import { AlertTriangle, Info } from "lucide-react";

/** Card shell shared by the admin panels. */
export function Panel({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-gray-100 bg-white shadow-sm">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-100 px-6 py-4">
        <div className="min-w-0">
          <h2 className="font-semibold text-gray-900">{title}</h2>
          {description && <p className="mt-0.5 text-xs text-gray-400">{description}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

/**
 * Inline notice for a panel that cannot show its data — a table not migrated
 * yet, missing credentials, a failed query. `tone="error"` for failures,
 * `"info"` for expected setup gaps.
 */
export function Notice({
  tone = "info",
  title,
  children,
}: {
  tone?: "info" | "error";
  title: string;
  children?: ReactNode;
}) {
  const Icon = tone === "error" ? AlertTriangle : Info;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={
        tone === "error"
          ? "flex gap-3 rounded-xl border border-rose-100 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          : "flex gap-3 rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-sm text-amber-900"
      }
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0">
        <p className="font-medium">{title}</p>
        {children && <div className="mt-0.5 break-words text-xs opacity-80">{children}</div>}
      </div>
    </div>
  );
}

/** Suspense fallback sized roughly like the panel it stands in for. */
export function PanelSkeleton({ title, rows = 4 }: { title: string; rows?: number }) {
  return (
    <section
      aria-busy="true"
      aria-label={`${title} loading`}
      className="rounded-2xl border border-gray-100 bg-white shadow-sm"
    >
      <div className="border-b border-gray-100 px-6 py-4">
        <h2 className="font-semibold text-gray-900">{title}</h2>
      </div>
      <div className="space-y-3 px-6 py-5">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="h-4 animate-pulse rounded bg-gray-100" style={{ width: `${90 - i * 12}%` }} />
        ))}
      </div>
    </section>
  );
}

export function UserAvatar({
  name,
  avatarUrl,
  size = 32,
}: {
  name: string | null;
  avatarUrl: string | null;
  size?: number;
}) {
  if (avatarUrl) {
    return (
      // Plain <img>: avatars come from whichever host the provider uses, and
      // a host outside next.config's remotePatterns would make next/image throw.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={avatarUrl}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        referrerPolicy="no-referrer"
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <div
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full bg-gray-100 text-xs font-semibold text-gray-400"
      style={{ width: size, height: size }}
    >
      {(name ?? "?")[0]?.toUpperCase()}
    </div>
  );
}
