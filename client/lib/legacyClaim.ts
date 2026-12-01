/**
 * Claiming legacy community_users rows on sign-in.
 *
 * Before lib/identity.ts, every OAuth sign-in got a fresh random UUID as its
 * user id, so one person could own several community_users rows, each holding
 * some of their posts / likes / comments / city feeds / datasets. On sign-in we
 * fold those rows into the person's stable row:
 *
 *  - GitHub: legacy rows with the same github_login (what 0003 Part B does).
 *  - Google: legacy rows saved no email or Google id, so match on the exact
 *    profile-picture URL *and* display name. Google serves a per-account
 *    picture URL, so both matching is a strong signal; if either changed since
 *    the legacy row was written, nothing is claimed.
 *
 * Pure SQL builders with no imports, so they can be exercised against a real
 * database inside a rolled-back transaction.
 */

/** Ids minted by Auth.js before the identity fix: a random v4-style UUID. */
export const LEGACY_ID_PATTERN =
  "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$";

export interface ClaimIdentity {
  stableId: string;
  provider: string;
  githubLogin: string | null;
  name: string | null;
  avatarUrl: string | null;
}

export interface Statement {
  text: string;
  params: unknown[];
}

/** SELECT returning `id` for each legacy row this person can claim, or null when nothing could match. */
export function findLegacyRowsQuery(who: ClaimIdentity): Statement | null {
  if (who.provider === "github" && who.githubLogin) {
    return {
      text: `SELECT id FROM community_users
             WHERE id ~ $1 AND id <> $2 AND lower(github_login) = lower($3)`,
      params: [LEGACY_ID_PATTERN, who.stableId, who.githubLogin],
    };
  }
  if (who.provider === "google" && who.name && who.avatarUrl) {
    return {
      text: `SELECT id FROM community_users
             WHERE id ~ $1 AND id <> $2 AND github_login IS NULL
               AND avatar_url = $3 AND name = $4`,
      params: [LEGACY_ID_PATTERN, who.stableId, who.avatarUrl, who.name],
    };
  }
  return null;
}

/**
 * Statements that move everything owned by `legacyIds` onto `stableId` and
 * delete the legacy rows. Run them in one transaction; `stableId` must exist.
 */
export function claimStatements(stableId: string, legacyIds: string[]): Statement[] {
  const both = [stableId, legacyIds];
  return [
    { text: `UPDATE community_posts    SET user_id = $1 WHERE user_id = ANY($2::text[])`, params: both },
    { text: `UPDATE community_comments SET user_id = $1 WHERE user_id = ANY($2::text[])`, params: both },
    // Likes are keyed (post_id, user_id): copy one like per post onto the
    // stable row (skipping posts it already likes), then drop the legacy ones.
    {
      text: `INSERT INTO community_likes (post_id, user_id, created_at)
             SELECT post_id, $1, MIN(created_at) FROM community_likes
             WHERE user_id = ANY($2::text[]) GROUP BY post_id
             ON CONFLICT (post_id, user_id) DO NOTHING`,
      params: both,
    },
    { text: `DELETE FROM community_likes WHERE user_id = ANY($1::text[])`, params: [legacyIds] },
    // Collapsing duplicate likes changes the real count; fix any that drifted.
    {
      text: `UPDATE community_posts p SET likes_count = c.n
             FROM (SELECT post_id, COUNT(*)::int AS n FROM community_likes
                   WHERE post_id IN (SELECT post_id FROM community_likes WHERE user_id = $1)
                   GROUP BY post_id) c
             WHERE p.id = c.post_id AND p.likes_count <> c.n`,
      params: [stableId],
    },
    { text: `UPDATE city_feeds SET user_id  = $1 WHERE user_id  = ANY($2::text[])`, params: both },
    { text: `UPDATE datasets   SET owner_id = $1 WHERE owner_id = ANY($2::text[])`, params: both },
    { text: `UPDATE map_drawings SET user_id = $1 WHERE user_id = ANY($2::text[])`, params: both },
    // Keep the earliest join date.
    {
      text: `UPDATE community_users SET created_at = LEAST(created_at,
               (SELECT MIN(created_at) FROM community_users WHERE id = ANY($2::text[])))
             WHERE id = $1`,
      params: both,
    },
    { text: `DELETE FROM community_users WHERE id = ANY($1::text[])`, params: [legacyIds] },
  ];
}
