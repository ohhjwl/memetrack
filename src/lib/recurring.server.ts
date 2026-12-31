import type { Sql } from "@/lib/db";
import type { CopyNote } from "@/lib/copy-trade.server";
import { applyPricedFill, livePrices } from "@/lib/paper-ledger.server";
import {
  APPROVE_STUCK_MS,
  MAX_PLANS,
  PAUSE_AFTER,
  amountText,
  dueNote,
  nextAfter,
  promptUntil,
  recurringProblem,
  shouldPause,
  type NewRecurring,
  type PlanStatus,
  type RecurringEvery,
  type RecurringPlan,
  type RecurringRun,
  type RunStatus,
} from "@/lib/recurring-core";
import { price as priceFmt } from "@/lib/utils";

/**
 * Recurring buys (server-only). See recurring-core.ts for the rules.
 *
 * `runRecurring` is called by the scheduled /api/alerts/run (everyone) and by an
 * open desk (that user). Taking a scheduled time moves the plan to its next one and
 * writes the run in a single statement, so overlapping checks never buy twice.
 * Paper runs fill here. Wallet runs only become a prompt: nothing is signed or sent.
 */

type PlanRow = {
  id: string;
  user_id: string;
  mode: string;
  wallet: string | null;
  token_id: string;
  chain: string;
  address: string;
  symbol: string;
  usd: number;
  sol: number;
  every: string;
  start_at: unknown;
  tz: string;
  next_at: unknown;
  max_buys: number | null;
  status: string;
  reason: string | null;
  created_at: unknown;
  buys?: number;
  spent?: number;
  qty?: number;
};

type RunRow = {
  id: string;
  plan_id: string;
  mode: string;
  wallet: string | null;
  token_id: string;
  chain: string;
  address: string;
  symbol: string;
  sol: number;
  due_at: unknown;
  status: string;
  prompt_until: unknown;
  price: number | null;
  usd: number | null;
  signature: string | null;
  reason: string | null;
  filled_at: unknown;
};

export type RecurringState = { plans: RecurringPlan[]; runs: RecurringRun[] };

const PRICE_TTL_MS = 8_000;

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

function toPlan(row: PlanRow): RecurringPlan {
  const spentUsd = num(row.spent);
  const qty = num(row.qty);
  return {
    id: row.id,
    mode: row.mode === "wallet" ? "wallet" : "paper",
    wallet: row.wallet,
    tokenId: row.token_id,
    chain: row.chain,
    address: row.address,
    symbol: row.symbol,
    usd: num(row.usd),
    sol: num(row.sol),
    every: row.every as RecurringEvery,
    startAt: ms(row.start_at) ?? 0,
    tz: row.tz,
    nextAt: ms(row.next_at) ?? 0,
    maxBuys: row.max_buys == null ? null : num(row.max_buys),
    status: row.status as PlanStatus,
    reason: row.reason,
    createdAt: ms(row.created_at) ?? 0,
    buys: num(row.buys),
    spentUsd,
    avgPrice: qty > 0 ? spentUsd / qty : 0,
  };
}

function toRun(row: RunRow): RecurringRun {
  return {
    id: row.id,
    planId: row.plan_id,
    mode: row.mode === "wallet" ? "wallet" : "paper",
    wallet: row.wallet,
    tokenId: row.token_id,
    chain: row.chain,
    address: row.address,
    symbol: row.symbol,
    sol: num(row.sol),
    dueAt: ms(row.due_at) ?? 0,
    status: row.status as RunStatus,
    promptUntil: ms(row.prompt_until),
    price: row.price == null ? null : num(row.price),
    usd: row.usd == null ? null : num(row.usd),
    signature: row.signature,
    reason: row.reason,
    filledAt: ms(row.filled_at),
  };
}

/** The user's plans with their totals, live prompts, and the last week of runs. */
export async function listRecurring(sql: Sql, userId: string): Promise<RecurringState> {
  const plans = await sql<PlanRow>`
    select p.*, coalesce(t.buys, 0)::int as buys, coalesce(t.spent, 0) as spent, coalesce(t.qty, 0) as qty
    from recurring_buys p
    left join (
      select plan_id, count(*) as buys,
        sum(usd) filter (where price > 0 and usd > 0) as spent,
        sum(usd / price) filter (where price > 0 and usd > 0) as qty
      from recurring_buy_runs where user_id = ${userId} and status = 'filled' group by plan_id
    ) t on t.plan_id = p.id
    where p.user_id = ${userId} and p.status <> 'deleted'
      and (p.status <> 'done' or p.updated_at > now() - interval '30 days')
    order by (p.status = 'active') desc, (p.status = 'paused') desc, p.next_at, p.created_at
    limit 60
  `;
  const runs = await sql<RunRow>`
    select r.id, r.plan_id, r.mode, p.wallet, p.token_id, p.chain, p.address, p.symbol, p.sol, r.due_at, r.status,
      r.prompt_until, r.price, r.usd, r.signature, r.reason, r.filled_at
    from recurring_buy_runs r join recurring_buys p on p.id = r.plan_id
    where r.user_id = ${userId} and (r.status in ('due', 'sending') or r.created_at > now() - interval '7 days')
    order by (r.status in ('due', 'sending')) desc, r.created_at desc
    limit 150
  `;
  return { plans: plans.map(toPlan), runs: runs.map(toRun) };
}

export async function createRecurring(sql: Sql, userId: string, input: NewRecurring, now = Date.now()): Promise<{ ok: true } | { ok: false; reason: string }> {
  const problem = recurringProblem(input, now);
  if (problem) return { ok: false, reason: problem };
  const live = await sql<{ n: number }>`select count(*)::int as n from recurring_buys where user_id = ${userId} and status in ('active', 'paused')`;
  if (num(live[0]?.n) >= MAX_PLANS) return { ok: false, reason: `You can have ${MAX_PLANS} recurring buys at once` };
  // A coin nobody can price would never buy anything.
  if (!((await livePrices([input.tokenId], PRICE_TTL_MS)).get(input.tokenId) ?? 0)) return { ok: false, reason: "No live price for this coin right now. Try again in a moment." };
  const start = new Date(Math.max(now, input.startAt ?? now));
  await sql`
    insert into recurring_buys (id, user_id, mode, wallet, token_id, chain, address, symbol, usd, sol, every, start_at, tz, next_at, max_buys)
    values (${crypto.randomUUID()}, ${userId}, ${input.mode}, ${input.wallet}, ${input.tokenId}, ${input.chain}, ${input.address}, ${input.symbol},
      ${input.usd}, ${input.sol}, ${input.every}, ${start}, ${input.tz}, ${start}, ${input.maxBuys})
  `;
  return { ok: true };
}

export async function changeRecurring(sql: Sql, userId: string, id: string, action: "pause" | "resume" | "delete", now = Date.now()) {
  if (action === "resume") {
    const rows = await sql<PlanRow>`select * from recurring_buys where id = ${id} and user_id = ${userId} and status = 'paused'`;
    if (!rows[0]) return;
    const plan = toPlan(rows[0]);
    // Buys that came and went while paused are not made up.
    const next = new Date(nextAfter(plan.startAt, plan.every, plan.tz, now));
    await sql`
      update recurring_buys set status = 'active', reason = null, next_at = ${next}, resumed_at = ${new Date(now)}, updated_at = now()
      where id = ${id} and user_id = ${userId} and status = 'paused'
    `;
    return;
  }
  if (action === "pause") {
    await sql`
      update recurring_buys set status = 'paused', reason = 'paused by you', updated_at = now()
      where id = ${id} and user_id = ${userId} and status = 'active'
    `;
  } else {
    await sql`update recurring_buys set status = 'deleted', updated_at = now() where id = ${id} and user_id = ${userId}`;
  }
  // Close a buy still waiting for approval. One already in the wallet finishes by itself.
  await sql`
    update recurring_buy_runs set status = 'skipped', reason = ${action === "pause" ? "paused" : "stopped"}, updated_at = now()
    where plan_id = ${id} and user_id = ${userId} and status = 'due'
  `;
}

// ---------------------------------------------------------------- wallet approvals

/** Claim a due buy before the wallet is asked, so two devices never both buy. */
export async function claimRecurring(sql: Sql, userId: string, id: string, now = Date.now()): Promise<boolean> {
  const at = new Date(now);
  const rows = await sql<{ id: string }>`
    update recurring_buy_runs set status = 'sending', reason = null, updated_at = ${at}
    where id = ${id} and user_id = ${userId} and mode = 'wallet' and status = 'due' and prompt_until > ${at} returning id
  `;
  return rows.length > 0;
}

export type RecurringAnswer = { id: string; answer: "sent" | "failed" | "skipped"; signature: string | null; price: number | null; usd: number | null; reason: string | null };

/**
 * The desk's answer: sent (bought), failed (nothing was bought, so it can be approved
 * again while the prompt is open) or skipped. A late answer still settles a run that
 * was marked unsure.
 */
export async function answerRecurring(sql: Sql, userId: string, data: RecurringAnswer) {
  if (data.answer === "sent") {
    const rows = await sql<{ plan_id: string }>`
      update recurring_buy_runs set status = 'filled', signature = ${data.signature}, price = ${data.price}, usd = ${data.usd},
        reason = null, filled_at = now(), updated_at = now()
      where id = ${data.id} and user_id = ${userId} and status in ('sending', 'unsure') returning plan_id
    `;
    if (rows[0]) await finishIfDone(sql, rows[0].plan_id);
  } else if (data.answer === "failed") {
    // Paused or stopped while it was in the wallet: don't ask again.
    await sql`
      update recurring_buy_runs r set status = case when p.status = 'active' then 'due' else 'skipped' end, reason = ${data.reason ?? "not sent"}, updated_at = now()
      from recurring_buys p
      where p.id = r.plan_id and r.id = ${data.id} and r.user_id = ${userId} and r.status in ('sending', 'unsure')
    `;
  } else {
    await sql`
      update recurring_buy_runs set status = 'skipped', reason = 'skipped by you', updated_at = now()
      where id = ${data.id} and user_id = ${userId} and status = 'due'
    `;
  }
}

/** Close a plan that has made all its buys. */
async function finishIfDone(sql: Sql, planId: string) {
  await sql`
    update recurring_buys set status = 'done', reason = null, updated_at = now()
    where id = ${planId} and status in ('active', 'paused') and max_buys is not null
      and (select count(*) from recurring_buy_runs where plan_id = ${planId} and status = 'filled') >= max_buys
  `;
}

/** Pause a plan whose last few buys all came to nothing. True when it was paused. */
async function pauseIfStuck(sql: Sql, planId: string): Promise<boolean> {
  const recent = await sql<{ status: string }>`
    select r.status from recurring_buy_runs r join recurring_buys p on p.id = r.plan_id
    where r.plan_id = ${planId} and r.created_at >= p.resumed_at and r.status not in ('filling', 'due', 'sending')
    order by r.due_at desc limit ${PAUSE_AFTER}
  `;
  if (!shouldPause(recent.map((row) => row.status as RunStatus))) return false;
  const paused = await sql<{ id: string }>`
    update recurring_buys set status = 'paused', reason = ${`${PAUSE_AFTER} buys in a row didn't happen`}, updated_at = now()
    where id = ${planId} and status = 'active' returning id
  `;
  return paused.length > 0;
}

// ---------------------------------------------------------------- the check

export type RecurringReport = { due: number; filled: number; prompts: number; missed: number; failed: number; notes: CopyNote[] };

/**
 * Take a scheduled time: the plan moves on and the run is written together. Null when
 * another check got there first, or the plan was paused or removed meanwhile.
 */
async function takeRun(sql: Sql, plan: RecurringPlan, status: RunStatus, now: number, until: number | null, reason: string | null = null): Promise<string | null> {
  const id = crypto.randomUUID();
  const due = new Date(plan.nextAt);
  const next = new Date(nextAfter(plan.startAt, plan.every, plan.tz, now));
  const at = new Date(now);
  const rows = await sql<{ id: string }>`
    with moved as (
      update recurring_buys set next_at = ${next}, updated_at = now()
      where id = ${plan.id} and status = 'active' and next_at = ${due} returning id, user_id, mode
    )
    insert into recurring_buy_runs (id, plan_id, user_id, mode, due_at, status, prompt_until, reason, created_at, updated_at)
    select ${id}, id, user_id, mode, ${due}::timestamptz, ${status}, ${until == null ? null : new Date(until)}::timestamptz, ${reason}, ${at}::timestamptz, ${at}::timestamptz from moved
    on conflict (plan_id, due_at) do nothing returning id
  `;
  return rows.length ? id : null;
}

/** Check due recurring buys (one user's, or everyone's). */
export async function runRecurring(sql: Sql, userId: string | null = null, now = Date.now()): Promise<RecurringReport> {
  const report: RecurringReport = { due: 0, filled: 0, prompts: 0, missed: 0, failed: 0, notes: [] };
  await recoverFilling(sql, now);

  // The wallet was asked but the desk never came back. It may have bought, so never ask again for this one.
  await sql`
    update recurring_buy_runs set status = 'unsure', reason = 'the desk closed before the buy was confirmed, check your wallet', updated_at = now()
    where status = 'sending' and updated_at < ${new Date(now - APPROVE_STUCK_MS)}
  `;

  const missed = await sql<{ plan_id: string; user_id: string }>`
    update recurring_buy_runs set status = 'missed', reason = 'not approved in time', updated_at = now()
    where status = 'due' and prompt_until <= ${new Date(now)} and (${userId}::text is null or user_id = ${userId})
    returning plan_id, user_id
  `;
  report.missed += missed.length;

  const rows = await sql<PlanRow>`
    select p.* from recurring_buys p join profiles u on u.user_id = p.user_id and u.banned = false
    where p.status = 'active' and p.next_at <= ${new Date(now)} and (${userId}::text is null or p.user_id = ${userId})
    order by p.next_at limit 500
  `;
  const stuck = new Map(missed.map((row) => [row.plan_id, row.user_id]));
  report.due = rows.length;
  const paper = rows.filter((row) => row.mode !== "wallet").map((row) => row.token_id);
  const prices = paper.length ? await livePrices(paper, userId ? PRICE_TTL_MS : 0) : new Map<string, number>();

  for (const row of rows) {
    const plan = toPlan(row);
    if (stuck.has(plan.id) && (await pauseIfStuck(sql, plan.id))) {
      report.notes.push(pausedNote(row));
      stuck.delete(plan.id);
      continue;
    }
    if (plan.mode === "wallet") {
      // The last buy is still in the wallet: ask for this one once that settles.
      const busy = await sql<{ id: string }>`select id from recurring_buy_runs where plan_id = ${plan.id} and status in ('due', 'sending') limit 1`;
      if (busy.length) continue;
      const id = await takeRun(sql, plan, "due", now, promptUntil(plan, now));
      if (!id) continue;
      report.prompts += 1;
      report.notes.push({ userId: row.user_id, key: `rec:${id}`, ...dueNote(plan), tokenId: plan.tokenId });
      continue;
    }

    const px = prices.get(plan.tokenId) ?? 0;
    if (!(px > 0)) {
      // Try again on the next check, until it's too late for this one.
      if (now < promptUntil(plan, plan.nextAt)) continue;
      if (await takeRun(sql, plan, "missed", now, null, "no live price")) {
        report.missed += 1;
        stuck.set(plan.id, row.user_id);
      }
      continue;
    }
    const id = await takeRun(sql, plan, "filling", now, null);
    if (!id) continue;
    const result = await applyPricedFill(
      sql,
      row.user_id,
      { id: `rec:${id}`, time: now, side: "buy", tokenId: plan.tokenId, chain: plan.chain, address: plan.address, symbol: plan.symbol, usd: plan.usd, fraction: 0, source: "recurring" },
      px,
    ).catch((err) => {
      console.error("[recurring] fill failed", err);
      return null;
    });
    // A thrown error may have landed half way: leave it 'filling' for recoverFilling to settle.
    if (!result) continue;
    if (!result.ok) {
      const reason = result.reason === "not enough cash" ? "not enough paper cash" : result.reason;
      await sql`update recurring_buy_runs set status = 'failed', reason = ${reason}, updated_at = now() where id = ${id}`;
      report.failed += 1;
      stuck.set(plan.id, row.user_id);
      report.notes.push({ userId: row.user_id, key: `rec:${id}`, title: `Recurring buy skipped: ${plan.symbol}`, body: `Paper buy of ${amountText(plan)} didn't fill: ${reason}.`, tokenId: plan.tokenId });
      continue;
    }
    await sql`update recurring_buy_runs set status = 'filled', price = ${px}, usd = ${plan.usd}, filled_at = now(), updated_at = now() where id = ${id}`;
    await finishIfDone(sql, plan.id);
    report.filled += 1;
    report.notes.push({ userId: row.user_id, key: `rec:${id}`, title: `Recurring buy filled: ${plan.symbol}`, body: `Paper: bought ${amountText(plan)} at ${priceFmt(px)}.`, tokenId: plan.tokenId });
  }

  for (const planId of stuck.keys()) {
    if (!(await pauseIfStuck(sql, planId))) continue;
    const plan = await sql<PlanRow>`select * from recurring_buys where id = ${planId}`;
    if (plan[0]) report.notes.push(pausedNote(plan[0]));
  }
  return report;
}

function pausedNote(row: PlanRow): CopyNote {
  return {
    userId: row.user_id,
    key: `rec-pause:${row.id}:${ms(row.next_at) ?? 0}`,
    title: `Recurring buy paused: ${row.symbol}`,
    body: `${PAUSE_AFTER} buys in a row didn't happen, so MemeTrack stopped asking. Resume it in Portfolio.`,
    tokenId: row.token_id,
  };
}

/** Settle paper runs whose check died between taking the run and filling it. */
async function recoverFilling(sql: Sql, now: number) {
  const rows = await sql<{ id: string; plan_id: string; user_id: string }>`
    select id, plan_id, user_id from recurring_buy_runs where status = 'filling' and updated_at < ${new Date(now - 2 * 60_000)} limit 50
  `;
  for (const row of rows) {
    const trade = await sql<{ price: number; usd: number; created_at: unknown }>`
      select price, usd, created_at from paper_trades where user_id = ${row.user_id} and client_id = ${`rec:${row.id}`}
    `;
    if (trade[0]) {
      await sql`
        update recurring_buy_runs set status = 'filled', price = ${num(trade[0].price)}, usd = ${num(trade[0].usd)}, filled_at = ${trade[0].created_at as Date}, updated_at = now()
        where id = ${row.id} and status = 'filling'
      `;
      await finishIfDone(sql, row.plan_id);
    } else {
      await sql`update recurring_buy_runs set status = 'missed', reason = 'the server stopped before it filled', updated_at = now() where id = ${row.id} and status = 'filling'`;
    }
  }
}
