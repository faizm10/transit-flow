import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { Suspense } from "react";
import {
  FileText,
  Users,
  Heart,
  MessageSquare,
  ExternalLink,
  BarChart2,
  LogIn,
  Map as MapIcon,
  Database,
} from "lucide-react";
import { requireOwnerPage } from "@/lib/authz";
import {
  getOverviewStats,
  getPlatformTotals,
  getPostsOverTime,
  getUsersOverTime,
  getSignInActivity,
  getTopPosts,
  getRouteBreakdown,
  getUsersPage,
  getIngestionLatency,
  type UserSort,
} from "@/lib/dashboardStats";
import { getGa4Overview, ga4PropertyId } from "@/lib/ga4";
import { getDrawingTotals, getDrawingsPage, type DrawingFilter } from "@/lib/drawingStats";
import { runHealthProbes } from "@/lib/health";
import { StatCard }       from "@/components/dashboard/StatCard";
import { Sparkline }      from "@/components/dashboard/Sparkline";
import { TopPostsTable }  from "@/components/dashboard/TopPostsTable";
import { RouteBreakdown } from "@/components/dashboard/RouteBreakdown";
import { UsersTable }     from "@/components/dashboard/UsersTable";
import { Ga4Panel }       from "@/components/dashboard/Ga4Panel";
import { HealthPanel }    from "@/components/dashboard/HealthPanel";
import { IngestionPanel } from "@/components/dashboard/IngestionPanel";
import { DrawingsPanel }  from "@/components/dashboard/DrawingsPanel";
import { Notice, PanelSkeleton } from "@/components/dashboard/Section";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  // The root layout's title template appends " — TransitFlow".
  title: "Dashboard",
  robots: { index: false, follow: false },
};

type SearchParams = Promise<{ page?: string; sort?: string; dpage?: string; drawings?: string }>;

export default async function DashboardPage({ searchParams }: { searchParams: SearchParams }) {
  await requireOwnerPage();

  const sp = await searchParams;
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1);
  const sort: UserSort = sp.sort === "joined" ? "joined" : "last";
  const dpage = Math.max(1, Math.floor(Number(sp.dpage)) || 1);
  const drawingFilter: DrawingFilter =
    sp.drawings === "account" || sp.drawings === "anon" ? sp.drawings : "all";
  const usersQuery: Record<string, string> = {};
  if (page > 1) usersQuery.page = String(page);
  if (sort !== "last") usersQuery.sort = sort;
  const propertyId = ga4PropertyId();

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="border-b border-gray-200 bg-white px-4 py-4 sm:px-6 lg:px-10">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-gray-900">Dashboard</h1>
            <p className="text-sm text-gray-400">TransitFlow · internal</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href={
                propertyId
                  ? `https://analytics.google.com/analytics/web/#/p${encodeURIComponent(propertyId)}/reports/intelligenthome`
                  : "https://analytics.google.com"
              }
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-sm font-medium text-gray-600 shadow-sm transition-colors hover:border-gray-300 hover:text-gray-900"
            >
              <BarChart2 className="h-3.5 w-3.5" aria-hidden />
              Google Analytics
              <ExternalLink className="h-3 w-3 text-gray-300" aria-hidden />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
            <Link
              href="/community"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#007A33] px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#005f28]"
            >
              View community
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-8 px-4 py-8 sm:px-6 lg:px-10">
        <Suspense fallback={<CardRowSkeleton count={8} />}>
          <OverviewSection />
        </Suspense>

        <Suspense fallback={<PanelSkeleton title="Activity" rows={3} />}>
          <ActivitySection />
        </Suspense>

        <div id="users" className="scroll-mt-6">
          <Suspense key={`${page}-${sort}`} fallback={<PanelSkeleton title="Users" rows={8} />}>
            <UsersSection page={page} sort={sort} />
          </Suspense>
        </div>

        <div id="drawings" className="scroll-mt-6">
          <Suspense key={`${dpage}-${drawingFilter}`} fallback={<PanelSkeleton title="Map drawings" rows={6} />}>
            <DrawingsSection page={dpage} filter={drawingFilter} baseQuery={usersQuery} />
          </Suspense>
        </div>

        <Suspense fallback={<PanelSkeleton title="Views" rows={5} />}>
          <ViewsSection propertyId={propertyId} />
        </Suspense>

        <section className="grid gap-4 lg:grid-cols-2">
          <Suspense fallback={<PanelSkeleton title="Latency & health" rows={4} />}>
            <HealthSection />
          </Suspense>
          <Suspense fallback={<PanelSkeleton title="Dataset processing time" rows={4} />}>
            <IngestionSection />
          </Suspense>
        </section>

        <Suspense fallback={<PanelSkeleton title="Top posts by likes" rows={6} />}>
          <PostsSection />
        </Suspense>
      </main>
    </div>
  );
}

// ── Sections ─────────────────────────────────────────────────────────────────
// Each is its own async server component behind its own Suspense boundary, so
// a slow GA4 call or a timing-out probe never holds up the rest of the page.

async function OverviewSection() {
  const [overview, platform, signIns] = await Promise.all([
    getOverviewStats(),
    getPlatformTotals(),
    getSignInActivity(30),
  ]);

  const datasets = platform.datasetsByStatus;
  const datasetTotal = datasets.ok ? Object.values(datasets.data).reduce((a, b) => a + b, 0) : null;
  const datasetSub = datasets.ok
    ? Object.entries(datasets.data).map(([s, n]) => `${n} ${s}`).join(" · ") || "none yet"
    : "table not migrated";

  return (
    <div className="space-y-4">
      <section aria-label="Users and sign-ins" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total users" value={overview.totalUsers} icon={<Users className="h-4 w-4" />} />
        {signIns.ok ? (
          <>
            <StatCard label="Signed in · 24h" value={signIns.data.last24h} icon={<LogIn className="h-4 w-4" />} />
            <StatCard label="Signed in · 7d" value={signIns.data.last7d} icon={<LogIn className="h-4 w-4" />} />
            <StatCard
              label="Signed in · 30d"
              value={signIns.data.last30d}
              icon={<LogIn className="h-4 w-4" />}
              sub={`${signIns.data.totalSignIns.toLocaleString()} sign-ins recorded`}
            />
          </>
        ) : (
          <div className="sm:col-span-1 lg:col-span-3">
            <Notice title="Sign-in activity not available yet">
              Apply Part A of <code>client/drizzle/0003_admin_sign_ins.sql</code> in the Neon SQL editor.
            </Notice>
          </div>
        )}
      </section>

      <section aria-label="What users have built" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Community posts" value={overview.totalPosts} icon={<FileText className="h-4 w-4" />} />
        <StatCard
          label="City feeds"
          value={platform.cityFeedTotal.ok ? platform.cityFeedTotal.data : "—"}
          icon={<MapIcon className="h-4 w-4" />}
          sub={platform.cityFeedTotal.ok ? undefined : "table not migrated"}
        />
        <StatCard
          label="Datasets"
          value={datasetTotal ?? "—"}
          icon={<Database className="h-4 w-4" />}
          sub={datasetSub}
        />
        <StatCard
          label="Likes · comments"
          value={`${overview.totalLikes.toLocaleString()} · ${overview.totalComments.toLocaleString()}`}
          icon={
            <span className="flex gap-0.5">
              <Heart className="h-3.5 w-3.5" />
              <MessageSquare className="h-3.5 w-3.5" />
            </span>
          }
        />
      </section>
    </div>
  );
}

async function ActivitySection() {
  const [postsOverTime, usersOverTime, signIns] = await Promise.all([
    getPostsOverTime(30),
    getUsersOverTime(30),
    getSignInActivity(30),
  ]);
  return (
    <section aria-label="Activity, last 30 days" className="grid gap-4 lg:grid-cols-3">
      <Sparkline data={usersOverTime} label="New users — last 30 days" color="#3b82f6" />
      {signIns.ok ? (
        <Sparkline data={signIns.data.series} label="Users by last sign-in — 30 days" color="#0891b2" />
      ) : (
        <div className="flex items-center rounded-2xl border border-dashed border-gray-200 bg-white p-6">
          <p className="text-sm text-gray-400">Sign-in chart appears once 0003 is applied.</p>
        </div>
      )}
      <Sparkline data={postsOverTime} label="Posts — last 30 days" color="#007A33" />
    </section>
  );
}

async function UsersSection({ page, sort }: { page: number; sort: UserSort }) {
  const data = await getUsersPage(page, sort);
  return <UsersTable {...data} page={page} sort={sort} />;
}

async function DrawingsSection({
  page,
  filter,
  baseQuery,
}: {
  page: number;
  filter: DrawingFilter;
  baseQuery: Record<string, string>;
}) {
  const [totals, rows] = await Promise.all([getDrawingTotals(), getDrawingsPage(page, filter)]);
  return <DrawingsPanel totals={totals} page={rows} pageNumber={page} filter={filter} baseQuery={baseQuery} />;
}

async function ViewsSection({ propertyId }: { propertyId: string | null }) {
  const result = await getGa4Overview();
  return <Ga4Panel result={result} propertyId={propertyId} />;
}

async function HealthSection() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto =
    h.get("x-forwarded-proto") ??
    (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  const probes = await runHealthProbes(`${proto}://${host}`);
  return <HealthPanel probes={probes} checkedAt={new Date().toISOString()} />;
}

async function IngestionSection() {
  return <IngestionPanel result={await getIngestionLatency()} />;
}

async function PostsSection() {
  const [topPosts, breakdown] = await Promise.all([getTopPosts(10), getRouteBreakdown()]);
  return (
    <section className="grid gap-4 lg:grid-cols-3">
      <RouteBreakdown breakdown={breakdown} />
      <div className="lg:col-span-2">
        <TopPostsTable posts={topPosts} />
      </div>
    </section>
  );
}

function CardRowSkeleton({ count }: { count: number }) {
  return (
    <div aria-busy="true" aria-label="Loading stats" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="h-[118px] animate-pulse rounded-2xl border border-gray-100 bg-white" />
      ))}
    </div>
  );
}
