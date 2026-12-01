import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Bus, Train, Heart } from "lucide-react";
import { requireOwnerPage } from "@/lib/authz";
import { getUserDetail } from "@/lib/dashboardStats";
import { getUserDrawings } from "@/lib/drawingStats";
import { formatBytes, formatRelativeTime, formatTimestamp } from "@/lib/format";
import { Notice, Panel, UserAvatar } from "@/components/dashboard/Section";
import { DrawingCard } from "@/components/dashboard/DrawingCard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "User · Dashboard",
  robots: { index: false, follow: false },
};

const PROVIDER_LABEL: Record<string, string> = { github: "GitHub", google: "Google" };

function shortDate(d: Date | string) {
  return new Date(d).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });
}

export default async function AdminUserPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();

  const { id: rawId } = await params;
  let id: string;
  try {
    id = decodeURIComponent(rawId);
  } catch {
    notFound();
  }

  const [detail, drawings] = await Promise.all([getUserDetail(id), getUserDrawings(id)]);
  if (!detail) notFound();
  const drawnRoutes = drawings.ok ? drawings.data.filter((d) => d.kind === "route") : [];
  const drawnStations = drawings.ok ? drawings.data.filter((d) => d.kind === "station").length : 0;
  const { user, signInReady, posts, cityFeeds, datasets } = detail;
  const label = user.name ?? user.login ?? user.email ?? "Unknown";

  const facts: [string, string][] = [
    ["Provider", user.provider ? (PROVIDER_LABEL[user.provider] ?? user.provider) : "—"],
    ["Joined", formatTimestamp(user.createdAt)],
    ["Last sign-in", user.lastSignInAt ? `${formatRelativeTime(user.lastSignInAt)} · ${formatTimestamp(user.lastSignInAt)}` : "—"],
    ["Sign-ins", user.signInCount === null ? "—" : String(user.signInCount)],
    ["User id", user.id],
  ];

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="border-b border-gray-200 bg-white px-4 py-4 sm:px-6 lg:px-10">
        <div className="mx-auto max-w-5xl">
          <Link href="/dashboard#users" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900">
            <ArrowLeft className="h-4 w-4" aria-hidden /> All users
          </Link>
          <div className="mt-3 flex items-center gap-4">
            <UserAvatar name={label} avatarUrl={user.avatarUrl} size={48} />
            <div className="min-w-0">
              <h1 className="truncate text-xl font-bold text-gray-900">{label}</h1>
              <p className="truncate text-sm text-gray-400">
                {[user.login && `@${user.login}`, user.email].filter(Boolean).join(" · ") || user.id}
              </p>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 lg:px-10">
        {!signInReady && (
          <Notice title="Sign-in tracking isn't migrated yet">
            Provider, email and sign-in activity appear once Part A of{" "}
            <code>client/drizzle/0003_admin_sign_ins.sql</code> is applied.
          </Notice>
        )}

        <dl className="grid gap-px overflow-hidden rounded-2xl border border-gray-100 bg-gray-100 shadow-sm sm:grid-cols-2 lg:grid-cols-3">
          {facts.map(([k, v]) => (
            <div key={k} className="bg-white px-5 py-3">
              <dt className="text-xs font-medium text-gray-400">{k}</dt>
              <dd className="mt-0.5 break-all text-sm text-gray-800">{v}</dd>
            </div>
          ))}
        </dl>

        <Panel title="Community posts" description={`${posts.length} published route${posts.length === 1 ? "" : "s"}`}>
          {posts.length === 0 ? (
            <p className="px-6 py-8 text-center text-sm text-gray-400">No posts.</p>
          ) : (
            <ul className="divide-y divide-gray-50">
              {posts.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-6 py-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-500">
                    {p.routeType === "train" ? <Train className="h-3.5 w-3.5" aria-label="Train" /> : <Bus className="h-3.5 w-3.5" aria-label="Bus" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <Link href={`/community/${p.id}`} className="block truncate text-sm font-medium text-gray-800 hover:text-[#007A33]">
                      {p.title}
                    </Link>
                    <p className="text-xs text-gray-400">{p.stopCount} stops · {shortDate(p.createdAt)}</p>
                  </div>
                  <span className="flex items-center gap-1 text-sm font-medium text-rose-500">
                    <Heart className="h-3.5 w-3.5 fill-current" aria-hidden />
                    {p.likesCount}
                    <span className="sr-only"> likes</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Map drawings"
          description={
            drawings.ok
              ? `${drawnRoutes.length} route${drawnRoutes.length === 1 ? "" : "s"} · ${drawnStations} station${drawnStations === 1 ? "" : "s"} drawn while signed in`
              : "Routes and stations drawn on the map"
          }
        >
          {!drawings.ok ? (
            <div className="p-6"><Notice title="map_drawings table not available">{drawings.error}</Notice></div>
          ) : drawnRoutes.length === 0 ? (
            <p className="px-6 py-8 text-center text-sm text-gray-400">No routes drawn while signed in.</p>
          ) : (
            <ul className="grid gap-4 p-6 sm:grid-cols-2 lg:grid-cols-3">
              {drawnRoutes.map((d) => (
                <DrawingCard key={`${d.deviceId}:${d.clientId}`} drawing={d} />
              ))}
            </ul>
          )}
        </Panel>

        <div className="grid gap-6 lg:grid-cols-2">
          <Panel title="City feeds" description="Uploaded GTFS overlays">
            {!cityFeeds.ok ? (
              <div className="p-6"><Notice title="city_feeds table not available">{cityFeeds.error}</Notice></div>
            ) : cityFeeds.data.length === 0 ? (
              <p className="px-6 py-8 text-center text-sm text-gray-400">No city feeds.</p>
            ) : (
              <ul className="divide-y divide-gray-50">
                {cityFeeds.data.map((f) => (
                  <li key={f.id} className="flex items-center gap-3 px-6 py-3 text-sm">
                    <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: f.color }} aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-gray-800">{f.name}</p>
                      <p className="truncate text-xs text-gray-400">{f.agency ?? "Unknown agency"} · {formatBytes(f.byteSize)}</p>
                    </div>
                    <span className="text-xs text-gray-400">{shortDate(f.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Datasets" description="GTFS imports on the dataset platform">
            {!datasets.ok ? (
              <div className="p-6"><Notice title="datasets table not available">{datasets.error}</Notice></div>
            ) : datasets.data.length === 0 ? (
              <p className="px-6 py-8 text-center text-sm text-gray-400">No datasets.</p>
            ) : (
              <ul className="divide-y divide-gray-50">
                {datasets.data.map((d) => (
                  <li key={d.id} className="flex items-center gap-3 px-6 py-3 text-sm">
                    <p className="min-w-0 flex-1 truncate font-medium text-gray-800">{d.name}</p>
                    <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">{d.status}</span>
                    <span className="text-xs text-gray-400">{shortDate(d.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </main>
    </div>
  );
}
