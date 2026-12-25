import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import type { CopyFeed } from "@/lib/copy-feed-core";
import { MAX_RULES, cleanRule, type CopyRule, type CopyTrade } from "@/lib/copy-trade-core";

export type { CopyRule, CopyTrade } from "@/lib/copy-trade-core";
export type CopyState = { rules: CopyRule[]; trades: CopyTrade[]; /** Can pump.fun and Fomo traders be copied right now? */ feed: CopyFeed };

/** Per-user throttle for desk-driven copy checks. */
const lastCheck = new Map<string, number>();
const CHECK_EVERY_MS = 5_000;

async function banned(userId: string) {
  const sql = await getSql();
  const rows = await sql<{ banned: boolean }>`select banned from profiles where user_id = ${userId}`;
  return rows[0]?.banned === true;
}

async function state(userId: string): Promise<CopyState> {
  const sql = await getSql();
  const { listCopyTrades, listRules } = await import("@/lib/copy-trade.server");
  const { copyFeed } = await import("@/lib/copy-feed.server");
  const [rules, trades, feed] = await Promise.all([listRules(sql, userId), listCopyTrades(sql, userId), copyFeed(sql)]);
  return { rules, trades, feed };
}

export const getCopyState = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => state(context.userId));

/** Create or update a copy rule. One rule per source and mode. */
export const saveCopyRule = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => cleanRule(input))
  .handler(async ({ context, data }): Promise<({ ok: true } & CopyState) | { ok: false; reason: string }> => {
    if (!data) return { ok: false, reason: "Check the copy settings: the size has to be at least $5 (paper) or 0.001 SOL (wallet)." };
    if (await banned(context.userId)) return { ok: false, reason: "This account can't copy trade" };
    const sql = await getSql();

    let sourceUser: string | null = null;
    if (data.sourceKind === "trader") {
      const rows = await sql<{ user_id: string; hidden: boolean }>`
        select user_id, leaderboard_hidden as hidden from profiles where left(md5(user_id), 12) = ${data.sourceId} and banned = false limit 1
      `;
      const target = rows[0];
      if (!target || target.hidden) return { ok: false, reason: "That trader is private or no longer on the board" };
      if (target.user_id === context.userId) return { ok: false, reason: "You can't copy yourself" };
      sourceUser = target.user_id;
    }

    if (data.sourceKind === "platform") {
      const { canCopyPlatform } = await import("@/lib/platform-profile.server");
      if (data.enabled && !canCopyPlatform(data.sourceId.startsWith("fomo:") ? "fomo" : "pumpfun")) {
        return { ok: false, reason: "Copying pump.fun and Fomo traders by name is off right now. If you know their Solana wallet, copy that instead." };
      }
    }

    // Nobody is following this source right now, so its cursor is old. Start it over, or the first
    // read would copy trades made while copying was paused.
    if (data.enabled) {
      await sql`
        delete from copy_cursors where source_kind = ${data.sourceKind} and source_id = ${data.sourceId}
          and not exists (select 1 from copy_rules where source_kind = ${data.sourceKind} and source_id = ${data.sourceId} and enabled = true)
      `;
    }

    const existing = await sql<{ id: string }>`
      select id from copy_rules where user_id = ${context.userId}
        and (id = ${data.id ?? ""} or (source_kind = ${data.sourceKind} and source_id = ${data.sourceId} and mode = ${data.mode}))
      limit 1
    `;
    if (existing[0]) {
      await sql`
        update copy_rules set label = ${data.label}, mode = ${data.mode}, enabled = ${data.enabled}, size_kind = ${data.sizeKind},
          amount = ${data.amount}, ratio = ${data.ratio}, max_per_trade = ${data.maxPerTrade}, daily_cap = ${data.dailyCap},
          max_open = ${data.maxOpen}, min_source_usd = ${data.minSourceUsd}, min_liquidity = ${data.minLiquidity},
          min_mcap = ${data.minMcap}, max_mcap = ${data.maxMcap}, stop_loss_pct = ${data.stopLossPct},
          take_profit_pct = ${data.takeProfitPct}, copy_sells = ${data.copySells}, once_per_coin = ${data.oncePerCoin},
          source_user = coalesce(${sourceUser}, source_user), updated_at = now()
        where id = ${existing[0].id} and user_id = ${context.userId}
      `.catch(() => {
        throw new Error("You already copy this source in that mode");
      });
    } else {
      const count = await sql<{ n: number }>`select count(*)::int as n from copy_rules where user_id = ${context.userId}`;
      if (Number(count[0]?.n) >= MAX_RULES) return { ok: false, reason: `You can copy up to ${MAX_RULES} sources` };
      await sql`
        insert into copy_rules (id, user_id, source_kind, source_id, source_user, label, mode, enabled, size_kind, amount, ratio,
          max_per_trade, daily_cap, max_open, min_source_usd, min_liquidity, min_mcap, max_mcap, stop_loss_pct, take_profit_pct,
          copy_sells, once_per_coin)
        values (${crypto.randomUUID()}, ${context.userId}, ${data.sourceKind}, ${data.sourceId}, ${sourceUser}, ${data.label}, ${data.mode},
          ${data.enabled}, ${data.sizeKind}, ${data.amount}, ${data.ratio}, ${data.maxPerTrade}, ${data.dailyCap}, ${data.maxOpen},
          ${data.minSourceUsd}, ${data.minLiquidity}, ${data.minMcap}, ${data.maxMcap}, ${data.stopLossPct}, ${data.takeProfitPct},
          ${data.copySells}, ${data.oncePerCoin})
      `;
    }
    return { ok: true, ...(await state(context.userId)) };
  });

export const deleteCopyRule = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { id?: unknown }) => ({ id: typeof input?.id === "string" ? input.id.slice(0, 64) : "" }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await sql`delete from copy_rules where id = ${data.id} and user_id = ${context.userId}`;
    await sql`
      update copy_trades set status = 'dismissed', reason = 'rule deleted', updated_at = now()
      where rule_id = ${data.id} and user_id = ${context.userId} and status = 'pending'
    `;
    return state(context.userId);
  });

/**
 * The desk calls this every few seconds while it is open: it reads the sources
 * the caller copies (so copies don't wait for the scheduler), then returns the
 * rules and recent copies, including paper fills for the desk to mirror and
 * wallet prompts waiting for approval.
 */
export const syncCopy = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<CopyState> => {
    const now = Date.now();
    if (now - (lastCheck.get(context.userId) ?? 0) >= CHECK_EVERY_MS && !(await banned(context.userId))) {
      lastCheck.set(context.userId, now);
      if (lastCheck.size > 5000) lastCheck.clear();
      const sql = await getSql();
      const { notifyCopies, runCopyTrades } = await import("@/lib/copy-trade.server");
      await runCopyTrades(sql, context.userId)
        .then((report) => notifyCopies(sql, report.notes))
        .catch((err) => console.error("[copy] desk check failed", err));
    }
    return state(context.userId);
  });

/**
 * The answer to a wallet prompt: the wallet sent the swap, the user skipped it,
 * or the wallet refused. Only a pending prompt can be answered, once.
 */
export const answerCopyPrompt = createServerFn({ method: "POST" })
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
      update copy_trades set status = ${data.answer}, signature = ${data.signature}, fill_price = ${data.price}, reason = ${reason}, updated_at = now()
      where id = ${data.id} and user_id = ${context.userId}
        and (status = 'pending' or (status = 'expired' and ${data.answer} = 'sent' and updated_at > now() - interval '10 minutes'))
    `;
    return state(context.userId);
  });
