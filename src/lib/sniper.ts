import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { MAX_SNIPE_RULES, cleanSnipeRule, type SnipeBuy, type SnipeRule, type SnipeUsage } from "@/lib/sniper-core";

export type SniperState = { rules: SnipeRule[]; buys: SnipeBuy[]; usage: Record<string, SnipeUsage> };

/** Per-user throttle for desk-driven sniper runs. */
const lastCheck = new Map<string, number>();
const CHECK_EVERY_MS = 5_000;

async function banned(userId: string) {
  const sql = await getSql();
  const rows = await sql<{ banned: boolean }>`select banned from profiles where user_id = ${userId}`;
  return rows[0]?.banned === true;
}

async function state(userId: string): Promise<SniperState> {
  const sql = await getSql();
  const { listSnipeBuys, listSnipeRules, usageByRule } = await import("@/lib/sniper.server");
  const [rules, buys] = await Promise.all([listSnipeRules(sql, userId), listSnipeBuys(sql, userId)]);
  return { rules, buys, usage: await usageByRule(sql, userId, rules) };
}

export const getSniperState = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => state(context.userId));

/** Create or update a sniper rule. The daily spend cap is mandatory. */
export const saveSniperRule = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => cleanSnipeRule(input))
  .handler(async ({ context, data }): Promise<({ ok: true } & SniperState) | { ok: false; reason: string }> => {
    if (!data.ok) return data;
    const rule = data.rule;
    if (await banned(context.userId)) return { ok: false, reason: "This account can't use auto-buy" };
    const sql = await getSql();
    const existing = rule.id ? await sql<{ id: string }>`select id from sniper_rules where id = ${rule.id} and user_id = ${context.userId}` : [];
    if (existing[0]) {
      await sql`
        update sniper_rules set label = ${rule.label}, mode = ${rule.mode}, enabled = ${rule.enabled}, amount = ${rule.amount},
          daily_cap = ${rule.dailyCap}, max_per_hour = ${rule.maxPerHour}, max_open = ${rule.maxOpen}, min_score = ${rule.minScore},
          deep_check = ${rule.deepCheck}, live_watch = ${rule.liveWatch}, max_insider_pct = ${rule.maxInsiderPct}, min_liquidity = ${rule.minLiquidity}, min_mcap = ${rule.minMcap}, max_mcap = ${rule.maxMcap},
          max_age_min = ${rule.maxAgeMin}, venue = ${rule.venue}, min_buys5 = ${rule.minBuys5}, stop_loss_pct = ${rule.stopLossPct},
          take_profit_pct = ${rule.takeProfitPct}, updated_at = now()
        where id = ${existing[0].id} and user_id = ${context.userId}
      `;
    } else {
      const count = await sql<{ n: number }>`select count(*)::int as n from sniper_rules where user_id = ${context.userId}`;
      if (Number(count[0]?.n) >= MAX_SNIPE_RULES) return { ok: false, reason: `You can have up to ${MAX_SNIPE_RULES} snipers` };
      await sql`
        insert into sniper_rules (id, user_id, label, mode, enabled, amount, daily_cap, max_per_hour, max_open, min_score, deep_check, live_watch, max_insider_pct,
          min_liquidity, min_mcap, max_mcap, max_age_min, venue, min_buys5, stop_loss_pct, take_profit_pct)
        values (${crypto.randomUUID()}, ${context.userId}, ${rule.label}, ${rule.mode}, ${rule.enabled}, ${rule.amount}, ${rule.dailyCap},
          ${rule.maxPerHour}, ${rule.maxOpen}, ${rule.minScore}, ${rule.deepCheck}, ${rule.liveWatch}, ${rule.maxInsiderPct}, ${rule.minLiquidity}, ${rule.minMcap}, ${rule.maxMcap},
          ${rule.maxAgeMin}, ${rule.venue}, ${rule.minBuys5}, ${rule.stopLossPct}, ${rule.takeProfitPct})
      `;
    }
    return { ok: true, ...(await state(context.userId)) };
  });

export const deleteSniperRule = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { id?: unknown }) => ({ id: typeof input?.id === "string" ? input.id.slice(0, 64) : "" }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await sql`delete from sniper_rules where id = ${data.id} and user_id = ${context.userId}`;
    await sql`
      update sniper_buys set status = 'dismissed', reason = 'sniper deleted', updated_at = now()
      where rule_id = ${data.id} and user_id = ${context.userId} and status = 'pending'
    `;
    return state(context.userId);
  });

/** Pause or resume every sniper at once (the panic button). */
export const pauseAllSnipers = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { enabled?: unknown }) => ({ enabled: input?.enabled === true }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await sql`update sniper_rules set enabled = ${data.enabled}, updated_at = now() where user_id = ${context.userId}`;
    if (!data.enabled) {
      await sql`
        update sniper_buys set status = 'dismissed', reason = 'all snipers paused', updated_at = now()
        where user_id = ${context.userId} and status = 'pending'
      `;
    }
    return state(context.userId);
  });

/**
 * The desk calls this every few seconds while it is open: it runs the caller's
 * snipers on the latest launches (so they don't wait for the scheduler), then
 * returns rules, usage and recent buys, including paper fills for the desk to
 * mirror and wallet prompts waiting for approval.
 */
export const syncSniper = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<SniperState> => {
    const now = Date.now();
    if (now - (lastCheck.get(context.userId) ?? 0) >= CHECK_EVERY_MS && !(await banned(context.userId))) {
      lastCheck.set(context.userId, now);
      if (lastCheck.size > 5000) lastCheck.clear();
      const sql = await getSql();
      const [{ runSniper }, { notifyCopies }] = await Promise.all([import("@/lib/sniper.server"), import("@/lib/copy-trade.server")]);
      await runSniper(sql, context.userId)
        .then((report) => notifyCopies(sql, report.notes))
        .catch((err) => console.error("[sniper] desk run failed", err));
    }
    return state(context.userId);
  });

/** The answer to a wallet snipe prompt. Only a pending prompt can be answered, once. */
export const answerSnipePrompt = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { id?: unknown; answer?: unknown; signature?: unknown; price?: unknown; reason?: unknown }) => ({
    id: typeof input?.id === "string" ? input.id.slice(0, 64) : "",
    answer: input?.answer === "sent" ? ("sent" as const) : input?.answer === "failed" ? ("failed" as const) : ("dismissed" as const),
    signature: typeof input?.signature === "string" && /^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(input.signature) ? input.signature : null,
    price: Number.isFinite(Number(input?.price)) && Number(input?.price) > 0 ? Number(input?.price) : null,
    reason: typeof input?.reason === "string" ? input.reason.replace(/[<>]/g, "").slice(0, 120) : null,
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const reason = data.answer === "dismissed" ? "skipped by you" : data.answer === "failed" ? data.reason || "the wallet didn't send it" : null;
    await sql`
      update sniper_buys set status = ${data.answer}, signature = ${data.signature}, fill_price = ${data.price}, reason = ${reason}, updated_at = now()
      where id = ${data.id} and user_id = ${context.userId}
        and (status = 'pending' or (status = 'expired' and ${data.answer} = 'sent' and updated_at > now() - interval '10 minutes'))
    `;
    return state(context.userId);
  });
