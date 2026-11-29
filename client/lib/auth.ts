import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";
import Google from "next-auth/providers/google";
import { stableUserId } from "@/lib/identity";
import { recordSignIn } from "@/lib/upsertUser";

export const { auth, handlers, signIn, signOut } = NextAuth({
  pages: {
    signIn: "/auth/signin",
  },
  providers: [
    GitHub({
      clientId: process.env.AUTH_GITHUB_ID!,
      clientSecret: process.env.AUTH_GITHUB_SECRET!,
    }),
    Google({
      clientId: process.env.AUTH_GOOGLE_ID!,
      clientSecret: process.env.AUTH_GOOGLE_SECRET!,
    }),
  ],
  session: { strategy: "jwt" },
  events: {
    async signIn({ user, account, profile }) {
      if (!account?.providerAccountId) return;
      const p = (profile ?? {}) as { login?: string; avatar_url?: string };
      await recordSignIn({
        id: stableUserId(account),
        name: user.name ?? null,
        avatarUrl: p.avatar_url ?? user.image ?? null,
        githubLogin: p.login ?? null,
        email: user.email ?? null,
        provider: account.provider,
      });
    },
  },
  callbacks: {
    jwt({ token, account, profile }) {
      // Auth.js gives OAuth users a fresh random id per sign-in when there is
      // no adapter; key the session on the provider account id instead so the
      // same person maps to the same community_users row every time.
      if (account?.providerAccountId) {
        token.sub = stableUserId(account);
        token.provider = account.provider;
      } else if (!token.provider) {
        // A session issued before that fix: its `sub` is a random UUID and
        // sessions roll forward on use, so it would never pick up a stable id.
        // Returning null clears the cookie; the next sign-in mints a stable id
        // and claims the old rows (lib/legacyClaim.ts).
        return null;
      }
      // Persist GitHub login handle and avatar into the JWT on first sign-in
      if (profile) {
        const p = profile as { login?: string; avatar_url?: string };
        if (p.login) token.login = p.login;
        if (p.avatar_url) token.picture = p.avatar_url;
      }
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        // Stable provider account id (see lib/identity.ts): bare GitHub id, or
        // "google:<sub>" for Google.
        session.user.id = token.sub!;
        const u = session.user as typeof session.user & { login?: string; provider?: string };
        u.login = token.login as string | undefined;
        // Which OAuth provider this session came from; lib/authz.ts uses it to
        // accept the owner only through Google.
        u.provider = token.provider as string | undefined;
      }
      return session;
    },
  },
});
