import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { AdminUserRow, CreationCounts, UserSort } from "@/lib/dashboardStats";
import { USERS_PAGE_SIZE } from "@/lib/dashboardStats";
import { formatRelativeTime, formatTimestamp } from "@/lib/format";
import { Notice, Panel, UserAvatar } from "./Section";

interface Props {
  rows: AdminUserRow[];
  counts: Map<string, CreationCounts>;
  total: number;
  page: number;
  sort: UserSort;
  signInReady: boolean;
}

const PROVIDER_LABEL: Record<string, string> = { github: "GitHub", google: "Google" };

function href(page: number, sort: UserSort) {
  const q = new URLSearchParams();
  if (page > 1) q.set("page", String(page));
  if (sort !== "last") q.set("sort", sort);
  const s = q.toString();
  return `/dashboard${s ? `?${s}` : ""}#users`;
}

function Count({ value }: { value: number | null }) {
  if (value === null) return <span className="text-gray-300" title="Table not migrated">—</span>;
  return <span className={value === 0 ? "text-gray-300" : "font-medium text-gray-800"}>{value}</span>;
}

export function UsersTable({ rows, counts, total, page, sort, signInReady }: Props) {
  const pageCount = Math.max(1, Math.ceil(total / USERS_PAGE_SIZE));
  const from = total === 0 ? 0 : (page - 1) * USERS_PAGE_SIZE + 1;
  const to = Math.min(page * USERS_PAGE_SIZE, total);

  const sortTab = (value: UserSort, label: string) => (
    <Link
      href={href(1, value)}
      aria-current={sort === value ? "true" : undefined}
      className={
        sort === value
          ? "rounded-md bg-white px-2.5 py-1 font-medium text-gray-900 shadow-sm"
          : "rounded-md px-2.5 py-1 text-gray-500 hover:text-gray-800"
      }
    >
      {label}
    </Link>
  );

  return (
    <Panel
      title="Users"
      description={`${total.toLocaleString()} total · showing ${from}–${to}`}
      action={
        signInReady ? (
          <nav aria-label="Sort users" className="flex rounded-lg bg-gray-100 p-0.5 text-xs">
            {sortTab("last", "Last sign-in")}
            {sortTab("joined", "Joined")}
          </nav>
        ) : undefined
      }
    >
      {!signInReady && (
        <div className="px-6 pt-4">
          <Notice title="Sign-in tracking isn't migrated yet">
            Run Part A of <code>client/drizzle/0003_admin_sign_ins.sql</code> in the Neon SQL
            editor to get last sign-in, sign-in count, email and provider. Sorted by join date
            until then.
          </Notice>
        </div>
      )}

      {rows.length === 0 ? (
        <p className="px-6 py-10 text-center text-sm text-gray-400">
          {total === 0 ? (
            "No users yet."
          ) : (
            <>
              No users on page {page}.{" "}
              <Link href={href(1, sort)} className="font-medium text-[#007A33] hover:underline">
                Back to page 1
              </Link>
            </>
          )}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <caption className="sr-only">
              Users, sorted by {sort === "last" && signInReady ? "last sign-in" : "join date"}
            </caption>
            <thead className="text-xs uppercase tracking-wide text-gray-400">
              <tr className="border-b border-gray-100">
                <th scope="col" className="px-6 py-2.5 font-medium">User</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Provider</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Joined</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Last sign-in</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Sign-ins</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Posts</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">City feeds</th>
                <th scope="col" className="px-6 py-2.5 text-right font-medium">Datasets</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {rows.map((u) => {
                const c = counts.get(u.id);
                const label = u.name ?? u.login ?? u.email ?? "Unknown";
                return (
                  <tr key={u.id} className="hover:bg-gray-50">
                    <td className="px-6 py-2.5">
                      <Link
                        href={`/dashboard/users/${encodeURIComponent(u.id)}`}
                        className="flex items-center gap-3 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#007A33]"
                      >
                        <UserAvatar name={label} avatarUrl={u.avatarUrl} />
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-gray-800 hover:text-[#007A33]">
                            {label}
                          </span>
                          <span className="block truncate text-xs text-gray-400">
                            {u.login ? `@${u.login}` : (u.email ?? u.id)}
                          </span>
                        </span>
                      </Link>
                    </td>
                    <td className="px-3 py-2.5 text-gray-500">
                      {u.provider ? (PROVIDER_LABEL[u.provider] ?? u.provider) : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-gray-500">
                      <time dateTime={new Date(u.createdAt).toISOString()} title={formatTimestamp(u.createdAt)}>
                        {new Date(u.createdAt).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" })}
                      </time>
                    </td>
                    <td className="px-3 py-2.5 text-gray-500">
                      {u.lastSignInAt ? (
                        <time dateTime={new Date(u.lastSignInAt).toISOString()} title={formatTimestamp(u.lastSignInAt)}>
                          {formatRelativeTime(u.lastSignInAt)}
                        </time>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      <Count value={u.signInCount} />
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums"><Count value={c?.posts ?? 0} /></td>
                    <td className="px-3 py-2.5 text-right tabular-nums"><Count value={c ? c.cityFeeds : null} /></td>
                    <td className="px-6 py-2.5 text-right tabular-nums"><Count value={c ? c.datasets : null} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pageCount > 1 && (
        <nav aria-label="Users pagination" className="flex items-center justify-between border-t border-gray-100 px-6 py-3 text-sm">
          {page > 1 ? (
            <Link href={href(page - 1, sort)} className="inline-flex items-center gap-1 text-gray-600 hover:text-gray-900">
              <ChevronLeft className="h-4 w-4" aria-hidden /> Previous
            </Link>
          ) : <span />}
          <span className="text-gray-400">Page {page} of {pageCount}</span>
          {page < pageCount ? (
            <Link href={href(page + 1, sort)} className="inline-flex items-center gap-1 text-gray-600 hover:text-gray-900">
              Next <ChevronRight className="h-4 w-4" aria-hidden />
            </Link>
          ) : <span />}
        </nav>
      )}
    </Panel>
  );
}
