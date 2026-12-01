import { cache } from "react";
import "server-only";
import { and, count, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { db, mapDrawings, users } from "@/lib/db";
import { settle } from "@/lib/dashboardStats";

/**
 * Owner-dashboard reads of `map_drawings` (drizzle/0004_map_drawings.sql).
 * Everything is wrapped in `settle` so the dashboard shows a notice instead of
 * failing while 0004 is not applied.
 */

export const DRAWINGS_PAGE_SIZE = 24;
export type DrawingFilter = "all" | "account" | "anon";

export interface DrawingRow {
  deviceId: string;
  clientId: string;
  kind: string;
  name: string | null;
  routeType: string | null;
  stopCount: number;
  data: unknown;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  userId: string | null;
  userName: string | null;
  userAvatar: string | null;
  userLogin: string | null;
}

const rowColumns = {
  deviceId: mapDrawings.deviceId,
  clientId: mapDrawings.clientId,
  kind: mapDrawings.kind,
  name: mapDrawings.name,
  routeType: mapDrawings.routeType,
  stopCount: mapDrawings.stopCount,
  data: mapDrawings.data,
  createdAt: mapDrawings.createdAt,
  updatedAt: mapDrawings.updatedAt,
  deletedAt: mapDrawings.deletedAt,
  userId: mapDrawings.userId,
  userName: users.name,
  userAvatar: users.avatarUrl,
  userLogin: users.githubLogin,
};

function filterWhere(filter: DrawingFilter) {
  if (filter === "account") return isNotNull(mapDrawings.userId);
  if (filter === "anon") return isNull(mapDrawings.userId);
  return undefined;
}

export const getDrawingTotals = cache(async () =>
  settle(async () => {
    const r = await db.execute(sql`
      SELECT
        COUNT(*) FILTER (WHERE kind = 'route'   AND deleted_at IS NULL)::int AS routes,
        COUNT(*) FILTER (WHERE kind = 'station' AND deleted_at IS NULL)::int AS stations,
        COUNT(*) FILTER (WHERE kind = 'route'   AND deleted_at IS NOT NULL)::int AS deleted_routes,
        COUNT(DISTINCT device_id)::int AS devices,
        COUNT(DISTINCT device_id) FILTER (WHERE user_id IS NULL)::int AS anon_devices,
        COUNT(DISTINCT user_id)::int AS accounts,
        COUNT(*) FILTER (WHERE kind = 'route' AND updated_at >= NOW() - INTERVAL '7 days')::int AS routes_7d
      FROM map_drawings
    `);
    const row = r.rows[0] as Record<string, number>;
    return {
      routes: row.routes,
      stations: row.stations,
      deletedRoutes: row.deleted_routes,
      devices: row.devices,
      anonDevices: row.anon_devices,
      accounts: row.accounts,
      routes7d: row.routes_7d,
    };
  })
);

/** Routes, newest change first, including deleted ones (flagged). */
export async function getDrawingsPage(page: number, filter: DrawingFilter) {
  return settle(async () => {
    const where = and(eq(mapDrawings.kind, "route"), filterWhere(filter));
    const [rows, [{ total }]] = await Promise.all([
      db
        .select(rowColumns)
        .from(mapDrawings)
        .leftJoin(users, eq(users.id, mapDrawings.userId))
        .where(where)
        .orderBy(desc(mapDrawings.updatedAt))
        .limit(DRAWINGS_PAGE_SIZE)
        .offset((page - 1) * DRAWINGS_PAGE_SIZE),
      db.select({ total: count() }).from(mapDrawings).where(where),
    ]);
    return { rows: rows as DrawingRow[], total };
  });
}

/** One drawing, plus everything else from the same browser (and account). */
export async function getDrawing(deviceId: string, kind: string, clientId: string) {
  const [drawing] = (await db
    .select(rowColumns)
    .from(mapDrawings)
    .leftJoin(users, eq(users.id, mapDrawings.userId))
    .where(
      and(
        eq(mapDrawings.deviceId, deviceId),
        eq(mapDrawings.kind, kind),
        eq(mapDrawings.clientId, clientId)
      )
    )
    .limit(1)) as DrawingRow[];
  if (!drawing) return null;

  const others = (await db
    .select(rowColumns)
    .from(mapDrawings)
    .leftJoin(users, eq(users.id, mapDrawings.userId))
    .where(
      sql`(${mapDrawings.deviceId} = ${deviceId}
           OR (${drawing.userId}::text IS NOT NULL AND ${mapDrawings.userId} = ${drawing.userId}))
          AND NOT (${mapDrawings.deviceId} = ${deviceId}
                   AND ${mapDrawings.kind} = ${kind}
                   AND ${mapDrawings.clientId} = ${clientId})`
    )
    .orderBy(desc(mapDrawings.updatedAt))
    .limit(100)) as DrawingRow[];

  return { drawing, others };
}

/** Everything a signed-in user has drawn, for the user detail page. */
export async function getUserDrawings(userId: string) {
  return settle(
    async () =>
      (await db
        .select(rowColumns)
        .from(mapDrawings)
        .leftJoin(users, eq(users.id, mapDrawings.userId))
        .where(eq(mapDrawings.userId, userId))
        .orderBy(desc(mapDrawings.updatedAt))) as DrawingRow[]
  );
}

/** Link to a drawing's dashboard page. */
export function drawingHref(d: Pick<DrawingRow, "deviceId" | "kind" | "clientId">): string {
  return `/dashboard/drawings/${encodeURIComponent(d.deviceId)}/${encodeURIComponent(d.kind)}/${encodeURIComponent(d.clientId)}`;
}
