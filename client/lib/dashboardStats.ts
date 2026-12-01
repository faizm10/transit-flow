import { cache } from "react";
import "server-only";
import { db, posts, users, likes, comments, cityFeeds, datasets } from "@/lib/db";
import { sql, desc, count, eq, inArray } from "drizzle-orm";

// ── Overview counts ────────────────────────────────────────────────────────

export const getOverviewStats = cache(async () => {
  const [[postRow], [userRow], [likeRow], [commentRow]] = await Promise.all([
    db.select({ total: count() }).from(posts),
    db.select({ total: count() }).from(users),
    db.select({ total: count() }).from(likes),
    db.select({ total: count() }).from(comments),
  ]);
  return {
    totalPosts:    postRow?.total    ?? 0,
    totalUsers:    userRow?.total    ?? 0,
    totalLikes:    likeRow?.total    ?? 0,
    totalComments: commentRow?.total ?? 0,
  };
});

// ── Posts per day (last 30 days) ───────────────────────────────────────────

export const getPostsOverTime = cache(async (days = 30) => {
  const rows = await db.execute(sql`
    SELECT
      date_trunc('day', created_at AT TIME ZONE 'UTC') AS day,
      COUNT(*)::int AS count
    FROM community_posts
    WHERE created_at >= NOW() - INTERVAL '${sql.raw(String(days))} days'
    GROUP BY 1
    ORDER BY 1 ASC
  `);
  return rows.rows as { day: string; count: number }[];
});

// ── New users per day (last 30 days) ──────────────────────────────────────

export const getUsersOverTime = cache(async (days = 30) => {
  const rows = await db.execute(sql`
    SELECT
      date_trunc('day', created_at AT TIME ZONE 'UTC') AS day,
      COUNT(*)::int AS count
    FROM community_users
    WHERE created_at >= NOW() - INTERVAL '${sql.raw(String(days))} days'
    GROUP BY 1
    ORDER BY 1 ASC
  `);
  return rows.rows as { day: string; count: number }[];
});

// ── Top posts ──────────────────────────────────────────────────────────────

export const getTopPosts = cache(async (limit = 10) => {
  return db
    .select({
      id:         posts.id,
      title:      posts.title,
      routeType:  posts.routeType,
      stopCount:  posts.stopCount,
      likesCount: posts.likesCount,
      createdAt:  posts.createdAt,
      userName:   users.name,
      userLogin:  users.githubLogin,
    })
    .from(posts)
    .leftJoin(users, sql`${users.id} = ${posts.userId}`)
    .orderBy(desc(posts.likesCount))
    .limit(limit);
});

// ── Route type breakdown ───────────────────────────────────────────────────

export const getRouteBreakdown = cache(async () => {
  const rows = await db.execute(sql`
    SELECT route_type, COUNT(*)::int AS count
    FROM community_posts
    GROUP BY route_type
  `);
  const result: Record<string, number> = {};
  for (const row of rows.rows as { route_type: string; count: number }[]) {
    result[row.route_type] = row.count;
  }
  return result;
});

// ═══════════════════════════════════════════════════════════════════════════
// Admin console
//
// Several tables here may not exist yet in production (city_feeds, datasets,
// and the sign-in columns from drizzle/0003). Every query that touches them
// goes through `settle`, so one missing table degrades its own panel instead
// of failing the whole dashboard.
// ═══════════════════════════════════════════════════════════════════════════

export type Settled<T> = { ok: true; data: T } | { ok: false; error: string };

export async function settle<T>(work: () => Promise<T>): Promise<Settled<T>> {
  try {
    return { ok: true, data: await work() };
  } catch (err) {
    const e = err as { message?: string; cause?: { message?: string } };
    return { ok: false, error: e?.cause?.message ?? e?.message ?? String(err) };
  }
}

// ── Platform totals beyond the community tables ────────────────────────────

export const getPlatformTotals = cache(async () => {
  const [cityFeedTotal, datasetsByStatus] = await Promise.all([
    settle(async () => {
      const [row] = await db.select({ total: count() }).from(cityFeeds);
      return row?.total ?? 0;
    }),
    settle(async () => {
      const rows = await db
        .select({ status: datasets.status, total: count() })
        .from(datasets)
        .groupBy(datasets.status);
      const out: Record<string, number> = {};
      for (const r of rows) out[r.status] = r.total;
      return out;
    }),
  ]);
  return { cityFeedTotal, datasetsByStatus };
});

// ── Sign-in activity ────────────────────────────────────────────────────────

export const getSignInActivity = cache(async (days = 30) =>
  settle(async () => {
    const [counts, series] = await Promise.all([
      db.execute(sql`
        SELECT
          COUNT(*) FILTER (WHERE last_sign_in_at >= NOW() - INTERVAL '1 day')::int   AS d1,
          COUNT(*) FILTER (WHERE last_sign_in_at >= NOW() - INTERVAL '7 days')::int  AS d7,
          COUNT(*) FILTER (WHERE last_sign_in_at >= NOW() - INTERVAL '30 days')::int AS d30,
          COALESCE(SUM(sign_in_count), 0)::int                                       AS total_sign_ins
        FROM community_users
      `),
      db.execute(sql`
        SELECT
          date_trunc('day', last_sign_in_at AT TIME ZONE 'UTC') AS day,
          COUNT(*)::int AS count
        FROM community_users
        WHERE last_sign_in_at >= NOW() - INTERVAL '${sql.raw(String(days))} days'
        GROUP BY 1
        ORDER BY 1 ASC
      `),
    ]);
    const c = counts.rows[0] as { d1: number; d7: number; d30: number; total_sign_ins: number };
    return {
      last24h: c.d1,
      last7d: c.d7,
      last30d: c.d30,
      totalSignIns: c.total_sign_ins,
      series: series.rows as { day: string; count: number }[],
    };
  })
);

// ── Users table ─────────────────────────────────────────────────────────────

export const USERS_PAGE_SIZE = 50;
export type UserSort = "last" | "joined";

export interface AdminUserRow {
  id: string;
  name: string | null;
  avatarUrl: string | null;
  login: string | null;
  createdAt: Date;
  email: string | null;
  provider: string | null;
  lastSignInAt: Date | null;
  signInCount: number | null;
}

export interface CreationCounts {
  posts: number;
  cityFeeds: number | null;  // null = table unavailable
  datasets: number | null;
}

const legacyUserColumns = {
  id: users.id,
  name: users.name,
  avatarUrl: users.avatarUrl,
  login: users.githubLogin,
  createdAt: users.createdAt,
};

const fullUserColumns = {
  ...legacyUserColumns,
  email: users.email,
  provider: users.provider,
  lastSignInAt: users.lastSignInAt,
  signInCount: users.signInCount,
};

/** Fill the sign-in fields with nulls when 0003 has not been applied. */
function asLegacyRow(r: {
  id: string; name: string | null; avatarUrl: string | null; login: string | null; createdAt: Date;
}): AdminUserRow {
  return { ...r, email: null, provider: null, lastSignInAt: null, signInCount: null };
}

export async function getUsersPage(page: number, sort: UserSort) {
  const offset = (page - 1) * USERS_PAGE_SIZE;
  const [[totalRow], full] = await Promise.all([
    db.select({ total: count() }).from(users),
    settle(() =>
      db
        .select(fullUserColumns)
        .from(users)
        .orderBy(
          ...(sort === "last"
            ? [sql`${users.lastSignInAt} DESC NULLS LAST`, desc(users.createdAt)]
            : [desc(users.createdAt)])
        )
        .limit(USERS_PAGE_SIZE)
        .offset(offset)
    ),
  ]);

  let rows: AdminUserRow[];
  let signInReady = true;
  if (full.ok) {
    rows = full.data;
  } else {
    signInReady = false;
    const legacy = await db
      .select(legacyUserColumns)
      .from(users)
      .orderBy(desc(users.createdAt))
      .limit(USERS_PAGE_SIZE)
      .offset(offset);
    rows = legacy.map(asLegacyRow);
  }

  const counts = await getCreationCounts(rows.map((r) => r.id));
  return { rows, counts, total: totalRow?.total ?? 0, signInReady };
}

async function getCreationCounts(ids: string[]): Promise<Map<string, CreationCounts>> {
  const out = new Map<string, CreationCounts>();
  if (ids.length === 0) return out;

  const [postCounts, feedCounts, datasetCounts] = await Promise.all([
    db
      .select({ userId: posts.userId, n: count() })
      .from(posts)
      .where(inArray(posts.userId, ids))
      .groupBy(posts.userId),
    settle(() =>
      db
        .select({ userId: cityFeeds.userId, n: count() })
        .from(cityFeeds)
        .where(inArray(cityFeeds.userId, ids))
        .groupBy(cityFeeds.userId)
    ),
    settle(() =>
      db
        .select({ userId: datasets.ownerId, n: count() })
        .from(datasets)
        .where(inArray(datasets.ownerId, ids))
        .groupBy(datasets.ownerId)
    ),
  ]);

  const toMap = (rows: { userId: string; n: number }[]) =>
    new Map(rows.map((r) => [r.userId, r.n]));
  const p = toMap(postCounts);
  const f = feedCounts.ok ? toMap(feedCounts.data) : null;
  const d = datasetCounts.ok ? toMap(datasetCounts.data) : null;

  for (const id of ids) {
    out.set(id, {
      posts: p.get(id) ?? 0,
      cityFeeds: f ? (f.get(id) ?? 0) : null,
      datasets: d ? (d.get(id) ?? 0) : null,
    });
  }
  return out;
}

// ── Single user ─────────────────────────────────────────────────────────────

export async function getUserDetail(id: string) {
  const full = await settle(() =>
    db.select(fullUserColumns).from(users).where(eq(users.id, id)).limit(1)
  );
  let user: AdminUserRow | undefined;
  let signInReady = true;
  if (full.ok) {
    user = full.data[0];
  } else {
    signInReady = false;
    const [legacy] = await db
      .select(legacyUserColumns)
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    user = legacy ? asLegacyRow(legacy) : undefined;
  }
  if (!user) return null;

  const [userPosts, userFeeds, userDatasets] = await Promise.all([
    db
      .select({
        id: posts.id,
        title: posts.title,
        routeType: posts.routeType,
        stopCount: posts.stopCount,
        likesCount: posts.likesCount,
        createdAt: posts.createdAt,
      })
      .from(posts)
      .where(eq(posts.userId, id))
      .orderBy(desc(posts.createdAt)),
    settle(() =>
      db
        .select({
          id: cityFeeds.id,
          name: cityFeeds.name,
          agency: cityFeeds.agency,
          color: cityFeeds.color,
          byteSize: cityFeeds.byteSize,
          createdAt: cityFeeds.createdAt,
        })
        .from(cityFeeds)
        .where(eq(cityFeeds.userId, id))
        .orderBy(desc(cityFeeds.createdAt))
    ),
    settle(() =>
      db
        .select({
          id: datasets.id,
          name: datasets.name,
          status: datasets.status,
          createdAt: datasets.createdAt,
        })
        .from(datasets)
        .where(eq(datasets.ownerId, id))
        .orderBy(desc(datasets.createdAt))
    ),
  ]);

  return { user, signInReady, posts: userPosts, cityFeeds: userFeeds, datasets: userDatasets };
}

// ── Ingestion latency ───────────────────────────────────────────────────────

export interface IngestionLatency {
  sampleSize: number;
  p50Ms: number | null;
  p95Ms: number | null;
  recent: {
    jobId: string;
    datasetName: string | null;
    status: string;
    durationMs: number | null;
    finishedAt: string | null;
  }[];
}

export const getIngestionLatency = cache(async () =>
  settle<IngestionLatency>(async () => {
    const [summary, recent] = await Promise.all([
      db.execute(sql`
        SELECT
          COUNT(*)::int AS n,
          percentile_cont(0.5)  WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM finished_at - started_at) * 1000) AS p50,
          percentile_cont(0.95) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM finished_at - started_at) * 1000) AS p95
        FROM ingestion_jobs
        WHERE status = 'succeeded'
          AND started_at IS NOT NULL
          AND finished_at IS NOT NULL
          AND finished_at >= NOW() - INTERVAL '30 days'
      `),
      db.execute(sql`
        SELECT
          j.id AS job_id,
          d.name AS dataset_name,
          j.status,
          (EXTRACT(EPOCH FROM j.finished_at - j.started_at) * 1000)::int AS duration_ms,
          j.finished_at
        FROM ingestion_jobs j
        LEFT JOIN datasets d ON d.id = j.dataset_id
        WHERE j.finished_at IS NOT NULL
        ORDER BY j.finished_at DESC
        LIMIT 10
      `),
    ]);
    const s = summary.rows[0] as { n: number; p50: number | null; p95: number | null };
    return {
      sampleSize: s.n,
      p50Ms: s.p50 == null ? null : Math.round(Number(s.p50)),
      p95Ms: s.p95 == null ? null : Math.round(Number(s.p95)),
      recent: (recent.rows as {
        job_id: string; dataset_name: string | null; status: string;
        duration_ms: number | null; finished_at: string | null;
      }[]).map((r) => ({
        jobId: r.job_id,
        datasetName: r.dataset_name,
        status: r.status,
        durationMs: r.duration_ms,
        finishedAt: r.finished_at,
      })),
    };
  })
);
