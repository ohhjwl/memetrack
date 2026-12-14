import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { applyWatchChange, cleanWatchIds } from "@/lib/watchlist-core";
import { cleanWatchRule, isWatchTokenId, WATCH_ALERT_MAX, type WatchAlertRule } from "@/lib/watch-alerts-core";

/** The signed-in user's per-coin alert rules (starred or not). */
export const getWatchAlerts = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<{ rules: WatchAlertRule[] }> => {
    const sql = await getSql();
    const rows = await sql<Record<string, unknown>>`
      select * from watch_alerts where user_id = ${context.userId} order by updated_at desc limit ${WATCH_ALERT_MAX}
    `;
    return { rules: rows.map(cleanWatchRule).filter((rule): rule is WatchAlertRule => rule !== null) };
  });

/**
 * Save one coin's rule. Saving also stars the coin (a rule only runs for
 * starred coins) and makes sure the account has an alert_prefs row.
 */
export const saveWatchAlert = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: Partial<WatchAlertRule>) => {
    const rule = cleanWatchRule(input);
    if (!rule) throw new Error("Unknown coin");
    return rule;
  })
  .handler(async ({ context, data: rule }) => {
    const sql = await getSql();
    const have = await sql<{ n: number; mine: number }>`
      select count(*)::int as n, count(*) filter (where token_id = ${rule.tokenId})::int as mine
      from watch_alerts where user_id = ${context.userId}
    `;
    if ((have[0]?.mine ?? 0) === 0 && (have[0]?.n ?? 0) >= WATCH_ALERT_MAX) {
      throw new Error(`Up to ${WATCH_ALERT_MAX} coins can have their own alerts.`);
    }
    await sql`
      insert into watch_alerts (user_id, token_id, symbol, move_on, move_pct, move_window, vol_on, vol_mult, vol_window, vol_min, muted, updated_at)
      values (${context.userId}, ${rule.tokenId}, ${rule.symbol}, ${rule.moveOn}, ${rule.movePct}, ${rule.moveWindow},
        ${rule.volOn}, ${rule.volMult}, ${rule.volWindow}, ${rule.volMin}, ${rule.muted}, now())
      on conflict (user_id, token_id) do update set symbol = excluded.symbol, move_on = excluded.move_on,
        move_pct = excluded.move_pct, move_window = excluded.move_window, vol_on = excluded.vol_on,
        vol_mult = excluded.vol_mult, vol_window = excluded.vol_window, vol_min = excluded.vol_min,
        muted = excluded.muted, updated_at = now()
    `;
    await sql`insert into alert_prefs (user_id) values (${context.userId}) on conflict (user_id) do nothing`;

    // Star it (same version-checked write as the desk's star button).
    let starred = false;
    for (let attempt = 0; attempt < 4 && !starred; attempt += 1) {
      await sql`insert into watchlists (user_id) values (${context.userId}) on conflict (user_id) do nothing`;
      const rows = await sql<{ ids: unknown; version: number }>`select ids, version from watchlists where user_id = ${context.userId}`;
      const ids = cleanWatchIds(rows[0]?.ids);
      if (ids.includes(rule.tokenId)) {
        starred = true;
        break;
      }
      const next = applyWatchChange(ids, [rule.tokenId], []);
      const done = await sql`
        update watchlists set ids = ${JSON.stringify(next)}::jsonb, version = version + 1, updated_at = now()
        where user_id = ${context.userId} and version = ${Number(rows[0]?.version ?? 0)}
        returning version
      `;
      if (done.length) {
        await sql`update alert_prefs set watch = ${JSON.stringify(next)}::jsonb where user_id = ${context.userId}`;
        starred = true;
      }
    }
    return { rule, starred };
  });

/** Drop a coin's own rule: it goes back to the account-wide "starred coin moves" setting. */
export const removeWatchAlert = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { tokenId?: unknown }) => {
    if (!isWatchTokenId(input?.tokenId)) throw new Error("Unknown coin");
    return { tokenId: input.tokenId };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await sql`delete from watch_alerts where user_id = ${context.userId} and token_id = ${data.tokenId}`;
    return { ok: true as const };
  });
