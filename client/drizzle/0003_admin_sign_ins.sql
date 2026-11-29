-- ═══════════════════════════════════════════════════════════════════════════
-- 0003 — Sign-in activity on community_users + stable-identity cleanup
--
-- Apply through the Neon SQL editor. Part A is additive and safe to re-run.
-- Part B is safe to re-run too, but it moves rows and deletes duplicates:
-- run the PREVIEW query first and read what it will merge.
--
-- Why: before lib/identity.ts, Auth.js (no adapter) gave every OAuth sign-in a
-- fresh random UUID as the JWT `sub`, so one person accumulated one
-- community_users row per sign-in, and their posts / likes / comments / city
-- feeds / datasets were split across those rows. The app now keys users on the
-- provider account id: the bare GitHub numeric id, or "google:<sub>".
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


-- ── Part B — merge legacy random-UUID rows into the stable GitHub row ──────
-- Superseded: recordSignIn now claims legacy rows on every sign-in, for GitHub
-- (by github_login) and Google (by exact avatar URL + name); see
-- lib/legacyClaim.ts. Kept for reference. Applied to prod 2026-11-29.
-- Matches on github_login, so it covers GitHub users only. A user's stable
-- row exists once they have signed in after the identity fix deployed; until
-- then their legacy rows are left alone, so re-run this periodically.
--
-- Legacy Google rows have no github_login and nothing else reliable to match
-- on, so they are not touched. List them with:
--   SELECT id, name, created_at FROM community_users
--   WHERE github_login IS NULL
--     AND id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

-- PREVIEW (read-only): what Part B would merge.
--   SELECT c.github_login, c.id AS stable_id, l.id AS legacy_id, l.created_at
--   FROM community_users c
--   JOIN community_users l
--     ON l.github_login = c.github_login AND l.id <> c.id
--   WHERE c.id ~ '^[0-9]+$'
--     AND l.id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
--   ORDER BY c.github_login, l.created_at;

BEGIN;

CREATE TEMP TABLE _user_merge ON COMMIT DROP AS
SELECT l.id AS legacy_id, c.id AS stable_id
FROM community_users c
JOIN community_users l
  ON l.github_login = c.github_login AND l.id <> c.id
WHERE c.id ~ '^[0-9]+$'
  AND l.id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

UPDATE community_posts    t SET user_id  = m.stable_id FROM _user_merge m WHERE t.user_id  = m.legacy_id;
UPDATE community_comments t SET user_id  = m.stable_id FROM _user_merge m WHERE t.user_id  = m.legacy_id;

-- Likes are keyed (post_id, user_id): drop a legacy like the stable row
-- already has for the same post, then move the rest.
DELETE FROM community_likes t
USING _user_merge m
WHERE t.user_id = m.legacy_id
  AND EXISTS (
    SELECT 1 FROM community_likes s
    WHERE s.post_id = t.post_id AND s.user_id = m.stable_id
  );
UPDATE community_likes t SET user_id = m.stable_id FROM _user_merge m WHERE t.user_id = m.legacy_id;

-- The dropped duplicates were counted in likes_count; recount where it drifted.
UPDATE community_posts p
SET likes_count = c.n
FROM (
  SELECT p2.id, COUNT(l.post_id)::int AS n
  FROM community_posts p2
  LEFT JOIN community_likes l ON l.post_id = p2.id
  GROUP BY p2.id
) c
WHERE p.id = c.id AND p.likes_count <> c.n;

-- These two tables exist only once 0000 / 0001 are applied.
DO $$
BEGIN
  IF to_regclass('public.city_feeds') IS NOT NULL THEN
    UPDATE city_feeds t SET user_id = m.stable_id FROM _user_merge m WHERE t.user_id = m.legacy_id;
  END IF;
  IF to_regclass('public.datasets') IS NOT NULL THEN
    UPDATE datasets t SET owner_id = m.stable_id FROM _user_merge m WHERE t.owner_id = m.legacy_id;
  END IF;
END $$;

-- Keep the earliest join date on the surviving row.
UPDATE community_users c
SET created_at = sub.first_seen
FROM (
  SELECT m.stable_id, MIN(u.created_at) AS first_seen
  FROM _user_merge m JOIN community_users u ON u.id = m.legacy_id
  GROUP BY m.stable_id
) sub
WHERE c.id = sub.stable_id AND sub.first_seen < c.created_at;

DELETE FROM community_users u USING _user_merge m WHERE u.id = m.legacy_id;

COMMIT;
