-- ═══════════════════════════════════════════════════════════════════════════
-- 0003 — Sign-in activity on community_users
--
-- Additive and safe to re-run. Apply through the Neon SQL editor.
-- Applied to production 2026-11-29.
--
-- Why: before lib/identity.ts, Auth.js (no adapter) gave every OAuth sign-in a
-- fresh random UUID as the JWT `sub`, so one person accumulated one
-- community_users row per sign-in. The app now keys users on the provider
-- account id (the bare GitHub numeric id, or "google:<sub>") and records each
-- sign-in here. The legacy rows are folded into the stable row on sign-in by
-- lib/legacyClaim.ts, so this file is schema only: migrations run in order
-- against a bare database in the worker's integration test, and must not
-- touch tables they don't create.
-- ═══════════════════════════════════════════════════════════════════════════


-- ── Part A — sign-in columns (deploy-order independent) ────────────────────
-- The app works before this runs (sign-ins still create the user row, just
-- without activity); the admin dashboard shows a notice until it is applied.

BEGIN;

ALTER TABLE "community_users" ADD COLUMN IF NOT EXISTS "email" text;
ALTER TABLE "community_users" ADD COLUMN IF NOT EXISTS "provider" text;
ALTER TABLE "community_users" ADD COLUMN IF NOT EXISTS "last_sign_in_at" timestamp with time zone;
ALTER TABLE "community_users" ADD COLUMN IF NOT EXISTS "sign_in_count" integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS "community_users_last_sign_in_idx"
  ON "community_users" ("last_sign_in_at" DESC NULLS LAST);

COMMIT;
