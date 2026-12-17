import { getSql } from "../db";

/**
 * Counts one attempt against `key` in a fixed window and returns the count so far (this one
 * included). One upsert, so it holds across serverless instances. Rows are keyed by email
 * (`signin:<email>`); stale rows are cleared now and then. If the database is down the attempt
 * is allowed (Better Auth's per-IP limit still applies) rather than locking everyone out.
 */
export async function countAttempt(key: string, windowSec: number): Promise<number> {
  try {
    const sql = await getSql();
    const rows = await sql<{ count: number }>`
      insert into auth_attempts (key, count, window_start)
      values (${key}, 1, now())
      on conflict (key) do update set
        count = case when auth_attempts.window_start < now() - (${windowSec}::int * interval '1 second') then 1 else auth_attempts.count + 1 end,
        window_start = case when auth_attempts.window_start < now() - (${windowSec}::int * interval '1 second') then now() else auth_attempts.window_start end
      returning count
    `;
    if (Math.random() < 0.01) await sql`delete from auth_attempts where window_start < now() - interval '1 day'`;
    return Number(rows[0]?.count ?? 1);
  } catch (err) {
    console.error("[auth] attempt counter failed", err);
    return 1;
  }
}

/** Forget the attempts counted against `key` (after a successful sign-in). */
export async function clearAttempts(key: string): Promise<void> {
  try {
    const sql = await getSql();
    await sql`delete from auth_attempts where key = ${key}`;
  } catch (err) {
    console.error("[auth] attempt reset failed", err);
  }
}
