/**
 * Stable user identity.
 *
 * Without a database adapter, Auth.js assigns `user.id = crypto.randomUUID()`
 * on every OAuth sign-in (@auth/core lib/actions/callback/oauth/callback.js)
 * and uses it as the JWT `sub`. Left alone, that makes `session.user.id` a new
 * value each sign-in, so one person becomes many `community_users` rows.
 *
 * The provider's own account id is the stable key. GitHub ids stay bare,
 * because that is what every existing comment and the owner tooling expect;
 * other providers are namespaced so their ids can never collide with GitHub's.
 */

export function stableUserId(account: {
  provider: string;
  providerAccountId: string;
}): string {
  return account.provider === "github"
    ? account.providerAccountId
    : `${account.provider}:${account.providerAccountId}`;
}
