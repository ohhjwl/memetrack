import type { Sql } from "@/lib/db";
import { livePrices } from "@/lib/paper-ledger.server";
import type { CopyNote } from "@/lib/copy-trade.server";
import { triggerPriceOf, firesAbove } from "@/lib/orders-core";
import {
  MAX_ARMED_WALLET_ORDERS,
  SENDING_STUCK_MS,
  hitNote,
  stepOrder,
  trailTrigger,
  walletOrderLabel,
  walletOrderProblem,
  type NewWalletOrder,
  type WalletOrder,
  type WalletOrderSource,
  type WalletOrderStatus,
} from "@/lib/wallet-orders-core";
import { price as priceFmt } from "@/lib/utils";

/**
 * Watched wallet orders (server-only). See wallet-orders-core.ts for the rules.
 *
 * `runWalletOrders` is called by the scheduled /api/alerts/run (everyone) and by
 * an open desk every few seconds (that user). It never signs or sends anything:
 * it moves orders between armed / triggered / missed and returns notes for the
 * push / Telegram alert. Every change is a status-guarded update, so overlapping
 * runs can't double-alert or undo each other.
 */

type Row = {
  id: string;
  user_id: string;
  wallet: string;
  token_id: string;
  mint: string;
  symbol: string;
  side: string;
  kind: string;
  above: boolean;
  trigger_price: number;
  metric: string;
  target: number;
  trail_pct: number | null;
  peak_price: number | null;
  sol: number;
  fraction: number;
  group_id: string | null;
  source: string;
  status: string;
  reason: string | null;
  hit_price: number | null;
  hit_at: unknown;
  prompt_until: unknown;
  rearms: number;
  signature: string | null;
  fill_price: number | null;
  filled_at: unknown;
  expires_at: unknown;
  created_at: unknown;
};

const STATUSES: WalletOrderStatus[] = ["armed", "triggered", "sending", "filled", "cancelled", "expired", "missed", "failed"];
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

export function toWalletOrder(row: Row): WalletOrder {
  return {
    id: row.id,
    wallet: row.wallet,
    tokenId: row.token_id,
    mint: row.mint,
    symbol: row.symbol,
    side: row.side === "sell" ? "sell" : "buy",
    kind: row.kind === "stop" ? "stop" : "limit",
    above: row.above === true,
    triggerPrice: num(row.trigger_price),
    metric: row.metric === "mcap" ? "mcap" : "price",
    target: num(row.target),
    trailPct: row.trail_pct == null ? null : num(row.trail_pct),
    peakPrice: row.peak_price == null ? null : num(row.peak_price),
    sol: num(row.sol),
    fraction: num(row.fraction),
    groupId: row.group_id,
    source: (["ticket", "copy", "snipe", "device"].includes(row.source) ? row.source : "ticket") as WalletOrderSource,
    status: STATUSES.includes(row.status as WalletOrderStatus) ? (row.status as WalletOrderStatus) : "armed",
    reason: row.reason,
    hitPrice: row.hit_price == null ? null : num(row.hit_price),
    hitAt: ms(row.hit_at),
    promptUntil: ms(row.prompt_until),
    rearms: num(row.rearms),
    signature: row.signature,
    fillPrice: row.fill_price == null ? null : num(row.fill_price),
    filledAt: ms(row.filled_at),
    expiresAt: ms(row.expires_at),
    createdAt: ms(row.created_at) ?? 0,
  };
}

export type WalletPlaceResult = { ok: true; orders: WalletOrder[] } | { ok: false; reason: string };

export async function placeWalletOrder(sql: Sql, userId: string, input: NewWalletOrder): Promise<WalletPlaceResult> {
  const live = await sql<{ n: number }>`
    select count(*)::int as n from wallet_orders where user_id = ${userId} and status in ('armed', 'triggered', 'sending')
  `;
  const adding = input.stop ? 2 : 1;
  if (num(live[0]?.n) + adding > MAX_ARMED_WALLET_ORDERS) return { ok: false, reason: `You can have ${MAX_ARMED_WALLET_ORDERS} wallet orders at once` };

  // The server's own price decides which side of the market the trigger is on.
  const serverPx = (await livePrices([input.tokenId], CHECK_TTL_MS)).get(input.tokenId) ?? 0;
  const now = serverPx > 0 ? serverPx : input.seenPrice;
  let trigger = input.trailPct ? trailTrigger(now, input.trailPct) : triggerPriceOf(input.metric, input.target, input.seenPrice, input.seenMcap);
  const problem = walletOrderProblem(input, trigger, now);
  if (problem) return { ok: false, reason: problem };
  if (!(trigger > 0)) trigger = 0;

  let stopTrigger = 0;
  if (input.stop) {
    stopTrigger = triggerPriceOf(input.stop.metric, input.stop.target, input.seenPrice, input.seenMcap);
    const stopProblem = walletOrderProblem({ side: "sell", kind: "stop", trailPct: null, sol: 0, fraction: input.fraction }, stopTrigger, now);
    if (stopProblem) return { ok: false, reason: stopProblem.replace("A stop loss", "The stop loss") };
  }

  const expires = new Date(Date.now() + input.expiresDays * 86_400_000);
  const group = input.stop ? crypto.randomUUID() : null;
  const peak = input.trailPct ? now : null;
  await sql`
    insert into wallet_orders (id, user_id, wallet, token_id, mint, symbol, side, kind, above, trigger_price, metric, target,
      trail_pct, peak_price, sol, fraction, group_id, source, expires_at)
    values (${crypto.randomUUID()}, ${userId}, ${input.wallet}, ${input.tokenId}, ${input.mint}, ${input.symbol}, ${input.side}, ${input.kind},
      ${firesAbove(input.side, input.kind)}, ${trigger}, ${input.metric}, ${input.target}, ${input.trailPct}, ${peak},
      ${input.sol}, ${input.fraction}, ${group}, ${input.source}, ${expires})
  `;
  if (input.stop && group) {
    await sql`
      insert into wallet_orders (id, user_id, wallet, token_id, mint, symbol, side, kind, above, trigger_price, metric, target,
        sol, fraction, group_id, source, expires_at)
      values (${crypto.randomUUID()}, ${userId}, ${input.wallet}, ${input.tokenId}, ${input.mint}, ${input.symbol}, 'sell', 'stop',
        false, ${stopTrigger}, ${input.stop.metric}, ${input.stop.target}, 0, ${input.fraction}, ${group}, ${input.source}, ${expires})
    `;
  }
  return { ok: true, orders: await listWalletOrders(sql, userId) };
}

export async function cancelWalletOrders(sql: Sql, userId: string, opts: { id?: string; tokenId?: string | null; all?: boolean }) {
  if (opts.id) {
    await sql`
      update wallet_orders set status = 'cancelled', reason = 'cancelled by you', updated_at = now()
      where id = ${opts.id} and user_id = ${userId} and status in ('armed', 'triggered')
    `;
  } else if (opts.all && opts.tokenId) {
    await sql`
      update wallet_orders set status = 'cancelled', reason = 'cancelled by you', updated_at = now()
      where user_id = ${userId} and token_id = ${opts.tokenId} and status in ('armed', 'triggered')
    `;
  } else if (opts.all) {
    await sql`
      update wallet_orders set status = 'cancelled', reason = 'cancelled by you', updated_at = now()
      where user_id = ${userId} and status in ('armed', 'triggered')
    `;
  }
}

/** Live orders plus the last two days of finished ones, live first. */
export async function listWalletOrders(sql: Sql, userId: string): Promise<WalletOrder[]> {
  const rows = await sql<Row>`
    select * from wallet_orders
    where user_id = ${userId} and (status in ('armed', 'triggered', 'sending') or updated_at > now() - interval '2 days')
    order by (status = 'triggered') desc, (status in ('armed', 'sending')) desc, updated_at desc
    limit 100
  `;
  return rows.map(toWalletOrder);
}

/**
 * Claim a triggered order before the wallet is asked to sign, so a second device
 * (or a second tap) can't sell the same bag again. Returns the order when claimed.
 */
export async function claimWalletOrder(sql: Sql, userId: string, id: string): Promise<WalletOrder | null> {
  const rows = await sql<Row>`
    update wallet_orders set status = 'sending', updated_at = now()
    where id = ${id} and user_id = ${userId} and status = 'triggered' returning *
  `;
  return rows[0] ? toWalletOrder(rows[0]) : null;
}

export type WalletAnswer = { id: string; answer: "sent" | "failed" | "dismissed"; signature: string | null; price: number | null; reason: string | null };

/**
 * The desk's answer after an approve:
 *  - sent: the wallet sent the swap. The order is filled; the other half of a
 *    bracket is cancelled, and a full sell cancels the other sells on that coin.
 *  - failed: the wallet refused or the swap failed. Back to triggered so it can be
 *    approved again inside the window.
 *  - dismissed: the owner chose not to. Cancelled.
 */
export async function answerWalletOrder(sql: Sql, userId: string, data: WalletAnswer) {
  if (data.answer === "sent") {
    const rows = await sql<Row>`
      update wallet_orders set status = 'filled', signature = ${data.signature}, fill_price = ${data.price}, filled_at = now(), reason = null, updated_at = now()
      where id = ${data.id} and user_id = ${userId} and status in ('sending', 'triggered') returning *
    `;
    const row = rows[0];
    if (!row) return;
    const order = toWalletOrder(row);
    if (order.groupId) {
      await sql`
        update wallet_orders set status = 'cancelled', reason = ${`${walletOrderLabel(order)} filled first`}, updated_at = now()
        where group_id = ${order.groupId} and id <> ${order.id} and status in ('armed', 'triggered')
      `;
    }
    if (order.side === "sell" && order.fraction >= 0.995) {
      await sql`
        update wallet_orders set status = 'cancelled', reason = 'position sold', updated_at = now()
        where user_id = ${userId} and wallet = ${order.wallet} and token_id = ${order.tokenId} and side = 'sell'
          and id <> ${order.id} and status in ('armed', 'triggered')
      `;
    }
    return;
  }
  if (data.answer === "failed") {
    await sql`
      update wallet_orders set status = 'triggered', reason = ${data.reason ?? "the wallet didn't send it"}, updated_at = now()
      where id = ${data.id} and user_id = ${userId} and status = 'sending'
    `;
    return;
  }
  await sql`
    update wallet_orders set status = 'cancelled', reason = 'skipped by you', updated_at = now()
    where id = ${data.id} and user_id = ${userId} and status in ('triggered', 'sending')
  `;
}

export type WalletOrderRun = { checked: number; triggered: number; rearmed: number; missed: number; expired: number; notes: CopyNote[] };

/** Check live wallet orders (one user's, or everyone's). */
export async function runWalletOrders(sql: Sql, userId: string | null = null, now = Date.now()): Promise<WalletOrderRun> {
  const report: WalletOrderRun = { checked: 0, triggered: 0, rearmed: 0, missed: 0, expired: 0, notes: [] };

  // A device that claimed an order and vanished: put it back so it can be approved again.
  const stuckBefore = new Date(now - SENDING_STUCK_MS);
  await sql`
    update wallet_orders set status = 'triggered', reason = 'the last approve never finished', updated_at = now()
    where status = 'sending' and updated_at < ${stuckBefore} and signature is null
  `;

  const rows = userId
    ? await sql<Row>`select * from wallet_orders where user_id = ${userId} and status in ('armed', 'triggered') order by created_at`
    : await sql<Row>`
        select o.* from wallet_orders o join profiles p on p.user_id = o.user_id and p.banned = false
        where o.status in ('armed', 'triggered') order by o.created_at limit 3000`;
  report.checked = rows.length;
  if (!rows.length) return report;

  const armedIds = rows.filter((row) => row.status === "armed").map((row) => row.token_id);
  const quick = armedIds.length ? await livePrices(armedIds, userId ? CHECK_TTL_MS : 0) : new Map<string, number>();
  // Coins that look hit are re-priced with no cache before anything changes.
  const looksHit = rows.filter((row) => row.status === "armed" && stepOrder(toWalletOrder(row), quick.get(row.token_id) ?? 0, now).type === "trigger");
  const fresh = looksHit.length ? await livePrices(looksHit.map((row) => row.token_id), 0) : new Map<string, number>();

  for (const row of rows) {
    const order = toWalletOrder(row);
    const px = order.status === "armed" ? (fresh.get(row.token_id) ?? quick.get(row.token_id) ?? 0) : 0;
    const step = stepOrder(order, px, now);
    if (step.type === "none") continue;
    if (step.type === "trail") {
      await sql`
        update wallet_orders set peak_price = ${step.peak}, trigger_price = ${step.trigger}, updated_at = now()
        where id = ${order.id} and status = 'armed' and coalesce(peak_price, 0) < ${step.peak}
      `;
      continue;
    }
    if (step.type === "expire") {
      const done = await sql<{ id: string }>`
        update wallet_orders set status = 'expired', reason = 'expired', updated_at = now()
        where id = ${order.id} and status = ${order.status} returning id
      `;
      report.expired += done.length;
      continue;
    }
    if (step.type === "miss") {
      const done = await sql<{ id: string }>`
        update wallet_orders set status = 'missed', reason = ${step.reason}, updated_at = now()
        where id = ${order.id} and status = 'triggered' returning id
      `;
      report.missed += done.length;
      continue;
    }
    if (step.type === "rearm") {
      const done = await sql<{ id: string }>`
        update wallet_orders set status = 'armed', rearms = rearms + 1, prompt_until = null, reason = 'not approved in time, watching again', updated_at = now()
        where id = ${order.id} and status = 'triggered' returning id
      `;
      report.rearmed += done.length;
      continue;
    }
    // trigger
    const promptUntil = new Date(step.promptUntil);
    const done = await sql<{ id: string }>`
      update wallet_orders set status = 'triggered', hit_price = ${step.price}, hit_at = now(), prompt_until = ${promptUntil}, reason = null, updated_at = now()
      where id = ${order.id} and status = 'armed' returning id
    `;
    if (!done.length) continue;
    report.triggered += 1;
    const note = hitNote(order, priceFmt(step.price));
    report.notes.push({ userId: row.user_id, key: `word:${order.id}:${order.rearms}`, title: note.title, body: note.body, tokenId: order.tokenId });
  }
  return report;
}
