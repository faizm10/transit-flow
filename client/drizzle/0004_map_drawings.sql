-- ═══════════════════════════════════════════════════════════════════════════
-- 0004 — Map drawings
--
-- Additive and safe to re-run. Apply through the Neon SQL editor.
--
-- Why: custom routes and stations drawn on /map live in the browser's
-- localStorage. The map now syncs a snapshot of them here (POST /api/drawings)
-- so the admin dashboard can show what people have drawn, signed in or not.
--
-- A row is one drawing from one browser. `device_id` is a random id the browser
-- keeps in localStorage; `user_id` is set while the browser is signed in and
-- kept afterwards. A drawing removed from the browser keeps its row with
-- `deleted_at` set.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

CREATE TABLE IF NOT EXISTS "map_drawings" (
  "device_id"  text NOT NULL,
  "client_id"  text NOT NULL,
  "kind"       text NOT NULL,
  "user_id"    text REFERENCES "community_users"("id") ON DELETE SET NULL,
  "name"       text,
  "route_type" text,
  "stop_count" integer NOT NULL DEFAULT 0,
  "data"       jsonb NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  "deleted_at" timestamp with time zone,
  CONSTRAINT "map_drawings_pk" PRIMARY KEY ("device_id", "kind", "client_id"),
  CONSTRAINT "map_drawings_kind_check" CHECK ("kind" IN ('route', 'station'))
);

CREATE INDEX IF NOT EXISTS "map_drawings_updated_idx"
  ON "map_drawings" ("updated_at" DESC);
CREATE INDEX IF NOT EXISTS "map_drawings_user_idx"
  ON "map_drawings" ("user_id") WHERE "user_id" IS NOT NULL;

COMMIT;
