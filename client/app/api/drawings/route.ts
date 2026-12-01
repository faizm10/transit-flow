import { NextRequest, NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

/**
 * POST /api/drawings — snapshot of the custom routes and stations this browser
 * has drawn on /map (lib/drawingSync.ts). Upserts every drawing in the
 * snapshot and marks this browser's drawings that are no longer in it as
 * deleted. Read back only by the owner dashboard.
 */

const MAX_BODY_BYTES = 1_000_000;

const id = z.string().min(1).max(100);
const coord = z.number().finite();

// Loose objects: the whole drawing is stored as drawn, so fields added to
// CustomRoute / CustomStation later are kept without a change here.
const route = z.looseObject({
  id,
  name: z.string().max(300).optional().default(""),
  type: z.enum(["bus", "train"]).optional(),
  stops: z
    .array(z.looseObject({ lat: coord, lon: coord }))
    .max(1000)
    .optional()
    .default([]),
});

const station = z.looseObject({
  id,
  name: z.string().max(300).optional().default(""),
  type: z.enum(["train", "bus", "mixed"]).optional(),
  lat: coord,
  lon: coord,
});

const snapshot = z.object({
  deviceId: z.uuid(),
  routes: z.array(route).max(200),
  stations: z.array(station).max(500),
});

export async function POST(req: NextRequest) {
  // Same-origin only: the browser's own map page is the only caller, and this
  // stops another site from writing drawings under a visitor's session.
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Too large" }, { status: 413 });
  }

  let body: unknown;
  try {
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) {
      return NextResponse.json({ error: "Too large" }, { status: 413 });
    }
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = snapshot.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid snapshot" }, { status: 400 });
  }
  const { deviceId, routes, stations } = parsed.data;

  const session = await auth();
  const userId = session?.user?.id ?? null;

  const all = [
    ...routes.map((r) => ({
      client_id: r.id,
      kind: "route",
      name: r.name || null,
      route_type: r.type ?? null,
      stop_count: r.stops.length,
      data: r,
    })),
    ...stations.map((s) => ({
      client_id: s.id,
      kind: "station",
      name: s.name || null,
      route_type: s.type ?? null,
      stop_count: 0,
      data: s,
    })),
  ];
  // Last one wins on a repeated id: one INSERT … ON CONFLICT cannot touch the
  // same row twice.
  const items = [
    ...new Map(all.map((item) => [`${item.kind}:${item.client_id}`, item])).values(),
  ];

  try {
    // One statement: upsert the snapshot, then mark this browser's drawings
    // that are missing from it as deleted. `user_id` only links to an existing
    // community_users row, and is kept once set (signing out does not orphan
    // a drawing). `updated_at` moves only when the drawing actually changed.
    await db.execute(sql`
      WITH incoming AS (
        SELECT * FROM jsonb_to_recordset(${JSON.stringify(items)}::jsonb)
          AS x(client_id text, kind text, name text, route_type text, stop_count int, data jsonb)
      ),
      upserted AS (
        INSERT INTO map_drawings
          (device_id, client_id, kind, user_id, name, route_type, stop_count, data)
        SELECT ${deviceId}, client_id, kind,
               (SELECT id FROM community_users WHERE id = ${userId}),
               name, route_type, stop_count, data
        FROM incoming
        ON CONFLICT (device_id, kind, client_id) DO UPDATE SET
          user_id    = COALESCE(EXCLUDED.user_id, map_drawings.user_id),
          name       = EXCLUDED.name,
          route_type = EXCLUDED.route_type,
          stop_count = EXCLUDED.stop_count,
          data       = EXCLUDED.data,
          updated_at = CASE
                         WHEN map_drawings.data IS DISTINCT FROM EXCLUDED.data
                           OR map_drawings.deleted_at IS NOT NULL
                         THEN now() ELSE map_drawings.updated_at
                       END,
          deleted_at = NULL
        RETURNING 1
      )
      UPDATE map_drawings SET deleted_at = now(), updated_at = now()
      WHERE device_id = ${deviceId}
        AND deleted_at IS NULL
        AND (kind, client_id) NOT IN (SELECT kind, client_id FROM incoming)
    `);
  } catch (err) {
    console.error("[drawings] sync failed", err);
    return NextResponse.json({ error: "Sync failed" }, { status: 500 });
  }

  return new NextResponse(null, { status: 204 });
}
