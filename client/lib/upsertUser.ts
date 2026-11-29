import type { Session } from "next-auth";
import { sql } from "drizzle-orm";
import { neon } from "@neondatabase/serverless";
import { db } from "@/lib/db";
import { claimStatements, findLegacyRowsQuery } from "@/lib/legacyClaim";

type SessionUser = Session["user"] & { login?: string };

/**
 * Syncs the authenticated user into the community_users table.
 * Called at the start of every write handler (post, like, comment).
 *
 * Raw SQL on purpose: a drizzle insert names *every* column in the schema
 * (unspecified ones as `default`), so it would fail in production until
 * drizzle/0003_admin_sign_ins.sql adds the sign-in columns. This statement
 * only touches the original four columns and works either side of that DDL.
 */
export async function upsertUser(session: Session): Promise<void> {
  const user = session.user as SessionUser;
  if (!user?.id) return;

  await db.execute(sql`
    INSERT INTO community_users (id, name, avatar_url, github_login)
    VALUES (${user.id}, ${user.name ?? null}, ${user.image ?? null}, ${user.login ?? null})
    ON CONFLICT (id) DO UPDATE SET
      name         = EXCLUDED.name,
      avatar_url   = EXCLUDED.avatar_url,
      github_login = EXCLUDED.github_login
  `);
}

export interface SignInRecord {
  id: string;
  name: string | null;
  avatarUrl: string | null;
  githubLogin: string | null;
  email: string | null;
  provider: string;
}

/** Postgres `undefined_column` — the sign-in DDL has not been applied yet. */
function isUndefinedColumn(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "42703" || e?.cause?.code === "42703";
}

/**
 * Records a sign-in: upserts the user and bumps `sign_in_count` /
 * `last_sign_in_at`. Called from the Auth.js `signIn` event, so it must never
 * throw — a failed write here must not stop someone signing in.
 */
export async function recordSignIn(rec: SignInRecord): Promise<void> {
  try {
    await db.execute(sql`
      INSERT INTO community_users
        (id, name, avatar_url, github_login, email, provider, last_sign_in_at, sign_in_count)
      VALUES
        (${rec.id}, ${rec.name}, ${rec.avatarUrl}, ${rec.githubLogin}, ${rec.email}, ${rec.provider}, NOW(), 1)
      ON CONFLICT (id) DO UPDATE SET
        name            = EXCLUDED.name,
        avatar_url      = EXCLUDED.avatar_url,
        github_login    = COALESCE(EXCLUDED.github_login, community_users.github_login),
        email           = COALESCE(EXCLUDED.email, community_users.email),
        provider        = EXCLUDED.provider,
        last_sign_in_at = NOW(),
        sign_in_count   = community_users.sign_in_count + 1
    `);
  } catch (err) {
    if (!isUndefinedColumn(err)) {
      console.error("[recordSignIn] failed", err);
      return;
    }
    // Columns not migrated yet: still capture the user, minus the activity.
    try {
      await db.execute(sql`
        INSERT INTO community_users (id, name, avatar_url, github_login)
        VALUES (${rec.id}, ${rec.name}, ${rec.avatarUrl}, ${rec.githubLogin})
        ON CONFLICT (id) DO UPDATE SET
          name         = EXCLUDED.name,
          avatar_url   = EXCLUDED.avatar_url,
          github_login = COALESCE(EXCLUDED.github_login, community_users.github_login)
      `);
    } catch (fallbackErr) {
      console.error("[recordSignIn] fallback failed", fallbackErr);
      return;
    }
  }

  await claimLegacyRows(rec);
}

/**
 * Folds this person's pre-identity-fix rows into their stable row (see
 * lib/legacyClaim.ts). Runs after the stable row is written, in a single
 * transaction, and never throws: a failed claim leaves the legacy rows as they
 * were and is retried on the next sign-in.
 */
async function claimLegacyRows(rec: SignInRecord): Promise<void> {
  const url = process.env.DATABASE_URL;
  const find = findLegacyRowsQuery({
    stableId: rec.id,
    provider: rec.provider,
    githubLogin: rec.githubLogin,
    name: rec.name,
    avatarUrl: rec.avatarUrl,
  });
  if (!url || !find) return;

  try {
    const client = neon(url);
    const rows = (await client.query(find.text, find.params)) as { id: string }[];
    if (rows.length === 0) return;
    const legacyIds = rows.map((r) => r.id);
    await client.transaction(
      claimStatements(rec.id, legacyIds).map((s) => client.query(s.text, s.params)),
    );
    console.info(`[recordSignIn] claimed ${legacyIds.length} legacy row(s) for ${rec.provider} user`);
  } catch (err) {
    console.error("[recordSignIn] legacy claim failed", err);
  }
}
