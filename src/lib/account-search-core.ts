/**
 * Admin desk account search: filters and a page window. Pure + tests.
 * Builds the WHERE clause with numbered parameters (never user text in SQL).
 */

export type AccountFilter = "all" | "paid" | "banned" | "asked" | "new";

export const ACCOUNT_FILTERS: { id: AccountFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "new", label: "New 7d" },
  { id: "paid", label: "Paid" },
  { id: "asked", label: "Asked for plan" },
  { id: "banned", label: "Banned" },
];

export const PAGE_SIZE = 50;
export const MAX_OFFSET = 100_000;

export type AccountQuery = { q: string; filter: AccountFilter; offset: number };

export function parseAccountQuery(input: unknown): AccountQuery {
  const i = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const q = typeof i.q === "string" ? i.q.trim().replace(/\s+/g, " ").slice(0, 80) : "";
  const filter = ACCOUNT_FILTERS.some((f) => f.id === i.filter) ? (i.filter as AccountFilter) : "all";
  const offset = Math.min(MAX_OFFSET, Math.max(0, Math.floor(Number(i.offset) || 0)));
  return { q, filter, offset };
}

/** Escape LIKE wildcards so "%" or "_" typed by the admin match literally. */
export function likePattern(q: string): string {
  return `%${q.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** WHERE clause over `"user" u left join profiles p`, with its params starting at $1. */
export function accountWhere(query: Pick<AccountQuery, "q" | "filter">): { sql: string; params: string[] } {
  const parts: string[] = [];
  const params: string[] = [];
  if (query.q) {
    const handle = query.q.replace(/^@/, "");
    params.push(likePattern(query.q), likePattern(handle), query.q);
    parts.push(
      `(lower(u.email) like $1 escape '\\' or lower(u.name) like $1 escape '\\' or lower(coalesce(p.handle, '')) like $2 escape '\\' or lower(coalesce(p.display_name, '')) like $1 escape '\\' or u.id = $3)`,
    );
  }
  if (query.filter === "paid") parts.push(`(p.plan is not null and p.plan <> 'free' and (p.plan_expires_at is null or p.plan_expires_at > now()) and coalesce(p.role, '') <> 'admin')`);
  if (query.filter === "banned") parts.push(`p.banned = true`);
  if (query.filter === "asked") parts.push(`coalesce(p.requested_plan, '') <> ''`);
  if (query.filter === "new") parts.push(`u."createdAt" > now() - interval '7 days'`);
  return { sql: parts.length ? `where ${parts.join(" and ")}` : "", params };
}

export function pageLabel(offset: number, shown: number, total: number): string {
  if (!total) return "No accounts";
  if (shown >= total && offset === 0) return `${total.toLocaleString()} account${total === 1 ? "" : "s"}`;
  return `${(offset + 1).toLocaleString()}–${(offset + shown).toLocaleString()} of ${total.toLocaleString()}`;
}
