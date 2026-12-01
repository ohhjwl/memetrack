import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { applyWatchChange, cleanWatchIds, sameWatch } from "@/lib/watchlist-core";

type Row = { ids: unknown; version: number };

async function readRow(userId: string): Promise<{ ids: string[]; version: number }> {
  const sql = await getSql();
  await sql`insert into watchlists (user_id) values (${userId}) on conflict (user_id) do nothing`;
  const rows = await sql<Row>`select ids, version from watchlists where user_id = ${userId}`;
  return { ids: cleanWatchIds(rows[0]?.ids), version: Number(rows[0]?.version ?? 0) };
}

/** The signed-in user's starred coins, in the order they were starred. */
export const getWatchlist = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const row = await readRow(context.userId);
    return { ids: row.ids };
  });

/**
 * Star and unstar coins. Sends a change, not a whole list, so two devices
 * editing at the same time keep each other's stars. Also used to merge a
 * device's local stars into the account on its first sign-in (all `add`).
 */
export const changeWatchlist = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { add?: unknown; remove?: unknown }) => ({
    add: cleanWatchIds(input?.add),
    remove: cleanWatchIds(input?.remove),
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const row = await readRow(context.userId);
      const next = applyWatchChange(row.ids, data.add, data.remove);
      if (sameWatch(next, row.ids)) return { ids: row.ids };
      const done = await sql<{ version: number }>`
        update watchlists set ids = ${JSON.stringify(next)}::jsonb, version = version + 1, updated_at = now()
        where user_id = ${context.userId} and version = ${row.version}
        returning version
      `;
      if (done.length) {
        // Keep the alerts copy in step for older code paths that still read it.
        await sql`update alert_prefs set watch = ${JSON.stringify(next)}::jsonb where user_id = ${context.userId}`;
        return { ids: next };
      }
    }
    throw new Error("Your watchlist changed on another device. Try again.");
  });
