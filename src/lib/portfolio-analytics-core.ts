/**
 * Portfolio analytics: win rate, hold times, best and worst trades, fees. Pure, no imports, so
 * node --test can load it directly.
 *
 * A "trade" is one sell (the same unit the P&L calendar counts), for paper and wallet alike.
 * - Paper: the sell's P&L is the one the paper book already worked out (average cost).
 * - Wallet: P&L is measured against the running average cost of earlier buys of the same coin
 *   from the same wallet, exactly like the calendar (sells of coins bought elsewhere are skipped,
 *   and only the part covered by known buys counts).
 * Hold time is first in, first out: a sell uses up the oldest buys first, and its hold is the
 * size-weighted average age of the coins it sold. A sell with no known buy has no hold time.
 */

export type AnalyticsSource = "paper" | "wallet";

/** A buy that a sell used up. `fill` is the buy's journal key (see `fillKey`). */
export type TradeBuy = { fill: string; time: number; price: number; usd: number; via?: string };

/**
 * One stable name per fill, used to attach journal notes. A wallet swap goes by its signature,
 * because its fill id changes when the chain copy replaces the device copy.
 */
export function fillKey(source: AnalyticsSource, fill: { id: string; signature?: string }) {
  return source === "paper" ? `p:${fill.id}` : `w:${fill.signature || fill.id}`;
}

export type AnalyzedTrade = {
  id: string;
  source: AnalyticsSource;
  tokenId: string;
  symbol: string;
  /** Wallet address for wallet trades. */
  wallet?: string;
  /** When the coins sold were bought (size-weighted), or null when no buy is known. */
  openedAt: number | null;
  closedAt: number;
  holdMs: number | null;
  /** What the coins sold cost. */
  cost: number;
  /** What the sell brought in. */
  proceeds: number;
  pnl: number;
  /** Return on cost, in %. */
  pct: number;
  /** The sell's own fill key. */
  fill: string;
  /** The buys it sold, oldest first. Empty when no buy is known. */
  buys: TradeBuy[];
  /** How a paper sell was placed (tp, sl, copy...). */
  via?: string;
};

export type PaperFillInput = {
  id: string;
  time: number;
  side: "buy" | "sell";
  tokenId: string;
  symbol: string;
  price: number;
  usd: number;
  qty: number;
  pnl: number;
  /** How it was placed: quick, copy, snipe, tp, sl, limit... */
  source?: string;
};

export type WalletFillInput = {
  id: string;
  time: number;
  side: "buy" | "sell";
  wallet: string;
  tokenId: string;
  symbol: string;
  price: number;
  usd: number;
  signature?: string;
  platformFeeUsd?: number;
  networkFeeUsd?: number;
};

type Lot = { qty: number; full: number; time: number; buy: TradeBuy };

/** Take `qty` off the oldest lots: the size-weighted buy time (null if none matched) and the buys used. */
function consumeFifo(lots: Lot[], qty: number): { openedAt: number | null; buys: TradeBuy[] } {
  const buys: TradeBuy[] = [];
  let left = qty;
  let weighted = 0;
  let matched = 0;
  while (left > 0 && lots.length) {
    const lot = lots[0];
    const take = Math.min(lot.qty, left);
    weighted += take * lot.time;
    matched += take;
    buys.push(lot.buy);
    lot.qty -= take;
    left -= take;
    // Rounding can leave a speck of a sold buy behind; it must not count in the next trade.
    if (lot.qty <= lot.full * 0.005) lots.shift();
  }
  return { openedAt: matched > 0 ? weighted / matched : null, buys };
}

const units = (fill: { qty?: number; usd: number; price: number }) =>
  fill.qty && fill.qty > 0 ? fill.qty : fill.price > 0 ? fill.usd / fill.price : 0;

export function paperTrades(fills: PaperFillInput[]): AnalyzedTrade[] {
  const queues = new Map<string, Lot[]>();
  const out: AnalyzedTrade[] = [];
  for (const fill of [...fills].sort((a, b) => a.time - b.time)) {
    if (!(fill.time > 0)) continue;
    const qty = units(fill);
    const lots = queues.get(fill.tokenId) ?? [];
    queues.set(fill.tokenId, lots);
    if (fill.side === "buy") {
      if (qty > 0) lots.push({ qty, full: qty, time: fill.time, buy: { fill: fillKey("paper", fill), time: fill.time, price: fill.price, usd: fill.usd, via: fill.source } });
      continue;
    }
    if (!Number.isFinite(fill.pnl) || !(fill.usd >= 0)) continue;
    const { openedAt, buys } = consumeFifo(lots, qty);
    const cost = fill.usd - fill.pnl;
    out.push({
      id: `p:${fill.id}`,
      source: "paper",
      tokenId: fill.tokenId,
      symbol: fill.symbol,
      openedAt,
      closedAt: fill.time,
      holdMs: openedAt != null ? Math.max(0, fill.time - openedAt) : null,
      cost,
      proceeds: fill.usd,
      pnl: fill.pnl,
      pct: cost > 0 ? (fill.pnl / cost) * 100 : 0,
      fill: fillKey("paper", fill),
      buys,
      via: fill.source,
    });
  }
  return out;
}

export function walletTrades(fills: WalletFillInput[]): AnalyzedTrade[] {
  const books = new Map<string, { qty: number; cost: number; lots: Lot[] }>();
  const out: AnalyzedTrade[] = [];
  for (const fill of [...fills].sort((a, b) => a.time - b.time)) {
    if (!(fill.price > 0) || !(fill.usd > 0)) continue;
    const key = `${fill.wallet}|${fill.tokenId}`;
    const book = books.get(key) ?? { qty: 0, cost: 0, lots: [] };
    books.set(key, book);
    const qty = fill.usd / fill.price;
    if (fill.side === "buy") {
      book.qty += qty;
      book.cost += fill.usd;
      book.lots.push({ qty, full: qty, time: fill.time, buy: { fill: fillKey("wallet", fill), time: fill.time, price: fill.price, usd: fill.usd } });
      continue;
    }
    if (book.qty <= 0) continue;
    const matched = Math.min(qty, book.qty);
    const avg = book.cost / book.qty;
    const proceeds = fill.usd * (matched / qty);
    const cost = avg * matched;
    const { openedAt, buys } = consumeFifo(book.lots, matched);
    out.push({
      id: `w:${fill.id}`,
      source: "wallet",
      tokenId: fill.tokenId,
      symbol: fill.symbol,
      wallet: fill.wallet,
      openedAt,
      closedAt: fill.time,
      holdMs: openedAt != null ? Math.max(0, fill.time - openedAt) : null,
      cost,
      proceeds,
      pnl: proceeds - cost,
      pct: cost > 0 ? ((proceeds - cost) / cost) * 100 : 0,
      fill: fillKey("wallet", fill),
      buys,
    });
    // Same dust rule as the calendar: a sell of (almost) everything closes the position.
    if (matched >= book.qty * 0.995) {
      book.qty = 0;
      book.cost = 0;
      book.lots = [];
    } else {
      book.cost -= cost;
      book.qty -= matched;
    }
  }
  return out;
}

export type FeeTotals = {
  /** MemeTrack platform fee on swaps made here. */
  platform: number;
  /** Solana network + priority fees read from confirmed swaps made here. */
  network: number;
  total: number;
  /** Wallet swaps in the window. */
  swaps: number;
  /** Of those, how many have a known fee (swaps made on MemeTrack, logged on this device). */
  known: number;
};

type FeeLike = { signature?: string; platformFeeUsd?: number; networkFeeUsd?: number };

/**
 * Fees on wallet swaps between `since` and now. A swap's fee comes from the fill itself or, when
 * the chain copy replaced the device copy, from the device log by signature.
 */
export function walletFees(
  fills: Array<Pick<WalletFillInput, "time" | "signature" | "platformFeeUsd" | "networkFeeUsd">>,
  deviceLog: FeeLike[] = [],
  since = 0,
): FeeTotals {
  const bySig = new Map<string, FeeLike>();
  for (const row of deviceLog) if (row.signature) bySig.set(row.signature, row);
  let platform = 0;
  let network = 0;
  let swaps = 0;
  let known = 0;
  for (const fill of fills) {
    if (fill.time < since) continue;
    swaps += 1;
    const src = fill.platformFeeUsd != null || fill.networkFeeUsd != null ? fill : fill.signature ? bySig.get(fill.signature) : undefined;
    if (!src || (src.platformFeeUsd == null && src.networkFeeUsd == null)) continue;
    known += 1;
    if (Number.isFinite(src.platformFeeUsd) && (src.platformFeeUsd ?? 0) > 0) platform += src.platformFeeUsd ?? 0;
    if (Number.isFinite(src.networkFeeUsd) && (src.networkFeeUsd ?? 0) > 0) network += src.networkFeeUsd ?? 0;
  }
  return { platform, network, total: platform + network, swaps, known };
}

export const HOLD_BUCKETS = [
  { id: "5m", label: "Under 5 min", max: 5 * 60_000 },
  { id: "1h", label: "5 min to 1 h", max: 60 * 60_000 },
  { id: "1d", label: "1 h to 1 day", max: 24 * 60 * 60_000 },
  { id: "7d", label: "1 to 7 days", max: 7 * 24 * 60 * 60_000 },
  { id: "long", label: "Over 7 days", max: Number.POSITIVE_INFINITY },
] as const;

export type HoldBucket = { id: string; label: string; trades: number; wins: number; pnl: number; winRate: number | null };

export type CoinStat = { tokenId: string; symbol: string; trades: number; wins: number; pnl: number; cost: number };

export type AnalyticsStats = {
  trades: number;
  wins: number;
  losses: number;
  winRate: number | null;
  realized: number;
  grossWin: number;
  grossLoss: number;
  avgWin: number | null;
  avgLoss: number | null;
  /** Gross wins / gross losses; null with no losing trades. */
  profitFactor: number | null;
  /** Average P&L per trade. */
  expectancy: number | null;
  /** Average return on cost per trade, %. */
  avgPct: number | null;
  /** Dollars bought and sold across closed trades. */
  volume: number;
  avgHold: number | null;
  medianHold: number | null;
  avgHoldWin: number | null;
  avgHoldLoss: number | null;
  /** Trades with a known hold time. */
  timed: number;
  winStreak: number;
  lossStreak: number;
  best: AnalyzedTrade[];
  worst: AnalyzedTrade[];
  holds: HoldBucket[];
  coins: CoinStat[];
};

const mean = (values: number[]) => (values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null);

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Stats for the trades closed at or after `since`. Break-even trades count as neither win nor loss. */
export function analyze(all: AnalyzedTrade[], since = 0, top = 3): AnalyticsStats {
  const trades = all.filter((trade) => trade.closedAt >= since).sort((a, b) => a.closedAt - b.closedAt);
  const winners = trades.filter((trade) => trade.pnl > 0);
  const losers = trades.filter((trade) => trade.pnl < 0);
  const grossWin = winners.reduce((sum, trade) => sum + trade.pnl, 0);
  const grossLoss = -losers.reduce((sum, trade) => sum + trade.pnl, 0);
  const realized = grossWin - grossLoss;
  const timed = trades.filter((trade) => trade.holdMs != null);
  const holdOf = (list: AnalyzedTrade[]) => list.filter((trade) => trade.holdMs != null).map((trade) => trade.holdMs as number);

  let run = 0;
  let winStreak = 0;
  let lossStreak = 0;
  for (const trade of trades) {
    if (trade.pnl > 0) run = run > 0 ? run + 1 : 1;
    else if (trade.pnl < 0) run = run < 0 ? run - 1 : -1;
    else continue;
    winStreak = Math.max(winStreak, run);
    lossStreak = Math.max(lossStreak, -run);
  }

  const holds: HoldBucket[] = HOLD_BUCKETS.map((bucket) => ({ id: bucket.id, label: bucket.label, trades: 0, wins: 0, pnl: 0, winRate: null }));
  for (const trade of timed) {
    const at = HOLD_BUCKETS.findIndex((bucket) => (trade.holdMs as number) < bucket.max);
    const row = holds[at < 0 ? holds.length - 1 : at];
    row.trades += 1;
    row.pnl += trade.pnl;
    if (trade.pnl > 0) row.wins += 1;
  }
  for (const row of holds) row.winRate = row.trades ? (row.wins / row.trades) * 100 : null;

  const coinMap = new Map<string, CoinStat>();
  for (const trade of trades) {
    const row = coinMap.get(trade.tokenId) ?? { tokenId: trade.tokenId, symbol: trade.symbol, trades: 0, wins: 0, pnl: 0, cost: 0 };
    row.trades += 1;
    row.pnl += trade.pnl;
    row.cost += trade.cost;
    if (trade.pnl > 0) row.wins += 1;
    coinMap.set(trade.tokenId, row);
  }

  return {
    trades: trades.length,
    wins: winners.length,
    losses: losers.length,
    winRate: trades.length ? (winners.length / trades.length) * 100 : null,
    realized,
    grossWin,
    grossLoss,
    avgWin: winners.length ? grossWin / winners.length : null,
    avgLoss: losers.length ? -grossLoss / losers.length : null,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : null,
    expectancy: trades.length ? realized / trades.length : null,
    avgPct: mean(trades.filter((trade) => trade.cost > 0).map((trade) => trade.pct)),
    volume: trades.reduce((sum, trade) => sum + trade.cost + trade.proceeds, 0),
    avgHold: mean(holdOf(trades)),
    medianHold: median(holdOf(trades)),
    avgHoldWin: mean(holdOf(winners)),
    avgHoldLoss: mean(holdOf(losers)),
    timed: timed.length,
    winStreak,
    lossStreak,
    best: [...winners].sort((a, b) => b.pnl - a.pnl).slice(0, top),
    worst: [...losers].sort((a, b) => a.pnl - b.pnl).slice(0, top),
    holds,
    coins: [...coinMap.values()].sort((a, b) => b.pnl - a.pnl),
  };
}

/** "45s", "12m", "3h 20m", "2d 4h". */
export function holdLabel(ms: number | null | undefined) {
  if (ms == null || !Number.isFinite(ms)) return "—";
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m`;
  const hours = Math.floor(min / 60);
  if (hours < 24) {
    const rest = min % 60;
    return rest ? `${hours}h ${rest}m` : `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const restH = hours % 24;
  return restH ? `${days}d ${restH}h` : `${days}d`;
}

export type AnalyticsRange = "7d" | "30d" | "90d" | "all";

export function rangeStart(range: AnalyticsRange, now = Date.now()) {
  const days = range === "7d" ? 7 : range === "30d" ? 30 : range === "90d" ? 90 : 0;
  return days ? now - days * 86_400_000 : 0;
}
