/**
 * Chain tracker rules: turns raw GeckoTerminal pools/trades and Solana RPC
 * answers into one on-chain activity feed (whale swaps, new pools, liquidity
 * adds and drops) plus network stats. Pure, so the server, the browser
 * fallback and the tests share it.
 */

export type ChainKind = "buy" | "sell" | "pool" | "liq-add" | "liq-drop";

export type ChainToken = {
  address: string;
  symbol: string;
  name: string;
  image?: string;
  pair: string;
  dex: string;
  price: number;
  marketCap: number;
  liquidity: number;
};

export type ChainEvent = {
  /** Stable id: the same swap or pool seen twice is one row. */
  id: string;
  kind: ChainKind;
  /** When it happened on chain (swaps, pools) or when the change was seen (liquidity). */
  at: number;
  /** Swap size, pool liquidity, or the size of the liquidity change, in USD. */
  usd: number;
  token: ChainToken;
  /** Signer of the swap. */
  wallet?: string;
  /** Transaction signature. */
  tx?: string;
  /** Token amount of the swap. */
  amount?: number;
  /** Liquidity before and after, for liquidity events. */
  liqBefore?: number;
  liqAfter?: number;
};

export type PoolSnap = ChainToken & { created?: number; volume24: number };

export type ChainStats = {
  at: number;
  slot: number;
  /** All transactions per second, averaged over the last few minutes. */
  tps: number;
  /** User (non-vote) transactions per second. */
  userTps: number;
  epoch: number;
  /** 0..1 through the current epoch. */
  epochProgress: number;
  /** Rough time left in the epoch, ms. */
  epochLeftMs: number;
  /** Average slot time, ms. */
  slotMs: number;
  solUsd: number;
  /** Priority fee, micro-lamports per compute unit, median and 75th percentile of recent slots. */
  priorityP50: number;
  priorityP75: number;
  /** Typical swap cost (base fee + median priority on 200k CU), USD. */
  swapCostUsd: number;
};

export const MIN_USD_STEPS = [500, 1_000, 2_500, 5_000, 10_000, 25_000, 50_000] as const;
export const KIND_FILTERS = ["all", "swaps", "buys", "sells", "pools", "liquidity"] as const;
export type KindFilter = (typeof KIND_FILTERS)[number];

export type ChainFilters = { kind: KindFilter; minUsd: number };
export const DEFAULT_CHAIN_FILTERS: ChainFilters = { kind: "all", minUsd: 2_500 };

/** Smallest swap the server keeps. The browser filters up from here. */
export const SERVER_MIN_SWAP_USD = 500;
/** Events older than this drop off the feed. */
export const KEEP_MS = 3 * 60 * 60 * 1000;
export const EVENT_LIMIT = 300;
/** New pools only count as events while younger than this. */
export const POOL_MAX_AGE_MS = 60 * 60 * 1000;

/** Liquidity rules: a drop must lose this share and at least this many dollars. */
export const LIQ_DROP_SHARE = 0.6;
export const LIQ_DROP_MIN_USD = 1_500;
export const LIQ_ADD_SHARE = 0.6;
export const LIQ_ADD_MIN_USD = 5_000;

const ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{60,100}$/;

/** Base mints that are the "quote" side of most pools, never the coin being traded. */
const QUOTES = new Set([
  "So11111111111111111111111111111111111111112",
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
]);

export function num(value: unknown): number {
  const n = typeof value === "number" ? value : Number.parseFloat(String(value ?? ""));
  return Number.isFinite(n) ? n : 0;
}

export function isAddress(value: unknown): value is string {
  return typeof value === "string" && ADDRESS_RE.test(value);
}

function geckoAddress(id: string | undefined) {
  if (!id) return "";
  const at = id.indexOf("_");
  return at >= 0 ? id.slice(at + 1) : id;
}

export function normDex(id: string | undefined | null): string {
  const raw = String(id || "").toLowerCase();
  if (raw.includes("pump")) return raw.includes("swap") || raw.includes("amm") ? "pumpswap" : "pumpfun";
  if (raw.includes("raydium")) return "raydium";
  if (raw.includes("meteora")) return "meteora";
  if (raw.includes("orca")) return "orca";
  if (raw.includes("launch")) return "launchlab";
  return raw.replace(/[^a-z0-9-]/g, "").slice(0, 24) || "dex";
}

/* ---------- GeckoTerminal ---------- */

type GeckoPool = {
  id?: string;
  attributes?: {
    name?: string;
    address?: string;
    base_token_price_usd?: string | null;
    pool_created_at?: string | null;
    fdv_usd?: string | null;
    market_cap_usd?: string | null;
    reserve_in_usd?: string | null;
    volume_usd?: Partial<Record<"m5" | "h1" | "h6" | "h24", string | number | null>>;
  };
  relationships?: {
    base_token?: { data?: { id?: string } };
    quote_token?: { data?: { id?: string } };
    dex?: { data?: { id?: string } };
  };
};

type GeckoToken = { id?: string; attributes?: { address?: string; name?: string; symbol?: string; image_url?: string | null } };

export type GeckoPools = { data?: GeckoPool[]; included?: GeckoToken[] };

/** Trending or new pools → one snapshot per pool, keyed by the traded coin (not SOL/USDC). */
export function parsePools(body: GeckoPools): PoolSnap[] {
  const tokens = new Map<string, NonNullable<GeckoToken["attributes"]>>();
  for (const item of body?.included ?? []) {
    const address = item.attributes?.address || geckoAddress(item.id);
    if (address && item.attributes) tokens.set(address, item.attributes);
  }
  const out: PoolSnap[] = [];
  for (const pool of body?.data ?? []) {
    const a = pool.attributes;
    const address = geckoAddress(pool.relationships?.base_token?.data?.id);
    if (!a || !isAddress(address) || QUOTES.has(address) || !isAddress(a.address)) continue;
    const meta = tokens.get(address);
    const [nameSym] = String(a.name || "").split(" / ");
    const symbol = (meta?.symbol || nameSym || "?").slice(0, 20);
    const created = a.pool_created_at ? Date.parse(a.pool_created_at) : NaN;
    const image = meta?.image_url && !/missing/i.test(meta.image_url) ? meta.image_url : undefined;
    out.push({
      address,
      symbol,
      name: (meta?.name || symbol).slice(0, 60),
      image,
      pair: a.address,
      dex: normDex(pool.relationships?.dex?.data?.id),
      price: num(a.base_token_price_usd),
      marketCap: num(a.market_cap_usd) || num(a.fdv_usd),
      liquidity: num(a.reserve_in_usd),
      volume24: num(a.volume_usd?.h24),
      created: Number.isFinite(created) ? created : undefined,
    });
  }
  return out;
}

type GeckoTrade = {
  id?: string;
  attributes?: {
    tx_hash?: string;
    tx_from_address?: string;
    kind?: string;
    volume_in_usd?: string | number;
    block_timestamp?: string;
    from_token_amount?: string | number;
    to_token_amount?: string | number;
    from_token_address?: string;
    to_token_address?: string;
    price_from_in_usd?: string | number;
    price_to_in_usd?: string | number;
  };
};

export type GeckoTrades = { data?: GeckoTrade[] };

/** Trades of one pool at or over `minUsd`, as buy/sell events of that pool's coin. */
export function parseTrades(body: GeckoTrades, pool: PoolSnap, minUsd = SERVER_MIN_SWAP_USD): ChainEvent[] {
  const out: ChainEvent[] = [];
  for (const trade of body?.data ?? []) {
    const a = trade.attributes;
    if (!a || !SIG_RE.test(String(a.tx_hash || ""))) continue;
    const usd = num(a.volume_in_usd);
    if (!(usd >= minUsd)) continue;
    const at = Date.parse(String(a.block_timestamp || ""));
    if (!Number.isFinite(at)) continue;
    // Gecko's kind is from the base token's side; check the addresses when given.
    let kind: "buy" | "sell" = a.kind === "sell" ? "sell" : "buy";
    if (a.to_token_address === pool.address) kind = "buy";
    else if (a.from_token_address === pool.address) kind = "sell";
    const amount = kind === "buy" ? num(a.to_token_amount) : num(a.from_token_amount);
    const px = kind === "buy" ? num(a.price_to_in_usd) : num(a.price_from_in_usd);
    out.push({
      id: `tx:${a.tx_hash}:${pool.pair}`,
      kind,
      at,
      usd,
      token: snapToken(pool, px),
      wallet: isAddress(a.tx_from_address) ? a.tx_from_address : undefined,
      tx: a.tx_hash,
      amount: amount > 0 ? amount : undefined,
    });
  }
  return out;
}

function snapToken(pool: PoolSnap, price = 0): ChainToken {
  return {
    address: pool.address,
    symbol: pool.symbol,
    name: pool.name,
    image: pool.image,
    pair: pool.pair,
    dex: pool.dex,
    price: price > 0 ? price : pool.price,
    marketCap: pool.marketCap,
    liquidity: pool.liquidity,
  };
}

/** Pools created in the last hour → "new pool" events. */
export function poolEvents(pools: PoolSnap[], now = Date.now()): ChainEvent[] {
  const out: ChainEvent[] = [];
  for (const pool of pools) {
    if (pool.created == null || now - pool.created > POOL_MAX_AGE_MS || pool.created > now + 60_000) continue;
    out.push({ id: `pool:${pool.pair}`, kind: "pool", at: pool.created, usd: pool.liquidity, token: snapToken(pool) });
  }
  return out;
}

/* ---------- liquidity changes ---------- */

export type LiqSeen = { liq: number; at: number };

/**
 * Compare pool liquidity against the last time we saw each pool. A drop of
 * 60%+ (and $1.5k+) is a liquidity drop: an LP pull, or a dump that drained the
 * pool. A rise of 60%+ (and $5k+) is liquidity added. Returns the events and the
 * updated memory (pools not seen for 30 min are forgotten).
 */
export function diffLiquidity(
  seen: Map<string, LiqSeen>,
  pools: PoolSnap[],
  now = Date.now(),
): { events: ChainEvent[]; seen: Map<string, LiqSeen> } {
  const next = new Map<string, LiqSeen>();
  for (const [pair, value] of seen) if (now - value.at < 30 * 60 * 1000) next.set(pair, value);
  const events: ChainEvent[] = [];
  for (const pool of pools) {
    if (!pool.pair || !(pool.liquidity >= 0)) continue;
    const before = next.get(pool.pair);
    next.set(pool.pair, { liq: pool.liquidity, at: now });
    if (!before || !(before.liq > 0)) continue;
    const change = pool.liquidity - before.liq;
    const share = Math.abs(change) / before.liq;
    const bucket = Math.floor(now / 60_000);
    if (change < 0 && share >= LIQ_DROP_SHARE && -change >= LIQ_DROP_MIN_USD) {
      events.push({
        id: `liq:${pool.pair}:${bucket}`,
        kind: "liq-drop",
        at: now,
        usd: -change,
        token: snapToken(pool),
        liqBefore: before.liq,
        liqAfter: pool.liquidity,
      });
    } else if (change > 0 && share >= LIQ_ADD_SHARE && change >= LIQ_ADD_MIN_USD) {
      events.push({
        id: `liq:${pool.pair}:${bucket}`,
        kind: "liq-add",
        at: now,
        usd: change,
        token: snapToken(pool),
        liqBefore: before.liq,
        liqAfter: pool.liquidity,
      });
    }
  }
  return { events, seen: next };
}

/* ---------- feed ---------- */

/** Merge event lists: one row per id (the newest copy wins), newest first, old ones dropped. */
export function mergeEvents(lists: ChainEvent[][], now = Date.now(), limit = EVENT_LIMIT): ChainEvent[] {
  const byId = new Map<string, ChainEvent>();
  for (const list of lists) for (const event of list) if (now - event.at <= KEEP_MS) byId.set(event.id, event);
  return [...byId.values()].sort((a, b) => b.at - a.at || b.usd - a.usd).slice(0, limit);
}

export function cleanFilters(raw: unknown): ChainFilters {
  const input = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const kind = KIND_FILTERS.includes(input.kind as KindFilter) ? (input.kind as KindFilter) : DEFAULT_CHAIN_FILTERS.kind;
  const minUsd = MIN_USD_STEPS.includes(input.minUsd as (typeof MIN_USD_STEPS)[number])
    ? (input.minUsd as number)
    : DEFAULT_CHAIN_FILTERS.minUsd;
  return { kind, minUsd };
}

export function matchesKind(kind: ChainKind, filter: KindFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "swaps":
      return kind === "buy" || kind === "sell";
    case "buys":
      return kind === "buy";
    case "sells":
      return kind === "sell";
    case "pools":
      return kind === "pool";
    case "liquidity":
      return kind === "liq-add" || kind === "liq-drop";
  }
}

/**
 * The size bar applies to swaps and liquidity changes. New pools are kept when
 * their starting liquidity is at least a fifth of it, so a $10k bar still shows
 * $2k launches without flooding the feed with dust pools.
 */
export function filterEvents(events: ChainEvent[], filters: ChainFilters, query = ""): ChainEvent[] {
  const q = query.trim().toLowerCase();
  return events.filter((event) => {
    if (!matchesKind(event.kind, filters.kind)) return false;
    const bar = event.kind === "pool" ? filters.minUsd / 5 : filters.minUsd;
    if (event.usd < bar) return false;
    if (!q) return true;
    return (
      event.token.symbol.toLowerCase().includes(q) ||
      event.token.name.toLowerCase().includes(q) ||
      event.token.address === query.trim() ||
      event.wallet === query.trim()
    );
  });
}

export type FlowRow = { token: ChainToken; buys: number; sells: number; net: number; count: number; wallets: number };

/** Net whale money per coin (buys minus sells) over a window, biggest absolute flow first. */
export function whaleFlow(events: ChainEvent[], windowMs = 60 * 60 * 1000, now = Date.now(), limit = 6): FlowRow[] {
  const rows = new Map<string, FlowRow & { who: Set<string> }>();
  for (const event of events) {
    if ((event.kind !== "buy" && event.kind !== "sell") || now - event.at > windowMs) continue;
    const row = rows.get(event.token.address) ?? { token: event.token, buys: 0, sells: 0, net: 0, count: 0, wallets: 0, who: new Set<string>() };
    if (event.kind === "buy") row.buys += event.usd;
    else row.sells += event.usd;
    row.count += 1;
    if (event.wallet) row.who.add(event.wallet);
    rows.set(event.token.address, row);
  }
  return [...rows.values()]
    .map(({ who, ...row }) => ({ ...row, net: row.buys - row.sells, wallets: who.size }))
    .sort((a, b) => Math.abs(b.net) - Math.abs(a.net))
    .slice(0, limit);
}

export type FeedSummary = { swaps: number; buyUsd: number; sellUsd: number; pools: number; drops: number };

export function summarize(events: ChainEvent[], windowMs = 15 * 60 * 1000, now = Date.now()): FeedSummary {
  const out: FeedSummary = { swaps: 0, buyUsd: 0, sellUsd: 0, pools: 0, drops: 0 };
  for (const event of events) {
    if (now - event.at > windowMs) continue;
    if (event.kind === "buy") {
      out.swaps += 1;
      out.buyUsd += event.usd;
    } else if (event.kind === "sell") {
      out.swaps += 1;
      out.sellUsd += event.usd;
    } else if (event.kind === "pool") out.pools += 1;
    else if (event.kind === "liq-drop") out.drops += 1;
  }
  return out;
}

/**
 * Which pools to read trades from this round. Trades cost one request per pool,
 * so each round takes the next `count` pools from the list (rotating with
 * `round`), always starting with the busiest pool.
 */
export function pickTradePools(pools: PoolSnap[], round: number, count = 4): PoolSnap[] {
  const ranked = [...pools].sort((a, b) => b.volume24 - a.volume24).slice(0, 16);
  if (ranked.length <= count) return ranked;
  const [top, ...rest] = ranked;
  const out = [top];
  const start = ((round % rest.length) + rest.length) % rest.length;
  for (let i = 0; out.length < count && i < rest.length; i += 1) out.push(rest[(start + i) % rest.length]);
  return out;
}

/* ---------- Solana RPC stats ---------- */

export type PerfSample = { numTransactions?: number; numNonVoteTransactions?: number; numSlots?: number; samplePeriodSecs?: number; slot?: number };
export type EpochInfo = { epoch?: number; slotIndex?: number; slotsInEpoch?: number; absoluteSlot?: number };
export type PrioFee = { slot?: number; prioritizationFee?: number };

export function percentile(values: number[], p: number): number {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export function buildStats(
  input: { perf: PerfSample[]; epoch: EpochInfo | null; fees: PrioFee[]; solUsd: number },
  now = Date.now(),
): ChainStats {
  let tx = 0;
  let user = 0;
  let secs = 0;
  let slots = 0;
  let slot = 0;
  for (const s of input.perf ?? []) {
    if (!(num(s.samplePeriodSecs) > 0)) continue;
    tx += num(s.numTransactions);
    user += num(s.numNonVoteTransactions);
    secs += num(s.samplePeriodSecs);
    slots += num(s.numSlots);
    slot = Math.max(slot, num(s.slot));
  }
  const slotMs = slots > 0 ? (secs * 1000) / slots : 400;
  const ep = input.epoch;
  const inEpoch = num(ep?.slotsInEpoch);
  const index = num(ep?.slotIndex);
  // Non-zero fees only: most slots have some zero-fee txs that would drag the median to 0.
  const fees = (input.fees ?? []).map((f) => num(f.prioritizationFee)).filter((v) => v > 0);
  const p50 = percentile(fees, 50);
  const p75 = percentile(fees, 75);
  const lamports = 5_000 + (p50 * 200_000) / 1_000_000;
  return {
    at: now,
    slot: Math.max(slot, num(ep?.absoluteSlot)),
    tps: secs > 0 ? tx / secs : 0,
    userTps: secs > 0 ? user / secs : 0,
    epoch: num(ep?.epoch),
    epochProgress: inEpoch > 0 ? Math.min(1, index / inEpoch) : 0,
    epochLeftMs: inEpoch > 0 ? Math.max(0, inEpoch - index) * slotMs : 0,
    slotMs,
    solUsd: input.solUsd > 0 ? input.solUsd : 0,
    priorityP50: p50,
    priorityP75: p75,
    swapCostUsd: input.solUsd > 0 ? (lamports / 1e9) * input.solUsd : 0,
  };
}

/* ---------- labels ---------- */

export function usdShort(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const text = (() => {
    const fix = (x: number, big: number) => x.toFixed(x >= big ? 0 : 1);
    // Round before choosing the unit: 999,999 is "$1.0M", not "$1000K".
    if (abs >= 1e9) return `$${fix(abs / 1e9, 10)}B`;
    if (abs >= 1e6) return Number(fix(abs / 1e6, 10)) >= 1000 ? `$${fix(abs / 1e9, 10)}B` : `$${fix(abs / 1e6, 10)}M`;
    if (abs >= 1e3) return Number(fix(abs / 1e3, 10)) >= 1000 ? `$${fix(abs / 1e6, 10)}M` : `$${fix(abs / 1e3, 10)}K`;
    return Number(abs.toFixed(0)) >= 1000 ? "$1.0K" : `$${abs.toFixed(0)}`;
  })();
  return value < 0 && text !== "$0" ? `-${text}` : text;
}

export function shortAddr(value: string): string {
  return value.length > 10 ? `${value.slice(0, 4)}…${value.slice(-4)}` : value;
}

export function agoShort(at: number, now = Date.now()): string {
  const secs = Math.max(0, Math.round((now - at) / 1000));
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m`;
  return `${Math.floor(mins / 60)}h`;
}

export function durationShort(ms: number): string {
  const mins = Math.round(ms / 60_000);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `${hours}h ${mins % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/** Size tier of a swap, for the row's weight: 1 = notable, 2 = big, 3 = whale. */
export function tier(usd: number): 0 | 1 | 2 | 3 {
  if (usd >= 50_000) return 3;
  if (usd >= 10_000) return 2;
  if (usd >= 2_500) return 1;
  return 0;
}
