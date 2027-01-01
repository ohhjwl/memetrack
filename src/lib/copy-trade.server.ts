/**
 * Copy trading engine (server-only).
 *
 * `runCopyTrades` is called by the scheduled /api/alerts/run (every source) and
 * by an open desk every few seconds (the sources that user copies). For each
 * source it reads the trades made since the last run, then for every rule that
 * follows it:
 *   - paper rule : fills the copy through the paper ledger at the server's own
 *                  price, and puts the rule's stop loss / take profit on the
 *                  copied amount as a paper_orders bracket;
 *   - wallet rule: records a 'pending' prompt that the desk shows as a one-tap
 *                  approve. Only the user's wallet can sign the swap.
 *
 * Every decision is a copy_trades row, claimed by (rule, source trade, side)
 * before anything trades, so overlapping runs never copy twice. A source's
 * cursor is claimed with its checked_at time, so two runs don't read it at once.
 */
import type { Sql } from "@/lib/db";
import { isDeskChain } from "@/lib/chains";
import { upstreamFetch } from "@/lib/upstream";
import { applyPricedFill, livePrices } from "@/lib/paper-ledger.server";
import { FEED_EVERY_MS, FEED_TRADERS, feedSince, readFeedCursor, readFeedState, takeFresh } from "@/lib/copy-feed-core";
import { FEED_ROW, feedOn, readFeed, saveFeedState } from "@/lib/copy-feed.server";
import type { TapeTrade } from "@/lib/platform-profile-core";
import {
  COPY_FRESH_MS,
  PROMPT_TTL_MS,
  exitPrices,
  cleanSourceKind,
  curveLiquidity,
  planCopyBuy,
  planCopySell,
  soldShare,
  sourceText,
  utcDayStart,
  type CopyMode,
  type CopyRule,
  type CopySourceKind,
  type CopyStatus,
  type CopyTrade,
  type SourceTrade,
} from "@/lib/copy-trade-core";

type RuleRow = {
  id: string;
  user_id: string;
  source_kind: string;
  source_id: string;
  source_user: string | null;
  label: string;
  mode: string;
  enabled: boolean;
  size_kind: string;
  amount: number;
  ratio: number;
  max_per_trade: number;
  daily_cap: number;
  max_open: number;
  min_source_usd: number;
  min_liquidity: number;
  min_mcap: number;
  max_mcap: number;
  stop_loss_pct: number;
  take_profit_pct: number;
  copy_sells: boolean;
  once_per_coin: boolean;
  created_at: unknown;
};

export type TradeRow = {
  id: string;
  rule_id: string;
  user_id: string;
  source_ref: string;
  side: string;
  token_id: string;
  chain: string;
  address: string;
  symbol: string;
  mode: string;
  status: string;
  reason: string | null;
  source_usd: number;
  source_fraction: number;
  usd: number;
  sol: number;
  fill_price: number | null;
  fill_qty: number | null;
  fill_pnl: number | null;
  signature: string | null;
  expires_at: unknown;
  created_at: unknown;
};

/** A source is read at most this often (wallet reads cost RPC calls). */
const WALLET_EVERY_MS = 15_000;
const TRADER_EVERY_MS = 4_000;
const everyMs = (kind: string) => (kind === "wallet" ? WALLET_EVERY_MS : TRADER_EVERY_MS);
const SIGS_PER_WALLET = 15;
const SOURCES_PER_RUN = 40;
/** How long a paper copy's stop loss / take profit stays open. */
const EXIT_DAYS = 30;

const STATUSES = new Set<CopyStatus>(["filled", "skipped", "failed", "pending", "sent", "dismissed", "expired"]);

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

export function toRule(row: RuleRow): CopyRule {
  return {
    id: row.id,
    sourceKind: cleanSourceKind(row.source_kind),
    sourceId: row.source_id,
    label: row.label,
    mode: row.mode === "wallet" ? "wallet" : "paper",
    enabled: row.enabled === true,
    sizeKind: row.size_kind === "ratio" ? "ratio" : "fixed",
    amount: num(row.amount),
    ratio: num(row.ratio),
    maxPerTrade: num(row.max_per_trade),
    dailyCap: num(row.daily_cap),
    maxOpen: num(row.max_open),
    minSourceUsd: num(row.min_source_usd),
    minLiquidity: num(row.min_liquidity),
    minMcap: num(row.min_mcap),
    maxMcap: num(row.max_mcap),
    stopLossPct: num(row.stop_loss_pct),
    takeProfitPct: num(row.take_profit_pct),
    copySells: row.copy_sells === true,
    oncePerCoin: row.once_per_coin === true,
    createdAt: ms(row.created_at) ?? 0,
  };
}

export function toTrade(row: TradeRow): CopyTrade {
  return {
    id: row.id,
    ruleId: row.rule_id,
    side: row.side === "sell" ? "sell" : "buy",
    tokenId: row.token_id,
    chain: row.chain,
    address: row.address,
    symbol: row.symbol,
    mode: row.mode === "wallet" ? "wallet" : "paper",
    status: STATUSES.has(row.status as CopyStatus) ? (row.status as CopyStatus) : "skipped",
    reason: row.reason,
    sourceUsd: num(row.source_usd),
    sourceFraction: num(row.source_fraction),
    usd: num(row.usd),
    sol: num(row.sol),
    fillPrice: row.fill_price == null ? null : num(row.fill_price),
    fillQty: row.fill_qty == null ? null : num(row.fill_qty),
    fillPnl: row.fill_pnl == null ? null : num(row.fill_pnl),
    signature: row.signature,
    expiresAt: ms(row.expires_at),
    createdAt: ms(row.created_at) ?? 0,
  };
}

// ---------------------------------------------------------------- market data

type Market = { price: number; marketCap: number; liquidity: number; symbol: string };
type Pair = {
  chainId?: string;
  dexId?: string;
  baseToken?: { address?: string; symbol?: string };
  priceUsd?: string;
  marketCap?: number;
  fdv?: number;
  liquidity?: { usd?: number };
};

/** Price, market cap and liquidity for `chain:address` ids (deepest pool wins). */
async function markets(tokenIds: string[], solUsd: () => Promise<number>): Promise<Map<string, Market>> {
  const out = new Map<string, Market>();
  // Coins still on pump.fun's bonding curve come without a liquidity number.
  const onCurve = new Set<string>();
  const byChain = new Map<string, string[]>();
  for (const id of new Set(tokenIds)) {
    const [chain, address] = id.split(":");
    if (!chain || !address) continue;
    byChain.set(chain, [...(byChain.get(chain) ?? []), address]);
  }
  const jobs: Promise<void>[] = [];
  for (const [chain, list] of byChain) {
    for (let i = 0; i < list.length && i < 150; i += 30) {
      const slice = list.slice(i, i + 30);
      jobs.push(
        upstreamFetch(`https://api.dexscreener.com/tokens/v1/${encodeURIComponent(chain)}/${slice.map(encodeURIComponent).join(",")}`, {
          timeoutMs: 6000,
        })
          .then((res) => (res.ok ? (res.json() as Promise<Pair[]>) : []))
          .then((pairs) => {
            for (const pair of Array.isArray(pairs) ? pairs : []) {
              const address = pair.baseToken?.address;
              const price = num(pair.priceUsd);
              if (!address || !(price > 0)) continue;
              const id = `${chain}:${address}`;
              const liquidity = num(pair.liquidity?.usd);
              const prev = out.get(id);
              if (prev && prev.liquidity >= liquidity) continue;
              if (pair.dexId === "pumpfun" && !(liquidity > 0)) onCurve.add(id);
              else onCurve.delete(id);
              out.set(id, { price, liquidity, marketCap: num(pair.marketCap) || num(pair.fdv), symbol: pair.baseToken?.symbol || "?" });
            }
          })
          .catch(() => undefined),
      );
    }
  }
  await Promise.all(jobs);
  if (onCurve.size) {
    const sol = await solUsd();
    for (const id of onCurve) {
      const market = out.get(id);
      if (market) market.liquidity = curveLiquidity(market.marketCap, sol);
    }
  }
  return out;
}

// ---------------------------------------------------------------- reading sources

type Read = { trades: SourceTrade[]; next: string };

async function readWallet(address: string, lastRef: string, now: number, solUsd: () => Promise<number>): Promise<Read> {
  const { signatures, swapsFor, coinMeta } = await import("@/lib/wallet-tracker.server");
  const sigs = await signatures(address, { limit: SIGS_PER_WALLET, until: lastRef || undefined, recent: Boolean(lastRef) });
  const next = sigs[0]?.signature ?? lastRef;
  // First sight: remember where history ends, copy nothing.
  if (!lastRef || sigs.length === 0) return { trades: [], next };
  const fresh = sigs.filter((row) => !row.err && (!row.blockTime || now - row.blockTime * 1000 < COPY_FRESH_MS));
  const swaps = await swapsFor(address, fresh, 3);
  if (!swaps.length) return { trades: [], next };
  const [meta, sol] = await Promise.all([coinMeta(swaps.map((swap) => swap.mint)), solUsd()]);
  const trades = swaps.map((swap): SourceTrade => {
    const info = meta.get(swap.mint);
    const price = info?.price ?? 0;
    const usd = swap.stable > 0 ? swap.stable : swap.sol > 0 && sol > 0 ? swap.sol * sol : swap.qty * price;
    return {
      ref: swap.id,
      time: swap.time,
      side: swap.side,
      tokenId: `solana:${swap.mint}`,
      chain: "solana",
      address: swap.mint,
      symbol: info?.symbol || `${swap.mint.slice(0, 4)}…`,
      usd,
      price,
      marketCap: info?.marketCap ?? 0,
      liquidity: info?.dex === "pumpfun" && !(info.liquidity > 0) ? curveLiquidity(info.marketCap, sol) : (info?.liquidity ?? 0),
      fraction: swap.side === "sell" ? soldShare(swap.qty, num((swap as { left?: number }).left)) : 0,
    };
  });
  // Oldest first, so a buy then a sell in the same window copy in order.
  return { trades: trades.reverse(), next };
}

async function readTrader(sql: Sql, userId: string, lastRef: string, now: number, solUsd: () => Promise<number>): Promise<Read> {
  const after = /^\d+$/.test(lastRef) ? lastRef : "";
  if (!after) {
    const top = await sql<{ id: string }>`select coalesce(max(id), 0)::text as id from paper_trades where user_id = ${userId}`;
    return { trades: [], next: top[0]?.id ?? "0" };
  }
  const rows = await sql<{
    id: string;
    side: string;
    token_id: string;
    chain: string;
    address: string;
    symbol: string;
    price: number;
    qty: number;
    usd: number;
    source: string;
    created_at: unknown;
  }>`
    select id::text as id, side, token_id, chain, address, symbol, price, qty, usd, source, created_at
    from paper_trades where user_id = ${userId} and id > ${after}::bigint order by id asc limit 50
  `;
  if (!rows.length) return { trades: [], next: after };
  const next = rows[rows.length - 1].id;
  // Copies of copies are skipped, so two traders copying each other can't loop.
  const own = rows.filter((row) => row.source !== "copy");
  if (!own.length) return { trades: [], next };
  const held = await sql<{ token_id: string; qty: number }>`
    select token_id, qty from paper_positions where user_id = ${userId} and token_id = any(${[...new Set(own.map((row) => row.token_id))]})
  `;
  const left = new Map(held.map((row) => [row.token_id, num(row.qty)]));
  const info = await markets(own.filter((row) => row.side === "buy").map((row) => row.token_id), solUsd);
  return {
    next,
    trades: own.map((row): SourceTrade => {
      const market = info.get(row.token_id);
      return {
        ref: `pt:${row.id}`,
        time: ms(row.created_at) ?? now,
        side: row.side === "sell" ? "sell" : "buy",
        tokenId: row.token_id,
        chain: row.chain,
        address: row.address,
        symbol: row.symbol,
        usd: num(row.usd),
        price: num(row.price),
        marketCap: market?.marketCap ?? 0,
        liquidity: market?.liquidity ?? 0,
        fraction: row.side === "sell" ? soldShare(num(row.qty), left.get(row.token_id) ?? 0) : 0,
      };
    }),
  };
}

/** Trades from the pump.fun / Fomo feed, with the coin's market now. */
async function priceTape(tape: TapeTrade[], solUsd: () => Promise<number>): Promise<SourceTrade[]> {
  const info = await markets(tape.map((row) => `${row.chain}:${row.address}`), solUsd);
  // The desk uses DexScreener's spelling of an EVM address; the feed may use another letter case.
  const spelled = new Map([...info.keys()].map((id) => [id.toLowerCase(), id]));
  return tape.map((row): SourceTrade => {
    const raw = `${row.chain}:${row.address}`;
    const tokenId = row.chain === "solana" ? raw : (spelled.get(raw.toLowerCase()) ?? raw);
    const market = info.get(tokenId);
    return {
      ref: `ct:${row.ref}`,
      time: row.time,
      side: row.side,
      tokenId,
      chain: row.chain,
      address: tokenId.slice(tokenId.indexOf(":") + 1),
      symbol: market?.symbol || row.symbol,
      usd: row.usd,
      price: market?.price ?? 0,
      marketCap: market?.marketCap ?? 0,
      liquidity: market?.liquidity ?? 0,
      // The feed doesn't say how much of their bag they sold, so a sell closes the whole copy.
      fraction: row.side === "sell" ? 1 : 0,
    };
  });
}

// ---------------------------------------------------------------- the run

export type CopyNote = { userId: string; key: string; title: string; body: string; tokenId: string; /** Opens this page instead of the coin. */ path?: string };
export type CopyRunReport = { sources: number; copied: number; prompts: number; skipped: number; notes: CopyNote[] };

export async function runCopyTrades(sql: Sql, userId: string | null = null, now = Date.now()): Promise<CopyRunReport> {
  const report: CopyRunReport = { sources: 0, copied: 0, prompts: 0, skipped: 0, notes: [] };
  await sql`update copy_trades set status = 'expired', reason = 'not approved in time', updated_at = now() where status = 'pending' and expires_at < now()`;

  // The sources to read: this user's, or everyone's. Every rule on a source is
  // served when it is read, since the cursor moves for all of them at once.
  const sourceRows = userId
    ? await sql<{ source_kind: string; source_id: string }>`
        select distinct source_kind, source_id from copy_rules where user_id = ${userId} and enabled = true`
    : await sql<{ source_kind: string; source_id: string }>`
        select distinct r.source_kind, r.source_id from copy_rules r join profiles p on p.user_id = r.user_id and p.banned = false
        where r.enabled = true`;
  if (!sourceRows.length) return report;

  const cursors = await sql<{ source_kind: string; source_id: string; checked_at: unknown }>`
    select source_kind, source_id, checked_at from copy_cursors
    where source_kind || ':' || source_id = any(${sourceRows.map((row) => `${row.source_kind}:${row.source_id}`)})
  `;
  const checked = new Map(cursors.map((row) => [`${row.source_kind}:${row.source_id}`, ms(row.checked_at) ?? 0]));
  const due = sourceRows
    .filter((row) => row.source_kind !== "platform" && now - (checked.get(`${row.source_kind}:${row.source_id}`) ?? 0) >= everyMs(row.source_kind))
    .sort((a, b) => (checked.get(`${a.source_kind}:${a.source_id}`) ?? 0) - (checked.get(`${b.source_kind}:${b.source_id}`) ?? 0))
    .slice(0, SOURCES_PER_RUN);

  let solCache = 0;
  const solUsd = async () => {
    if (solCache > 0) return solCache;
    const { solUsd: get } = await import("@/lib/wallet-tracker.server");
    solCache = await get().catch(() => 0);
    return solCache;
  };

  let next = 0;
  const worker = async () => {
    while (next < due.length) {
      const source = due[next++];
      try {
        await runSource(sql, cleanSourceKind(source.source_kind), source.source_id, now, solUsd, report);
      } catch (err) {
        console.error("[copy] source failed", source.source_kind, source.source_id.slice(0, 6), err);
      }
    }
  };
  const jobs = Array.from({ length: Math.min(4, due.length) }, worker);
  if (sourceRows.some((row) => row.source_kind === "platform")) {
    jobs.push(runPlatforms(sql, now, solUsd, report).catch((err) => console.error("[copy] pump.fun / Fomo run failed", err)));
  }
  await Promise.all(jobs);
  return report;
}

async function claimCursor(sql: Sql, kind: string, id: string, everyMs: number): Promise<{ lastRef: string } | null> {
  const fresh = await sql<{ last_ref: string }>`
    insert into copy_cursors (source_kind, source_id, last_ref, checked_at) values (${kind}, ${id}, '', now())
    on conflict do nothing returning last_ref
  `;
  if (fresh.length) return { lastRef: "" };
  const seconds = Math.max(1, Math.floor(everyMs / 1000) - 1);
  const rows = await sql<{ last_ref: string }>`
    update copy_cursors set checked_at = now()
    where source_kind = ${kind} and source_id = ${id} and checked_at < now() - make_interval(secs => ${seconds})
    returning last_ref
  `;
  return rows.length ? { lastRef: rows[0].last_ref } : null;
}

async function runSource(
  sql: Sql,
  kind: CopySourceKind,
  sourceId: string,
  now: number,
  solUsd: () => Promise<number>,
  report: CopyRunReport,
) {
  const cursor = await claimCursor(sql, kind, sourceId, everyMs(kind));
  if (!cursor) return;
  report.sources += 1;

  const ruleRows = await sql<RuleRow>`
    select r.* from copy_rules r join profiles p on p.user_id = r.user_id and p.banned = false
    where r.source_kind = ${kind} and r.source_id = ${sourceId} and r.enabled = true
  `;
  if (!ruleRows.length) return;

  let read: Read;
  if (kind === "wallet") {
    read = await readWallet(sourceId, cursor.lastRef, now, solUsd);
  } else {
    const owner = ruleRows.find((row) => row.source_user)?.source_user ?? "";
    const visible = owner
      ? await sql<{ hidden: boolean }>`select leaderboard_hidden as hidden from profiles where user_id = ${owner} and banned = false`
      : [];
    // A trader who hides from the board (or is banned) can't be copied any more.
    if (!visible.length || visible[0].hidden) {
      await sql`update copy_cursors set last_ref = '' where source_kind = ${kind} and source_id = ${sourceId}`;
      return;
    }
    read = await readTrader(sql, owner, cursor.lastRef, now, solUsd);
  }
  if (read.next !== cursor.lastRef) {
    await sql`update copy_cursors set last_ref = ${read.next} where source_kind = ${kind} and source_id = ${sourceId}`;
  }
  await copyAll(sql, ruleRows, read.trades, now, solUsd, report);
}

/**
 * Every copied pump.fun / Fomo trader, whoever copies them, in one shared read: whichever desk or
 * scheduler run gets the lease serves all of them. Up to 25 traders a read, longest unread first.
 */
async function runPlatforms(sql: Sql, now: number, solUsd: () => Promise<number>, report: CopyRunReport) {
  if (!feedOn()) return;
  const lease = await claimCursor(sql, "platform", FEED_ROW, FEED_EVERY_MS);
  if (!lease) return;
  const sources = await sql<{ source_id: string; last_ref: string | null }>`
    select s.source_id, c.last_ref
    from (select distinct r.source_id from copy_rules r join profiles p on p.user_id = r.user_id and p.banned = false
          where r.source_kind = 'platform' and r.enabled = true) s
    left join copy_cursors c on c.source_kind = 'platform' and c.source_id = s.source_id
    order by c.checked_at asc nulls first limit ${FEED_TRADERS}
  `;
  const known = sources.map((row) => {
    const cursor = readFeedCursor(row.last_ref ?? "");
    // First sight: start from now, copy nothing.
    return { id: row.source_id, handle: row.source_id.slice(row.source_id.indexOf(":") + 1), cursor: cursor ?? { from: now, seen: {} }, since: cursor ? feedSince(cursor, now, COPY_FRESH_MS) : now };
  });
  const wants = new Map<string, number>();
  for (const row of known) wants.set(row.handle, Math.min(row.since, wants.get(row.handle) ?? row.since));
  const read = await readFeed([...wants].map(([handle, since]) => ({ handle, since })));
  await saveFeedState(sql, read.status, readFeedState(lease.lastRef), now);

  for (const row of known) {
    const trades = read.trades.get(row.handle);
    // Not read this time: the cursor stays, so nothing is lost.
    if (!trades) continue;
    report.sources += 1;
    const { fresh, next } = takeFresh(row.cursor, trades, row.since);
    await sql`
      insert into copy_cursors (source_kind, source_id, last_ref, checked_at) values ('platform', ${row.id}, ${JSON.stringify(next)}, now())
      on conflict (source_kind, source_id) do update set last_ref = excluded.last_ref, checked_at = excluded.checked_at
    `;
    // They also trade on chains the desk doesn't have; those can't be copied.
    const usable = fresh.filter((trade) => isDeskChain(trade.chain));
    if (!usable.length) continue;
    const ruleRows = await sql<RuleRow>`
      select r.* from copy_rules r join profiles p on p.user_id = r.user_id and p.banned = false
      where r.source_kind = 'platform' and r.source_id = ${row.id} and r.enabled = true
    `;
    await copyAll(sql, ruleRows, await priceTape(usable, solUsd), now, solUsd, report);
  }
}

/** Put a source's new trades through every rule that follows it. */
async function copyAll(sql: Sql, ruleRows: RuleRow[], trades: SourceTrade[], now: number, solUsd: () => Promise<number>, report: CopyRunReport) {
  const rules = ruleRows.map((row) => ({ rule: toRule(row), userId: row.user_id }));
  for (const trade of trades) {
    for (const { rule, userId } of rules) {
      // Someone else may already be copying this source: a new rule only copies what comes after it.
      if (trade.time > 0 && trade.time < rule.createdAt) continue;
      try {
        if (trade.side === "buy") await copyBuy(sql, userId, rule, trade, now, solUsd, report);
        else await copySell(sql, userId, rule, trade, report);
      } catch (err) {
        console.error("[copy] copy failed", rule.id, err);
      }
    }
  }
}

/** Claim a copy decision. False when this rule already handled this source trade. */
async function claimTrade(
  sql: Sql,
  id: string,
  userId: string,
  rule: CopyRule,
  trade: SourceTrade,
  status: CopyStatus,
  extra: { reason?: string | null; usd?: number; sol?: number; expiresAt?: Date | null } = {},
) {
  const rows = await sql<{ id: string }>`
    insert into copy_trades (id, rule_id, user_id, source_ref, side, token_id, chain, address, symbol, mode, status, reason,
      source_usd, source_fraction, usd, sol, expires_at)
    values (${id}, ${rule.id}, ${userId}, ${trade.ref}, ${trade.side}, ${trade.tokenId}, ${trade.chain}, ${trade.address}, ${trade.symbol},
      ${rule.mode}, ${status}, ${extra.reason ?? null}, ${trade.usd}, ${trade.fraction}, ${extra.usd ?? 0}, ${extra.sol ?? 0}, ${extra.expiresAt ?? null})
    on conflict (rule_id, source_ref, side) do nothing returning id
  `;
  return rows.length > 0;
}

/** Coins this rule holds a copy of, and how much of each (paper: capped at the server position). */
async function copiedHoldings(sql: Sql, userId: string, rule: CopyRule, approvedOnly = false): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (rule.mode === "paper") {
    const rows = await sql<{ token_id: string; qty: number; held: number }>`
      select t.token_id,
        sum(case when t.side = 'buy' then t.fill_qty else -t.fill_qty end) as qty,
        max(coalesce(p.qty, 0)) as held
      from copy_trades t left join paper_positions p on p.user_id = t.user_id and p.token_id = t.token_id
      where t.rule_id = ${rule.id} and t.status = 'filled'
      group by t.token_id
    `;
    for (const row of rows) {
      const qty = Math.min(num(row.qty), num(row.held));
      if (qty > 0) out.set(row.token_id, qty);
    }
    return out;
  }
  // Wallet: the server can't see the balance, so a coin counts as open from an
  // approved copy buy until an approved copy sell of all of it (or 14 days).
  // Buy limits also count prompts still waiting; sells only follow approved buys.
  const statuses = approvedOnly ? ["sent"] : ["sent", "pending"];
  const rows = await sql<{ token_id: string; side: string; source_fraction: number }>`
    select token_id, side, source_fraction from copy_trades
    where rule_id = ${rule.id} and status = any(${statuses}) and created_at > now() - interval '14 days'
    order by created_at asc
  `;
  for (const row of rows) {
    if (row.side === "buy") out.set(row.token_id, 1);
    else if (num(row.source_fraction) >= 0.95) out.delete(row.token_id);
  }
  return out;
}

async function copyBuy(
  sql: Sql,
  userId: string,
  rule: CopyRule,
  trade: SourceTrade,
  now: number,
  solUsd: () => Promise<number>,
  report: CopyRunReport,
) {
  const id = crypto.randomUUID();
  const dayStart = new Date(utcDayStart(now));
  const unit = rule.mode === "paper" ? "usd" : "sol";
  const spent =
    unit === "usd"
      ? await sql<{ total: number }>`
          select coalesce(sum(usd), 0) as total from copy_trades
          where rule_id = ${rule.id} and side = 'buy' and status in ('filled', 'pending', 'sent') and created_at >= ${dayStart}`
      : await sql<{ total: number }>`
          select coalesce(sum(sol), 0) as total from copy_trades
          where rule_id = ${rule.id} and side = 'buy' and status in ('filled', 'pending', 'sent') and created_at >= ${dayStart}`;
  const open = await copiedHoldings(sql, userId, rule);
  let cash = Number.POSITIVE_INFINITY;
  if (rule.mode === "paper") {
    const rows = await sql<{ cash: number }>`select cash from paper_accounts where user_id = ${userId}`;
    cash = rows.length ? num(rows[0].cash) : 10_000;
  }
  const sol = rule.mode === "wallet" || rule.sizeKind === "ratio" ? await solUsd() : 0;
  const plan = planCopyBuy(rule, trade, { spentToday: num(spent[0]?.total), openCoins: [...open.keys()], solUsd: sol, cash, now });

  if (!plan.ok) {
    if (await claimTrade(sql, id, userId, rule, trade, "skipped", { reason: plan.reason })) report.skipped += 1;
    return;
  }

  if (rule.mode === "wallet") {
    const expiresAt = new Date(now + PROMPT_TTL_MS);
    if (!(await claimTrade(sql, id, userId, rule, trade, "pending", { usd: plan.usd, sol: plan.size, expiresAt }))) return;
    report.prompts += 1;
    report.notes.push({
      userId,
      key: `copy:${id}`,
      title: `Approve copy: buy ${trade.symbol}`,
      body: `${sourceText(rule)} bought ~$${Math.round(trade.usd)}. Tap to copy with ${plan.size} SOL (expires in 3 min).`,
      tokenId: trade.tokenId,
    });
    return;
  }

  if (!(await claimTrade(sql, id, userId, rule, trade, "filled", { usd: plan.usd }))) return;
  const price = (await livePrices([trade.tokenId], 0)).get(trade.tokenId) ?? 0;
  const result = await applyPricedFill(
    sql,
    userId,
    { id: `copy:${id}`, time: now, side: "buy", tokenId: trade.tokenId, chain: trade.chain, address: trade.address, symbol: trade.symbol, usd: plan.usd, fraction: 0, source: "copy" },
    price,
  ).catch(() => ({ ok: false as const, reason: "server error" }));
  if (!result.ok) {
    await sql`update copy_trades set status = 'failed', reason = ${result.reason}, updated_at = now() where id = ${id}`;
    return;
  }
  await sql`
    update copy_trades set fill_price = ${price}, fill_qty = ${result.qty}, usd = ${result.usd}, updated_at = now() where id = ${id}
  `;
  report.copied += 1;
  await placeExits(sql, userId, rule, trade, id, price, result.qty);
  report.notes.push({
    userId,
    key: `copy:${id}`,
    title: `Copied ${sourceText(rule)}: bought ${trade.symbol}`,
    body: `Paper buy of $${result.usd.toFixed(2)}${rule.stopLossPct > 0 ? ` · stop loss -${rule.stopLossPct}%` : ""}${rule.takeProfitPct > 0 ? ` · take profit +${rule.takeProfitPct}%` : ""}`,
    tokenId: trade.tokenId,
  });
}

/** The rule's stop loss / take profit, on the copied amount only, as a paper order bracket (group = copy id). Also used by the launch sniper. */
export async function placeExits(
  sql: Sql,
  userId: string,
  rule: Pick<CopyRule, "stopLossPct" | "takeProfitPct">,
  trade: Pick<SourceTrade, "tokenId" | "chain" | "address" | "symbol">,
  copyId: string,
  price: number,
  qty: number,
) {
  const { stop, take } = exitPrices(rule, price);
  if (!(qty > 0) || (!stop && !take)) return;
  const expires = new Date(Date.now() + EXIT_DAYS * 86_400_000);
  const group = stop && take ? copyId : null;
  if (take) {
    await sql`
      insert into paper_orders (id, user_id, token_id, chain, address, symbol, side, kind, above, trigger_price, metric, target, usd, fraction, qty, group_id, expires_at)
      values (${crypto.randomUUID()}, ${userId}, ${trade.tokenId}, ${trade.chain}, ${trade.address}, ${trade.symbol}, 'sell', 'limit',
        true, ${take}, 'price', ${take}, 0, 1, ${qty}, ${group}, ${expires})
    `;
  }
  if (stop) {
    await sql`
      insert into paper_orders (id, user_id, token_id, chain, address, symbol, side, kind, above, trigger_price, metric, target, usd, fraction, qty, group_id, expires_at)
      values (${crypto.randomUUID()}, ${userId}, ${trade.tokenId}, ${trade.chain}, ${trade.address}, ${trade.symbol}, 'sell', 'stop',
        false, ${stop}, 'price', ${stop}, 0, 1, ${qty}, ${group}, ${expires})
    `;
  }
}

async function copySell(sql: Sql, userId: string, rule: CopyRule, trade: SourceTrade, report: CopyRunReport) {
  const open = await copiedHoldings(sql, userId, rule, true);
  // The same EVM address can come in another letter case than the copy was saved with.
  const same = trade.chain === "solana" ? undefined : [...open.keys()].find((id) => id.toLowerCase() === trade.tokenId.toLowerCase());
  if (same && same !== trade.tokenId) trade = { ...trade, tokenId: same, address: same.slice(same.indexOf(":") + 1) };
  const copied = open.get(trade.tokenId) ?? 0;
  const share = planCopySell(rule, trade, copied);
  // Nothing copied of this coin, or sells aren't copied: stay quiet.
  if (!(share > 0)) return;
  const id = crypto.randomUUID();

  if (rule.mode === "wallet") {
    if (!(await claimTrade(sql, id, userId, rule, { ...trade, fraction: share }, "pending", { expiresAt: new Date(Date.now() + PROMPT_TTL_MS) }))) return;
    report.prompts += 1;
    report.notes.push({
      userId,
      key: `copy:${id}`,
      title: `Approve copy: sell ${trade.symbol}`,
      body: `${sourceText(rule)} sold ${share >= 1 ? "all" : `${Math.round(share * 100)}%`} of it. Tap to sell the same share (expires in 3 min).`,
      tokenId: trade.tokenId,
    });
    return;
  }

  const held = await sql<{ qty: number }>`select qty from paper_positions where user_id = ${userId} and token_id = ${trade.tokenId}`;
  const position = num(held[0]?.qty);
  if (!(position > 0)) return;
  let fraction = Math.min(1, (copied * share) / position);
  if (fraction >= 0.995) fraction = 1;
  if (!(await claimTrade(sql, id, userId, rule, { ...trade, fraction: share }, "filled"))) return;
  const price = (await livePrices([trade.tokenId], 0)).get(trade.tokenId) ?? 0;
  const result = await applyPricedFill(
    sql,
    userId,
    { id: `copy:${id}`, time: Date.now(), side: "sell", tokenId: trade.tokenId, chain: trade.chain, address: trade.address, symbol: trade.symbol, usd: 0, fraction, source: "copy" },
    price,
  ).catch(() => ({ ok: false as const, reason: "server error" }));
  if (!result.ok) {
    await sql`update copy_trades set status = 'failed', reason = ${result.reason}, updated_at = now() where id = ${id}`;
    return;
  }
  await sql`
    update copy_trades set fill_price = ${price}, fill_qty = ${result.qty}, usd = ${result.usd}, fill_pnl = ${result.pnl}, updated_at = now()
    where id = ${id}
  `;
  report.copied += 1;
  // Out of the copy entirely: its stop loss / take profit have nothing left to sell.
  if (share >= 1) {
    await sql`
      update paper_orders set status = 'cancelled', reason = 'copy closed: they sold', updated_at = now()
      where user_id = ${userId} and token_id = ${trade.tokenId} and status = 'open'
        and group_id in (select id from copy_trades where rule_id = ${rule.id} and token_id = ${trade.tokenId} and side = 'buy')
    `;
  }
  report.notes.push({
    userId,
    key: `copy:${id}`,
    title: `Copied ${sourceText(rule)}: sold ${trade.symbol}`,
    body: `Paper sell of $${result.usd.toFixed(2)} · P&L ${result.pnl >= 0 ? "+" : "-"}$${Math.abs(result.pnl).toFixed(2)}`,
    tokenId: trade.tokenId,
  });
}

// ---------------------------------------------------------------- notifications

/** Send copy notes by push / Telegram to the people who turned those on. Each note once. */
export async function notifyCopies(sql: Sql, notes: CopyNote[]) {
  if (!notes.length) return 0;
  const { deliver } = await import("@/lib/alerts/engine.server");
  const users = [...new Set(notes.map((note) => note.userId))];
  const prefs = await sql<{ user_id: string; push_on: boolean; tg_on: boolean; tg_chat_id: string | null }>`
    select user_id, push_on, tg_on, tg_chat_id from alert_prefs
    where user_id = any(${users}) and (push_on = true or (tg_on = true and tg_chat_id is not null))
  `;
  const byUser = new Map(prefs.map((pref) => [pref.user_id, pref]));
  let sent = 0;
  for (const note of notes) {
    const pref = byUser.get(note.userId);
    if (!pref) continue;
    const claimed = await sql<{ key: string }>`
      insert into alert_log (user_id, key) values (${note.userId}, ${note.key}) on conflict do nothing returning key
    `;
    if (!claimed.length) continue;
    sent += await deliver(note.userId, pref, { title: note.title, body: note.body, tokenId: note.tokenId, path: note.path }).catch(() => 0);
  }
  return sent;
}

// ---------------------------------------------------------------- reads for the desk

export async function listRules(sql: Sql, userId: string): Promise<CopyRule[]> {
  const rows = await sql<RuleRow>`select * from copy_rules where user_id = ${userId} order by created_at asc`;
  return rows.map(toRule);
}

/** Pending prompts plus the last 3 days of decisions, newest first. */
export async function listCopyTrades(sql: Sql, userId: string): Promise<CopyTrade[]> {
  const rows = await sql<TradeRow>`
    select * from copy_trades
    where user_id = ${userId} and (status = 'pending' or created_at > now() - interval '3 days')
    order by (status = 'pending') desc, created_at desc
    limit 120
  `;
  return rows.map(toTrade);
}

export type { CopyMode };
