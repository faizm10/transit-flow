"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

interface SessionUser {
  name?: string | null;
}

const link =
  "text-sm text-[var(--landing-muted)] outline-offset-2 transition-colors hover:text-[var(--landing-ink)] focus-visible:ring-2 focus-visible:ring-[var(--landing-accent)]";

/**
 * Client component — fetches /api/auth/session after hydration so the header
 * works on both static (map, about, landing) and dynamic (community, account) pages.
 */
export default function HeaderUserSection() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    fetch("/api/auth/session")
      .then((r) => r.json())
      .then((data: { user?: SessionUser }) => {
        setUser(data?.user ?? null);
        setReady(true);
      })
      .catch(() => setReady(true));
  }, []);

  if (!ready) {
    return <span className="inline-block h-5 w-12" aria-hidden />;
  }

  if (user) {
    return (
      <Link
        href="/account"
        aria-label={`Account — ${user.name ?? "signed in"}`}
        className={`${link} max-w-[9rem] truncate`}
      >
        {user.name ?? "Account"}
      </Link>
    );
  }

  return (
    <Link href="/auth/signin" className={link}>
      Sign in
    </Link>
  );
}
