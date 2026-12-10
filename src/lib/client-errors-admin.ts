import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";

export type ClientErrorRow = {
  fingerprint: string;
  message: string;
  stack: string;
  source: string;
  url: string;
  userAgent: string;
  release: string;
  count: number;
  firstSeen: string;
  lastSeen: string;
};

async function requireAdmin(userId: string) {
  const sql = await getSql();
  const me = await sql<{ role: string }>`select role from profiles where user_id = ${userId}`;
  if (me[0]?.role !== "admin") throw new Error("Forbidden");
  return sql;
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v ?? ""));

/** Admin: crashes seen in the last N days, most recent first. */
export const listClientErrors = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((days: number) => Math.min(30, Math.max(1, Math.round(Number(days) || 7))))
  .handler(async ({ data: days, context }): Promise<{ rows: ClientErrorRow[]; last24h: number }> => {
    const sql = await requireAdmin(context.userId);
    const rows = await sql<Record<string, unknown>>`
      select fingerprint, message, stack, source, url, user_agent, release, count, first_seen, last_seen
      from client_errors where last_seen > now() - make_interval(days => ${days})
      order by last_seen desc limit 200
    `;
    const day = await sql<{ n: number | string }>`select count(*) as n from client_errors where last_seen > now() - interval '1 day'`;
    return {
      last24h: Number(day[0]?.n ?? 0),
      rows: rows.map((r) => ({
        fingerprint: String(r.fingerprint),
        message: String(r.message),
        stack: String(r.stack ?? ""),
        source: String(r.source ?? ""),
        url: String(r.url ?? ""),
        userAgent: String(r.user_agent ?? ""),
        release: String(r.release ?? ""),
        count: Number(r.count ?? 0),
        firstSeen: iso(r.first_seen),
        lastSeen: iso(r.last_seen),
      })),
    };
  });

/** Admin: mark one fixed (deletes it; it comes back if it happens again). */
export const clearClientError = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((fingerprint: string) => String(fingerprint ?? "").replace(/[^0-9a-f]/g, "").slice(0, 32))
  .handler(async ({ data, context }) => {
    const sql = await requireAdmin(context.userId);
    await sql`delete from client_errors where fingerprint = ${data}`;
    return { ok: true };
  });
