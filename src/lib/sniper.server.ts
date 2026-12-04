/**
 * Launch sniper engine (server-only).
 *
 * `runSniper` is called by the scheduled /api/alerts/run (every user) and by an
 * open desk every few seconds (that user). It reads the shared Launches feed
 * (GeckoTerminal + DexScreener, 6 s cache), and for every enabled rule:
 *   1. screens each fresh launch on market data (age, venue, liquidity, MC,
 *      buyers): cheap, nothing recorded for coins that fail;
 *   2. scores the survivors with the same safety score the desk shows
 *      (RugCheck + our launch check for bundles, snipers and the deployer),
 *      waiting while a report isn't in yet;
 *   3. sizes the buy against the rule's hard daily cap, hourly limit, max open
 *      coins and paper cash;
 *   4. paper: fills through the paper ledger at the server's own price and puts
 *      the rule's stop loss / take profit on as a paper_orders bracket;
 *      wallet: records a 'pending' prompt the desk shows as a one-tap approve.
 *
 * Every decision is a sniper_buys row claimed by (rule, coin) before anything
 * trades, so overlapping runs never buy twice and a rule never re-buys a coin.
 */
import type { Sql } from "@/lib/db";
import type { Launch } from "@/lib/launches-core";
import type { LaunchCheck } from "@/lib/launch-check-core";
import type { RugWatch } from "@/lib/rug-watch-core";
import type { RugReport } from "@/lib/market";
import {
  SNIPE_PROMPT_TTL_MS,
  SPENDING,
  judgeSafety,
  needsLive,
  planSnipe,
  ruleName,
  screenLaunch,
  unitText,
  usageOf,
  type SnipeBuy,
  type SnipeRule,
  type SnipeSafety,
  type SnipeStatus,
} from "@/lib/sniper-core";

type RuleRow = {
  id: string;
  user_id: string;
  label: string;
  mode: string;
  enabled: boolean;
  amount: number;
  daily_cap: number;
  max_per_hour: number;
  max_open: number;
  min_score: number;
  deep_check: boolean;
  live_watch?: boolean | null;
  max_insider_pct?: number | null;
  min_liquidity: number;
  min_mcap: number;
  max_mcap: number;
  max_age_min: number;
  venue: string;
  min_buys5: number;
  stop_loss_pct: number;
  take_profit_pct: number;
  created_at: unknown;
};

type BuyRow = {
  id: string;
  rule_id: string;
  user_id: string;
  token_id: string;
  chain: string;
  address: string;
  symbol: string;
  mode: string;
  status: string;
  reason: string | null;
  score: number | null;
  market_cap: number;
  liquidity: number;
  usd: number;
  sol: number;
  fill_price: number | null;
  fill_qty: number | null;
  signature: string | null;
  expires_at: unknown;
  created_at: unknown;
};

/** RugCheck lookups and launch checks per run: brand-new coins are retried next run. */
const RUG_PER_RUN = 10;
const DEEP_PER_RUN = 3;
/** Live rug watch reads per run, and how long one counts as fresh for the sniper. */
const LIVE_PER_RUN = 4;
const LIVE_TTL_MS = 20_000;
const RUG_TTL_MS = 5 * 60_000;
const RUG_MISS_MS = 45_000;

const STATUSES = new Set<SnipeStatus>(["filled", "skipped", "failed", "pending", "sent", "dismissed", "expired"]);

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

export function toSnipeRule(row: RuleRow): SnipeRule {
  return {
    id: row.id,
    label: row.label,
    mode: row.mode === "wallet" ? "wallet" : "paper",
    enabled: row.enabled === true,
    amount: num(row.amount),
    dailyCap: num(row.daily_cap),
    maxPerHour: num(row.max_per_hour),
    maxOpen: num(row.max_open),
    minScore: num(row.min_score),
    deepCheck: row.deep_check === true,
    liveWatch: row.live_watch === true,
    maxInsiderPct: num(row.max_insider_pct),
    minLiquidity: num(row.min_liquidity),
    minMcap: num(row.min_mcap),
    maxMcap: num(row.max_mcap),
    maxAgeMin: num(row.max_age_min),
    venue: row.venue === "pump" || row.venue === "dex" ? row.venue : "all",
    minBuys5: num(row.min_buys5),
    stopLossPct: num(row.stop_loss_pct),
    takeProfitPct: num(row.take_profit_pct),
    createdAt: ms(row.created_at) ?? 0,
  };
}

export function toSnipeBuy(row: BuyRow): SnipeBuy {
  return {
    id: row.id,
    ruleId: row.rule_id,
    tokenId: row.token_id,
    chain: row.chain,
    address: row.address,
    symbol: row.symbol,
    mode: row.mode === "wallet" ? "wallet" : "paper",
    status: STATUSES.has(row.status as SnipeStatus) ? (row.status as SnipeStatus) : "skipped",
    reason: row.reason,
    score: row.score == null ? null : num(row.score),
    marketCap: num(row.market_cap),
    liquidity: num(row.liquidity),
    usd: num(row.usd),
    sol: num(row.sol),
    fillPrice: row.fill_price == null ? null : num(row.fill_price),
    fillQty: row.fill_qty == null ? null : num(row.fill_qty),
    signature: row.signature,
    expiresAt: ms(row.expires_at),
    createdAt: ms(row.created_at) ?? 0,
  };
}

// ---------------------------------------------------------------- safety

type Scored = { at: number; rug: RugReport | null; check: LaunchCheck | null; checkAt: number; watch?: RugWatch | null; watchAt?: number };
const scoreCache = new Map<string, Scored>();

/**
 * Safety for the coins the rules want, newest first, within this run's lookup
 * budget. Coins over budget come back as null (wait for the next run).
 */
async function safetyFor(addresses: string[], deep: Set<string>, now: number, live: Set<string> = new Set()): Promise<Map<string, SnipeSafety | null>> {
  const out = new Map<string, SnipeSafety | null>();
  const [{ fetchRug }, { scoreRug }, { readWatch }] = await Promise.all([import("@/lib/market"), import("@/lib/safety"), import("@/lib/rug-watch-core")]);
  let rugBudget = RUG_PER_RUN;
  let deepBudget = DEEP_PER_RUN;
  let liveBudget = LIVE_PER_RUN;
  const jobs: Promise<void>[] = [];
  for (const address of addresses) {
    const hit = scoreCache.get(address);
    const rugFresh = hit && now - hit.at < (hit.rug ? RUG_TTL_MS : RUG_MISS_MS);
    const needDeep = deep.has(address);
    const deepDone = (check: LaunchCheck | null) => check?.scan?.status === "done" || check?.scan?.status === "none";
    const deepFresh = !needDeep || (hit && (deepDone(hit.check) || now - hit.checkAt < 30_000));
    const wantRug = !rugFresh && rugBudget > 0;
    const wantDeep = !deepFresh && deepBudget > 0;
    // The watch is live data: re-read every LIVE_TTL_MS (the server shares one chain read per 15 s).
    const wantLive = live.has(address) && !(hit?.watchAt && now - hit.watchAt < LIVE_TTL_MS) && liveBudget > 0;
    if (wantRug) rugBudget -= 1;
    if (wantDeep) deepBudget -= 1;
    if (wantLive) liveBudget -= 1;
    jobs.push(
      (async () => {
        const entry: Scored = hit ? { ...hit } : { at: 0, rug: null, check: null, checkAt: 0 };
        if (wantRug) {
          entry.rug = await fetchRug(address).catch(() => null);
          entry.at = now;
        }
        if (wantDeep && entry.rug) {
          const { launchCheck } = await import("@/lib/launch-check.server");
          entry.check = await launchCheck(address).catch(() => entry.check);
          entry.checkAt = now;
        }
        if (wantLive && entry.rug) {
          const { rugWatch } = await import("@/lib/rug-watch.server");
          entry.watch = await rugWatch(address).catch(() => entry.watch ?? null);
          entry.watchAt = now;
        }
        if (wantRug || wantDeep || wantLive) scoreCache.set(address, entry);
        if (!entry.rug) {
          out.set(address, null);
          return;
        }
        const watch = live.has(address) ? (entry.watch ?? null) : null;
        const safety = scoreRug(entry.rug, entry.check, watch);
        out.set(address, {
          score: safety.score,
          // Every flag, not the 4 the desk shows: a block flag must never be cut off.
          flags: [...new Set([...readWatch(watch, now).flags, ...safety.flags])],
          deepDone: deepDone(entry.check),
          liveDone: watch != null,
          insiderPct: watch ? readWatch(watch, now).insiderPct : null,
        });
      })().catch(() => {
        out.set(address, null);
      }),
    );
  }
  await Promise.all(jobs);
  if (scoreCache.size > 1500) {
    for (const [key, value] of scoreCache) if (now - value.at > 30 * 60_000) scoreCache.delete(key);
  }
  return out;
}

// ---------------------------------------------------------------- the run

export type SnipeNote = { userId: string; key: string; title: string; body: string; tokenId: string };
export type SniperReport = { rules: number; candidates: number; bought: number; prompts: number; skipped: number; notes: SnipeNote[] };

export async function runSniper(sql: Sql, userId: string | null = null, now = Date.now()): Promise<SniperReport> {
  const report: SniperReport = { rules: 0, candidates: 0, bought: 0, prompts: 0, skipped: 0, notes: [] };
  await sql`update sniper_buys set status = 'expired', reason = 'not approved in time', updated_at = now() where status = 'pending' and expires_at < now()`;

  const ruleRows = userId
    ? await sql<RuleRow>`
        select r.* from sniper_rules r join profiles p on p.user_id = r.user_id and p.banned = false
        where r.user_id = ${userId} and r.enabled = true order by r.created_at asc`
    : await sql<RuleRow>`
        select r.* from sniper_rules r join profiles p on p.user_id = r.user_id and p.banned = false
        where r.enabled = true order by r.created_at asc`;
  if (!ruleRows.length) return report;
  report.rules = ruleRows.length;

  const { sharedLaunches } = await import("@/lib/launches");
  const launches: Launch[] = (await sharedLaunches()).rows;
  if (!launches.length) return report;

  const rules = ruleRows.map((row) => ({ rule: toSnipeRule(row), userId: row.user_id }));
  // Coins each rule already decided on are never looked at again.
  const decided = await sql<{ rule_id: string; address: string }>`
    select rule_id, address from sniper_buys
    where rule_id = any(${rules.map(({ rule }) => rule.id)}) and address = any(${launches.map((row) => row.address)})
  `;
  const done = new Set(decided.map((row) => `${row.rule_id}:${row.address}`));

  const candidates = new Map<string, Launch[]>();
  const want = new Set<string>();
  const deep = new Set<string>();
  const live = new Set<string>();
  for (const { rule } of rules) {
    const list = launches
      .filter((row) => !done.has(`${rule.id}:${row.address}`) && screenLaunch(rule, row, now).ok)
      .sort((a, b) => (b.created ?? 0) - (a.created ?? 0));
    if (!list.length) continue;
    candidates.set(rule.id, list);
    for (const row of list) {
      want.add(row.address);
      if (rule.deepCheck) deep.add(row.address);
      if (needsLive(rule)) live.add(row.address);
    }
  }
  if (!want.size) return report;
  report.candidates = want.size;

  // Newest first, so the coins most worth sniping use the lookup budget.
  const order = launches.filter((row) => want.has(row.address)).map((row) => row.address);
  const safety = await safetyFor(order, deep, now, live);

  let solCache = 0;
  const solUsd = async () => {
    if (solCache > 0) return solCache;
    const { solUsd: get } = await import("@/lib/wallet-tracker.server");
    solCache = await get().catch(() => 0);
    return solCache;
  };

  for (const { rule, userId: owner } of rules) {
    const list = candidates.get(rule.id);
    if (!list) continue;
    try {
      await runRule(sql, owner, rule, list, safety, now, solUsd, report);
    } catch (err) {
      console.error("[sniper] rule failed", rule.id, err);
    }
  }
  return report;
}

async function usageNow(sql: Sql, userId: string, rule: SnipeRule, now: number) {
  const rows = await sql<BuyRow>`
    select * from sniper_buys
    where rule_id = ${rule.id} and status = any(${SPENDING}) and created_at > ${new Date(now - 2 * 86_400_000)}
  `;
  const buys = rows.map(toSnipeBuy);
  let open = new Set<string>();
  if (rule.mode === "paper") {
    const ids = [...new Set(buys.filter((buy) => buy.status === "filled").map((buy) => buy.tokenId))];
    if (ids.length) {
      const held = await sql<{ token_id: string }>`
        select token_id from paper_positions where user_id = ${userId} and token_id = any(${ids}) and qty > 0`;
      open = new Set(held.map((row) => row.token_id));
    }
  }
  return usageOf(rule, buys, open, now);
}

async function runRule(
  sql: Sql,
  userId: string,
  rule: SnipeRule,
  list: Launch[],
  safety: Map<string, SnipeSafety | null>,
  now: number,
  solUsd: () => Promise<number>,
  report: SniperReport,
) {
  let usage = await usageNow(sql, userId, rule, now);
  let cash = Number.POSITIVE_INFINITY;
  if (rule.mode === "paper") {
    const rows = await sql<{ cash: number }>`select cash from paper_accounts where user_id = ${userId}`;
    cash = rows.length ? num(rows[0].cash) : 10_000;
  }
  for (const row of list) {
    const verdict = judgeSafety(rule, safety.get(row.address) ?? null);
    if (verdict === "wait") continue;
    const score = safety.get(row.address)?.score ?? null;
    if (!verdict.ok) {
      if (await claim(sql, crypto.randomUUID(), userId, rule, row, "skipped", { reason: verdict.reason, score })) report.skipped += 1;
      continue;
    }
    const sol = rule.mode === "wallet" ? await solUsd() : 0;
    const plan = planSnipe(rule, { ...usage, cash, solUsd: sol });
    // A rule-wide limit: stop for this rule. Coins stay candidates while fresh.
    if (!plan.ok) return;

    const id = crypto.randomUUID();
    if (rule.mode === "wallet") {
      const expiresAt = new Date(now + SNIPE_PROMPT_TTL_MS);
      if (!(await claim(sql, id, userId, rule, row, "pending", { score, usd: plan.usd, sol: plan.size, expiresAt }))) continue;
      report.prompts += 1;
      usage = { spentToday: usage.spentToday + plan.size, lastHour: usage.lastHour + 1, open: usage.open + 1 };
      report.notes.push({
        userId,
        key: `snipe:${id}`,
        title: `Snipe ${row.symbol}? Approve in MemeTrack`,
        body: `New launch passed ${ruleName(rule)}${score != null ? ` (safety ${Math.round(score)})` : ""}. Buy ${plan.size} SOL, expires in 2 min.`,
        tokenId: row.id,
      });
      continue;
    }

    if (!(await claim(sql, id, userId, rule, row, "filled", { score, usd: plan.usd }))) continue;
    const { applyPricedFill, livePrices } = await import("@/lib/paper-ledger.server");
    let price = (await livePrices([row.id], 0).catch(() => new Map<string, number>())).get(row.id) ?? 0;
    // Brand-new pools are often not on DexScreener yet: the feed's own price is seconds old.
    if (!(price > 0)) price = row.price;
    const result = await applyPricedFill(
      sql,
      userId,
      { id: `snipe:${id}`, time: now, side: "buy", tokenId: row.id, chain: row.chain, address: row.address, symbol: row.symbol, usd: plan.usd, fraction: 0, source: "snipe" },
      price,
    ).catch(() => ({ ok: false as const, reason: "server error" }));
    if (!result.ok) {
      await sql`update sniper_buys set status = 'failed', reason = ${result.reason}, updated_at = now() where id = ${id}`;
      continue;
    }
    await sql`update sniper_buys set fill_price = ${price}, fill_qty = ${result.qty}, usd = ${result.usd}, updated_at = now() where id = ${id}`;
    report.bought += 1;
    cash -= result.usd;
    usage = { spentToday: usage.spentToday + result.usd, lastHour: usage.lastHour + 1, open: usage.open + 1 };
    const { placeExits } = await import("@/lib/copy-trade.server");
    await placeExits(sql, userId, rule, { tokenId: row.id, chain: row.chain, address: row.address, symbol: row.symbol }, id, price, result.qty).catch((err) =>
      console.error("[sniper] exits failed", id, err),
    );
    report.notes.push({
      userId,
      key: `snipe:${id}`,
      title: `Sniped ${row.symbol} on paper`,
      body: `${unitText("paper", result.usd)} at MC $${Math.round(row.marketCap).toLocaleString("en-US")}${score != null ? ` · safety ${Math.round(score)}` : ""}${rule.stopLossPct > 0 ? ` · SL -${rule.stopLossPct}%` : ""}${rule.takeProfitPct > 0 ? ` · TP +${rule.takeProfitPct}%` : ""}`,
      tokenId: row.id,
    });
  }
}

/** Claim a decision for (rule, coin). False when this rule already decided on this coin. */
async function claim(
  sql: Sql,
  id: string,
  userId: string,
  rule: SnipeRule,
  row: Launch,
  status: SnipeStatus,
  extra: { reason?: string | null; score?: number | null; usd?: number; sol?: number; expiresAt?: Date | null } = {},
) {
  const rows = await sql<{ id: string }>`
    insert into sniper_buys (id, rule_id, user_id, token_id, chain, address, symbol, mode, status, reason, score, market_cap, liquidity, usd, sol, expires_at)
    values (${id}, ${rule.id}, ${userId}, ${row.id}, ${row.chain}, ${row.address}, ${row.symbol.slice(0, 24)}, ${rule.mode}, ${status},
      ${extra.reason ?? null}, ${extra.score == null ? null : Math.round(extra.score)}, ${row.marketCap}, ${row.liquidity},
      ${extra.usd ?? 0}, ${extra.sol ?? 0}, ${extra.expiresAt ?? null})
    on conflict (rule_id, address) do nothing returning id
  `;
  return rows.length > 0;
}

// ---------------------------------------------------------------- reads for the desk

export async function listSnipeRules(sql: Sql, userId: string): Promise<SnipeRule[]> {
  const rows = await sql<RuleRow>`select * from sniper_rules where user_id = ${userId} order by created_at asc`;
  return rows.map(toSnipeRule);
}

/** Pending prompts plus the last 2 days of decisions, newest first. */
export async function listSnipeBuys(sql: Sql, userId: string): Promise<SnipeBuy[]> {
  const rows = await sql<BuyRow>`
    select * from sniper_buys
    where user_id = ${userId} and (status = 'pending' or created_at > now() - interval '2 days')
    order by (status = 'pending') desc, created_at desc
    limit 150
  `;
  return rows.map(toSnipeBuy);
}

/** Today's spend, last-hour count and open coins for each of a user's rules. */
export async function usageByRule(sql: Sql, userId: string, rules: SnipeRule[], now = Date.now()) {
  const out: Record<string, { spentToday: number; lastHour: number; open: number }> = {};
  for (const rule of rules) out[rule.id] = await usageNow(sql, userId, rule, now);
  return out;
}
