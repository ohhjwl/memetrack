import type { Sql } from "@/lib/db";
import { applyPricedFill, livePrices } from "@/lib/paper-ledger.server";
import { trailTrigger } from "@/lib/wallet-orders-core";
import {
  MAX_OPEN_ORDERS,
  crossed,
  firesAbove,
  orderLabel,
  orderProblem,
  triggerPriceOf,
  type NewOrder,
  type OrderStatus,
  type PaperOrder,
} from "@/lib/orders-core";

/**
 * Paper orders, executed on the server (server-only).
 *
 * `runPaperOrders` is called by the scheduled /api/alerts/run (all users) and by
 * an open desk every few seconds (that user only). It prices every coin with an
 * open order from DexScreener, fills the orders whose trigger was crossed through
 * the same ledger as a normal paper trade, and cancels the other half of a
 * take-profit / stop-loss bracket. An order is claimed with a status change
 * before it fills, so overlapping runs never fill it twice.
 */

type Row = {
  id: string;
  user_id: string;
  token_id: string;
  chain: string;
  address: string;
  symbol: string;
  side: string;
  kind: string;
  above: boolean;
  trigger_price: number;
  metric: string;
  target: number;
  usd: number;
  fraction: number;
  qty: number;
  group_id: string | null;
  trail_pct: number | null;
  peak_price: number | null;
  status: string;
  reason: string | null;
  fill_price: number | null;
  fill_qty: number | null;
  fill_usd: number | null;
  fill_pnl: number | null;
  filled_at: unknown;
  expires_at: unknown;
  created_at: unknown;
};

/** Live prices may be this old when checking triggers. Fills always re-price. */
const CHECK_TTL_MS = 8_000;

function num(value: unknown) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function ms(value: unknown) {
  if (value == null) return null;
  if (value instanceof Date) return value.getTime();
  const t = Date.parse(String(value));
  return Number.isFinite(t) ? t : null;
}

function toOrder(row: Row): PaperOrder {
  const status = ["open", "filled", "cancelled", "expired", "failed"].includes(row.status) ? (row.status as OrderStatus) : "open";
  return {
    id: row.id,
    tokenId: row.token_id,
    chain: row.chain,
    address: row.address,
    symbol: row.symbol,
    side: row.side === "sell" ? "sell" : "buy",
    kind: row.kind === "stop" ? "stop" : "limit",
    above: row.above === true,
    triggerPrice: num(row.trigger_price),
    metric: row.metric === "mcap" ? "mcap" : "price",
    target: num(row.target),
    usd: num(row.usd),
    fraction: num(row.fraction),
    groupId: row.group_id,
    trailPct: row.trail_pct == null ? null : num(row.trail_pct),
    status,
    reason: row.reason,
    fillPrice: row.fill_price == null ? null : num(row.fill_price),
    fillQty: row.fill_qty == null ? null : num(row.fill_qty),
    fillUsd: row.fill_usd == null ? null : num(row.fill_usd),
    fillPnl: row.fill_pnl == null ? null : num(row.fill_pnl),
    filledAt: ms(row.filled_at),
    expiresAt: ms(row.expires_at),
    createdAt: ms(row.created_at) ?? 0,
  };
}

export type PlaceResult = { ok: true; orders: PaperOrder[] } | { ok: false; reason: string };

export async function placePaperOrder(sql: Sql, userId: string, input: NewOrder): Promise<PlaceResult> {
  const open = await sql<{ n: number }>`select count(*)::int as n from paper_orders where user_id = ${userId} and status = 'open'`;
  if (num(open[0]?.n) >= MAX_OPEN_ORDERS) return { ok: false, reason: `You can have ${MAX_OPEN_ORDERS} open orders at once` };

  // The server's own price decides which side of the market the trigger is on.
  const live = (await livePrices([input.tokenId], CHECK_TTL_MS)).get(input.tokenId) ?? 0;
  const now = live > 0 ? live : input.seenPrice;
  // A market cap target uses the supply the trader saw (mcap / price), which doesn't move.
  const trail = input.trailPct && now > 0 ? input.trailPct : null;
  const trigger = trail ? trailTrigger(now, trail) : triggerPriceOf(input.metric, input.target, input.seenPrice, input.seenMcap);
  const problem = orderProblem(input.side, input.kind, trigger, now, { usd: input.usd, fraction: input.fraction });
  if (problem) return { ok: false, reason: problem };

  let qty = 0;
  if (input.side === "sell") {
    const held = await sql<{ qty: number }>`select qty from paper_positions where user_id = ${userId} and token_id = ${input.tokenId}`;
    if (!(num(held[0]?.qty) > 0)) {
      return { ok: false, reason: "No paper position on the server for this coin. Buy it on paper first (signed in), then set the order." };
    }
    qty = num(held[0]?.qty) * input.fraction;
  }

  let stopTrigger = 0;
  if (input.stop) {
    stopTrigger = triggerPriceOf(input.stop.metric, input.stop.target, input.seenPrice, input.seenMcap);
    const stopProblem = orderProblem("sell", "stop", stopTrigger, now, { usd: 0, fraction: input.fraction });
    if (stopProblem) return { ok: false, reason: stopProblem };
  }

  const expires = new Date(Date.now() + input.expiresDays * 86_400_000);
  const id = crypto.randomUUID();
  const group = input.stop ? crypto.randomUUID() : null;
  await sql`
    insert into paper_orders (id, user_id, token_id, chain, address, symbol, side, kind, above, trigger_price, metric, target, usd, fraction, qty, group_id, trail_pct, peak_price, expires_at)
    values (${id}, ${userId}, ${input.tokenId}, ${input.chain}, ${input.address}, ${input.symbol}, ${input.side}, ${input.kind},
      ${firesAbove(input.side, input.kind)}, ${trigger}, ${trail ? "price" : input.metric}, ${trail ? trigger : input.target}, ${input.usd}, ${input.fraction}, ${qty}, ${group}, ${trail}, ${trail ? now : null}, ${expires})
  `;
  if (input.stop && group) {
    await sql`
      insert into paper_orders (id, user_id, token_id, chain, address, symbol, side, kind, above, trigger_price, metric, target, usd, fraction, qty, group_id, expires_at)
      values (${crypto.randomUUID()}, ${userId}, ${input.tokenId}, ${input.chain}, ${input.address}, ${input.symbol}, 'sell', 'stop',
        false, ${stopTrigger}, ${input.stop.metric}, ${input.stop.target}, 0, ${input.fraction}, ${qty}, ${group}, ${expires})
    `;
  }
  return { ok: true, orders: await listPaperOrders(sql, userId) };
}

export async function cancelPaperOrder(sql: Sql, userId: string, id: string) {
  await sql`
    update paper_orders set status = 'cancelled', reason = 'cancelled by you', updated_at = now()
    where id = ${id} and user_id = ${userId} and status = 'open'
  `;
}

export async function cancelAllPaperOrders(sql: Sql, userId: string, tokenId: string | null) {
  if (tokenId) {
    await sql`
      update paper_orders set status = 'cancelled', reason = 'cancelled by you', updated_at = now()
      where user_id = ${userId} and token_id = ${tokenId} and status = 'open'
    `;
  } else {
    await sql`
      update paper_orders set status = 'cancelled', reason = 'cancelled by you', updated_at = now()
      where user_id = ${userId} and status = 'open'
    `;
  }
}

/** Open orders plus the last two days of finished ones, newest first. */
export async function listPaperOrders(sql: Sql, userId: string): Promise<PaperOrder[]> {
  const rows = await sql<Row>`
    select * from paper_orders
    where user_id = ${userId} and (status = 'open' or updated_at > now() - interval '2 days')
    order by (status = 'open') desc, coalesce(filled_at, updated_at) desc, created_at desc
    limit 80
  `;
  return rows.map(toOrder);
}

export type FilledNote = { userId: string; order: PaperOrder };
export type OrderRunReport = { checked: number; filled: FilledNote[]; failed: number; expired: number };

/**
 * Check open orders (one user's, or everyone's) and fill the ones that crossed.
 */
export async function runPaperOrders(sql: Sql, userId: string | null = null): Promise<OrderRunReport> {
  const report: OrderRunReport = { checked: 0, filled: [], failed: 0, expired: 0 };
  await recoverStuck(sql);

  const expired = userId
    ? await sql<{ id: string }>`
        update paper_orders set status = 'expired', reason = 'expired', updated_at = now()
        where user_id = ${userId} and status = 'open' and expires_at is not null and expires_at < now() returning id`
    : await sql<{ id: string }>`
        update paper_orders set status = 'expired', reason = 'expired', updated_at = now()
        where status = 'open' and expires_at is not null and expires_at < now() returning id`;
  report.expired = expired.length;

  const open = userId
    ? await sql<Row>`select * from paper_orders where user_id = ${userId} and status = 'open' order by created_at`
    : await sql<Row>`
        select o.* from paper_orders o join profiles p on p.user_id = o.user_id and p.banned = false
        where o.status = 'open' order by o.created_at limit 2000`;
  report.checked = open.length;
  if (!open.length) return report;

  // The scheduled run (everyone) always asks for fresh prices; desk checks can share an 8s cache.
  const quick = await livePrices(open.map((row) => row.token_id), userId ? CHECK_TTL_MS : 0);
  await raiseTrails(sql, open, quick);
  const hits = open.filter((row) => crossed({ above: row.above, triggerPrice: num(row.trigger_price) }, quick.get(row.token_id) ?? 0));
  if (!hits.length) return report;

  // Re-price the coins that look crossed, with no cache, and check again.
  const fresh = await livePrices(hits.map((row) => row.token_id), 0);
  const doneGroups = new Set<string>();
  for (const row of hits) {
    if (row.group_id && doneGroups.has(row.group_id)) continue;
    const price = fresh.get(row.token_id) ?? 0;
    if (!crossed({ above: row.above, triggerPrice: num(row.trigger_price) }, price)) continue;

    // Claim it. A parallel run that got here first leaves nothing to update.
    const claimed = await sql<{ id: string }>`
      update paper_orders set status = 'filling', updated_at = now() where id = ${row.id} and status = 'open' returning id
    `;
    if (!claimed.length) continue;

    // Sells sell the token amount picked when the order was placed, capped at what is held now.
    let fraction = 0;
    if (row.side === "sell") {
      const held = await sql<{ qty: number }>`select qty from paper_positions where user_id = ${row.user_id} and token_id = ${row.token_id}`;
      const now = num(held[0]?.qty);
      const want = num(row.qty) > 0 ? num(row.qty) : now * num(row.fraction);
      fraction = now > 0 ? Math.min(1, want / now) : 0;
      if (fraction >= 0.995) fraction = 1;
    }

    const result = await applyPricedFill(
      sql,
      row.user_id,
      {
        id: `ord:${row.id}`,
        time: Date.now(),
        side: row.side === "sell" ? "sell" : "buy",
        tokenId: row.token_id,
        chain: row.chain,
        address: row.address,
        symbol: row.symbol,
        usd: num(row.usd),
        fraction,
        source: row.side === "sell" ? (row.kind === "stop" ? "sl" : "tp") : "limit",
      },
      price,
    ).catch((err) => {
      console.error("[orders] fill failed", err);
      return { ok: false as const, reason: "server error" };
    });

    if (!result.ok) {
      await sql`update paper_orders set status = 'failed', reason = ${failText(result.reason)}, updated_at = now() where id = ${row.id}`;
      report.failed += 1;
      continue;
    }
    const updated = await sql<Row>`
      update paper_orders set status = 'filled', fill_price = ${price}, fill_qty = ${result.qty}, fill_usd = ${result.usd},
        fill_pnl = ${result.pnl}, filled_at = now(), reason = null, updated_at = now()
      where id = ${row.id} returning *
    `;
    if (row.group_id) {
      doneGroups.add(row.group_id);
      await sql`
        update paper_orders set status = 'cancelled', reason = ${`${orderLabel(toOrder(row))} filled first`}, updated_at = now()
        where group_id = ${row.group_id} and id <> ${row.id} and status = 'open'
      `;
    }
    // A full sell leaves nothing for the other orders on that coin to sell.
    if (row.side === "sell" && fraction === 1) {
      await sql`
        update paper_orders set status = 'cancelled', reason = 'position closed', updated_at = now()
        where user_id = ${row.user_id} and token_id = ${row.token_id} and side = 'sell' and status = 'open'
      `;
    }
    if (updated[0]) report.filled.push({ userId: row.user_id, order: toOrder(updated[0]) });
  }
  return report;
}

/** Trailing stops follow the highest price seen, and only ever move up. */
async function raiseTrails(sql: Sql, open: Row[], prices: Map<string, number>) {
  for (const row of open) {
    const trail = num(row.trail_pct);
    const price = prices.get(row.token_id) ?? 0;
    if (!(trail > 0) || !(price > num(row.peak_price) * 1.0005)) continue;
    const trigger = trailTrigger(price, trail);
    await sql`
      update paper_orders set peak_price = ${price}, trigger_price = ${trigger}, target = ${trigger}
      where id = ${row.id} and status = 'open' and coalesce(peak_price, 0) < ${price}
    `;
    row.peak_price = price;
    row.trigger_price = trigger;
  }
}

/**
 * An order is 'filling' only for the moment between its claim and its fill. If a
 * run died in between, finish the record from the trade (if it went through) or
 * put the order back to open.
 */
async function recoverStuck(sql: Sql) {
  const stuck = await sql<{ id: string; user_id: string }>`
    select id, user_id from paper_orders where status = 'filling' and updated_at < now() - interval '2 minutes' limit 50
  `;
  for (const row of stuck) {
    const trade = await sql<{ price: number; qty: number; usd: number; pnl: number; created_at: unknown }>`
      select price, qty, usd, pnl, created_at from paper_trades where user_id = ${row.user_id} and client_id = ${`ord:${row.id}`}
    `;
    const t = trade[0];
    if (t) {
      await sql`
        update paper_orders set status = 'filled', fill_price = ${num(t.price)}, fill_qty = ${num(t.qty)}, fill_usd = ${num(t.usd)},
          fill_pnl = ${num(t.pnl)}, filled_at = ${t.created_at as Date}, updated_at = now()
        where id = ${row.id} and status = 'filling'
      `;
    } else {
      await sql`update paper_orders set status = 'open', updated_at = now() where id = ${row.id} and status = 'filling'`;
    }
  }
}

function failText(reason: string) {
  if (reason === "not enough cash") return "not enough paper cash when it triggered";
  if (reason === "no server position") return "no position left to sell";
  return reason;
}
