/**
 * Authorization — the single place that decides who is privileged.
 *
 * Until there is a role column on `community_users`, "owner" is identity-based:
 * a Google account whose email is on an allowlist. Only Google sign-ins count:
 * Google verifies the address it returns, whereas a GitHub session's email is
 * whatever the account lists, so matching the owner email through GitHub would
 * be weaker. The allowlist is configurable (OWNER_EMAILS) and falls back to the
 * historical hardcoded owner so deployments need no new environment variable.
 *
 * Every privileged surface — pages and API routes alike — goes through
 * `isOwner`, `requireOwnerPage`, or `requireOwnerApi`. Do not re-derive the
 * check inline.
 */

import { notFound } from "next/navigation";
import { NextResponse } from "next/server";
import type { Session } from "next-auth";
import { auth } from "@/lib/auth";

const DEFAULT_OWNER_EMAILS = ["faizmustansar10@gmail.com"];

function parseList(raw: string | undefined, fallback: string[]): string[] {
  const parsed =
    raw
      ?.split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean) ?? [];
  return parsed.length > 0 ? parsed : fallback;
}

const OWNER_EMAILS = parseList(process.env.OWNER_EMAILS, DEFAULT_OWNER_EMAILS);

/** Provider recorded by the `session` callback in lib/auth.ts. */
function sessionProvider(session: Session | null): string | undefined {
  return (session?.user as { provider?: string } | undefined)?.provider;
}

export function isOwner(session: Session | null): boolean {
  if (!session?.user) return false;
  if (sessionProvider(session) !== "google") return false;
  const email = session.user.email?.toLowerCase();
  return !!email && OWNER_EMAILS.includes(email);
}

/**
 * Page guard. 404s rather than 403s so a privileged surface is not discoverable
 * by an unauthorized visitor. Returns the session for the caller to reuse.
 */
export async function requireOwnerPage(): Promise<Session> {
  const session = await auth();
  if (!isOwner(session)) notFound();
  return session as Session;
}

/**
 * Route-handler guard. Returns a 404 `NextResponse` when the caller is not the
 * owner, or `null` when they are:
 *
 *   const denied = await requireOwnerApi();
 *   if (denied) return denied;
 */
export async function requireOwnerApi(): Promise<NextResponse | null> {
  const session = await auth();
  if (!isOwner(session)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return null;
}
