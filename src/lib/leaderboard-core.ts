/**
 * Pure helpers for the paper-trading leaderboard. No imports with runtime
 * effects, so `node --experimental-strip-types --test` can run the tests next
 * to this file and both the browser and the server can share it.
 */

import type { InviteBadgeId } from "./referrals-core";

export const BOARD_START_CASH = 10_000;
/** A fill older than this when it reaches the server is dropped, not re-priced. */
export const MAX_FILL_AGE_MS = 15 * 60_000;
export const MAX_SYNC_BATCH = 40;

export type SyncFill = {
  id: string;
  time: number;
  side: "buy" | "sell";
  tokenId: string;
  chain: string;
  address: string;
  symbol: string;
  /** Buys: dollars spent. */
  usd: number;
  /** Sells: share of the position sold, 0 to 1. */
  fraction: number;
  source: string;
};

export type BoardWindow = "all" | "7d";

export type LeaderRow = {
  rank: number;
  /** Opaque public id (not the account id or handle). */
  id: string;
  name: string;
  pnl: number;
  returnPct: number;
  trades: number;
  winRate: number | null;
  me: boolean;
  /** Invite badge (cosmetic), from friends they brought in. */
  badge?: InviteBadgeId | null;
};

export type Board = {
  window: BoardWindow;
  rows: LeaderRow[];
  /** The caller's own standing, even when they are hidden or outside the top rows. */
  mine: { rank: number | null; pnl: number; returnPct: number; trades: number; hidden: boolean } | null;
  updatedAt: number;
};

export type CardTrade = {
  id: string;
  side: "buy" | "sell";
  symbol: string;
  chain: string;
  address: string;
  usd: number;
  pnl: number;
  time: number;
  /** Fill price in USD. */
  price?: number;
  /** quick, copy, tp, sl, limit or wallet. */
  source?: string;
};

/** One coin in a trader's history: everything they did on it. */
export type CoinRecord = {
  symbol: string;
  chain: string;
  address: string;
  trades: number;
  sells: number;
  wins: number;
  bought: number;
  sold: number;
  realized: number;
  lastTime: number;
};

/** Trade-quality numbers for a profile, from closed (sell) trades. */
export type ProfileStats = {
  avgWin: number;
  avgLoss: number;
  /** Gross wins / gross losses. Null when there are no losing trades yet. */
  profitFactor: number | null;
  /** Average return per closed trade, in % of what the sold part cost. */
  avgReturnPct: number;
  /** Positive = current winning streak, negative = losing streak. */
  streak: number;
  bestStreak: number;
  pnl7d: number;
  pnl30d: number;
};

/** One page of a trader's paper trades, newest first. */
export type TradePage = { trades: CardTrade[]; more: boolean };

export type TraderCard = {
  found: boolean;
  id: string;
  name: string;
  avatar: string;
  bio: string;
  me: boolean;
  followingThem: boolean;
  startedAt: number;
  equity: number;
  pnl: number;
  returnPct: number;
  realized: number;
  unrealized: number;
  trades: number;
  sells: number;
  winRate: number | null;
  bestTrade: number;
  worstTrade: number;
  /** 84 days of realized P&L, oldest first; the last entry is today (UTC). */
  days: number[];
  open: { symbol: string; chain: string; address: string; value: number; pnl: number; cost?: number }[];
  recent: CardTrade[];
  /** All-time board rank; null when hidden or not ranked yet. */
  rank?: number | null;
  ranked?: number;
  followers?: number;
  following?: number;
  /** Dollars bought plus dollars sold, all time. */
  volume?: number;
  /** Weekly season podiums; absent when they never finished a season. */
  trophies?: { gold: number; silver: number; bronze: number; podiums: number; seasons: number; bestRank: number | null };
  stats?: ProfileStats;
  coins?: CoinRecord[];
  /** True when there are older trades than `recent` holds. */
  moreTrades?: boolean;
  /** Invite badge (cosmetic), from friends they brought in. */
  badge?: InviteBadgeId | null;
};

type BookLike = {
  lots: { tokenId: string; qty: number }[];
  fills: {
    id: string;
    time: number;
    side: "buy" | "sell";
    tokenId: string;
    symbol: string;
    address: string;
    chain: string;
    usd: number;
    qty: number;
    source: string;
  }[];
};

/**
 * Name shown on the board: the display name the trader chose, otherwise a
 * neutral label from their public id. Account names and default handles are
 * never used, since those often contain a real name.
 */
export function publicName(displayName: string | null | undefined, id: string) {
  const name = (displayName ?? "").trim();
  return name || `Trader ${id.slice(0, 4).toUpperCase()}`;
}

export function isPublicId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{12}$/.test(value);
}

function num(value: unknown) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Paper fills that are in `next` but not in `prev`, oldest first, in the shape
 * the server re-prices. Sells carry the share of the position they closed so the
 * server can apply them to its own position, which may differ in size from the
 * browser's.
 */
export function fillsToSync(prev: BookLike, next: BookLike): SyncFill[] {
  const known = new Set(prev.fills.map((fill) => fill.id));
  // Coins made on MemeTrack ("paper" chain) are traded on the server already and never count here.
  const fresh = next.fills.filter((fill) => !known.has(fill.id) && fill.chain !== "paper").reverse();
  if (!fresh.length) return [];
  const held = new Map<string, number>();
  for (const lot of prev.lots) held.set(lot.tokenId, (held.get(lot.tokenId) ?? 0) + num(lot.qty));
  const out: SyncFill[] = [];
  for (const fill of fresh) {
    const qty = num(fill.qty);
    if (fill.side === "buy") {
      held.set(fill.tokenId, (held.get(fill.tokenId) ?? 0) + qty);
      out.push({
        id: fill.id,
        time: num(fill.time),
        side: "buy",
        tokenId: fill.tokenId,
        chain: fill.chain,
        address: fill.address,
        symbol: fill.symbol,
        usd: num(fill.usd),
        fraction: 0,
        source: fill.source,
      });
      continue;
    }
    const before = held.get(fill.tokenId) ?? 0;
    const fraction = before > 0 ? Math.min(1, qty / before) : 1;
    held.set(fill.tokenId, Math.max(0, before - qty));
    out.push({
      id: fill.id,
      time: num(fill.time),
      side: "sell",
      tokenId: fill.tokenId,
      chain: fill.chain,
      address: fill.address,
      symbol: fill.symbol,
      usd: 0,
      fraction: fraction >= 0.999 ? 1 : fraction,
      source: fill.source,
    });
  }
  return out;
}

const SOURCES = new Set(["quick", "copy", "wallet", "tp", "sl", "limit", "snipe", "recurring"]);

/** Server-side validation of what the browser sent. Anything odd is dropped. */
export function cleanSyncFills(input: unknown): SyncFill[] {
  if (!Array.isArray(input)) return [];
  const out: SyncFill[] = [];
  for (const raw of input.slice(0, MAX_SYNC_BATCH)) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id.slice(0, 64) : "";
    const side = row.side === "buy" || row.side === "sell" ? row.side : null;
    const chain = typeof row.chain === "string" ? row.chain.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16) : "";
    const address = typeof row.address === "string" ? row.address.replace(/[^a-zA-Z0-9]/g, "").slice(0, 64) : "";
    if (!id || !side || !chain || address.length < 20) continue;
    const symbol = typeof row.symbol === "string" ? row.symbol.trim().slice(0, 24) || "?" : "?";
    const source = typeof row.source === "string" && SOURCES.has(row.source) ? row.source : "quick";
    out.push({
      id,
      time: num(row.time),
      side,
      tokenId: `${chain}:${address}`,
      chain,
      address,
      symbol,
      usd: side === "buy" ? Math.round(Math.max(0, num(row.usd)) * 100) / 100 : 0,
      fraction: side === "sell" ? Math.min(1, Math.max(0, num(row.fraction))) : 0,
      source,
    });
  }
  return out;
}

export type PairLike = {
  chainId?: string;
  baseToken?: { address?: string };
  priceUsd?: string | number;
  liquidity?: { usd?: number };
};

/** Best USD price per `chain:address`, taken from the deepest pool, like the desk does. */
export function pricesFromPairs(pairs: PairLike[]): Map<string, number> {
  return new Map([...quotesFromPairs(pairs).entries()].map(([key, value]) => [key, value.price]));
}

/** Price and liquidity of each token's deepest pool. */
export function quotesFromPairs(pairs: PairLike[]): Map<string, { liq: number; price: number }> {
  const best = new Map<string, { liq: number; price: number }>();
  for (const pair of pairs) {
    const address = pair.baseToken?.address;
    const price = num(pair.priceUsd);
    if (!pair.chainId || !address || !(price > 0)) continue;
    const key = `${pair.chainId}:${address}`;
    const liq = num(pair.liquidity?.usd);
    const prev = best.get(key);
    if (!prev || liq > prev.liq) best.set(key, { liq, price });
  }
  return best;
}

export type StandingInput = {
  userId: string;
  /** Opaque public id, see `publicName`. */
  id: string;
  name: string;
  hidden: boolean;
  cash: number;
  positions: { tokenId: string; qty: number; lastPrice: number }[];
  trades: number;
  sells: number;
  wins: number;
  realized7d: number;
  trades7d: number;
  sells7d: number;
  wins7d: number;
};

export function equityOf(cash: number, positions: StandingInput["positions"], mark: (tokenId: string) => number) {
  let value = 0;
  for (const position of positions) {
    const px = mark(position.tokenId);
    value += position.qty * (px > 0 ? px : position.lastPrice > 0 ? position.lastPrice : 0);
  }
  return cash + value;
}

/**
 * Rank traders. "all" ranks by total P&L since the paper account started,
 * with open positions marked to market (so holding losers doesn't hide them).
 * "7d" ranks by P&L on positions closed in the last 7 days.
 */
export function rankBoard(
  people: StandingInput[],
  window: BoardWindow,
  mark: (tokenId: string) => number,
  viewerId: string | null,
  limit = 50,
): Board {
  const scored = people
    .filter((person) => (window === "all" ? person.trades > 0 : person.sells7d > 0))
    .map((person) => {
      const pnl =
        window === "all" ? equityOf(person.cash, person.positions, mark) - BOARD_START_CASH : person.realized7d;
      const sells = window === "all" ? person.sells : person.sells7d;
      const wins = window === "all" ? person.wins : person.wins7d;
      return {
        person,
        pnl: Math.round(pnl * 100) / 100,
        returnPct: (pnl / BOARD_START_CASH) * 100,
        trades: window === "all" ? person.trades : person.trades7d,
        winRate: sells > 0 ? Math.round((wins / sells) * 100) : null,
      };
    })
    .sort((a, b) => b.pnl - a.pnl || b.trades - a.trades || a.person.id.localeCompare(b.person.id));

  const visible = scored.filter((row) => !row.person.hidden);
  const rows: LeaderRow[] = visible.slice(0, limit).map((row, index) => ({
    rank: index + 1,
    id: row.person.id,
    name: row.person.name || publicName("", row.person.id),
    pnl: row.pnl,
    returnPct: Math.round(row.returnPct * 10) / 10,
    trades: row.trades,
    winRate: row.winRate,
    me: row.person.userId === viewerId,
  }));

  let mine: Board["mine"] = null;
  if (viewerId) {
    const own = scored.find((row) => row.person.userId === viewerId);
    if (own) {
      const at = visible.findIndex((row) => row.person.userId === viewerId);
      mine = {
        rank: at >= 0 ? at + 1 : null,
        pnl: own.pnl,
        returnPct: Math.round(own.returnPct * 10) / 10,
        trades: own.trades,
        hidden: own.person.hidden,
      };
    }
  }
  return { window, rows, mine, updatedAt: Date.now() };
}

/** 84 daily realized P&L buckets (UTC days), oldest first, ending today. */
export function dailyBuckets(sells: { pnl: number; time: number }[], now = Date.now(), days = 84): number[] {
  const out = Array.from({ length: days }, () => 0);
  const today = Math.floor(now / 86_400_000);
  for (const sell of sells) {
    const day = Math.floor(sell.time / 86_400_000);
    const index = days - 1 - (today - day);
    if (index >= 0 && index < days) out[index] += num(sell.pnl);
  }
  return out.map((value) => Math.round(value * 100) / 100);
}

/**
 * Win/loss quality for a profile. `sells` can be in any order; streaks are
 * counted oldest to newest. A break-even sell ends a streak.
 */
export function profileStats(sells: { pnl: number; usd: number; time: number }[], now = Date.now()): ProfileStats {
  const ordered = [...sells].sort((a, b) => num(a.time) - num(b.time));
  let grossWin = 0;
  let grossLoss = 0;
  let wins = 0;
  let losses = 0;
  let pctSum = 0;
  let pctCount = 0;
  let streak = 0;
  let bestStreak = 0;
  let pnl7d = 0;
  let pnl30d = 0;
  for (const sell of ordered) {
    const pnl = num(sell.pnl);
    const usd = num(sell.usd);
    const age = now - num(sell.time);
    if (age <= 7 * 86_400_000) pnl7d += pnl;
    if (age <= 30 * 86_400_000) pnl30d += pnl;
    const cost = usd - pnl;
    if (cost > 0) {
      pctSum += (pnl / cost) * 100;
      pctCount += 1;
    }
    if (pnl > 0) {
      grossWin += pnl;
      wins += 1;
      streak = streak > 0 ? streak + 1 : 1;
    } else if (pnl < 0) {
      grossLoss += -pnl;
      losses += 1;
      streak = streak < 0 ? streak - 1 : -1;
    } else {
      streak = 0;
    }
    if (streak > bestStreak) bestStreak = streak;
  }
  const round = (value: number) => Math.round(value * 100) / 100;
  return {
    avgWin: wins ? round(grossWin / wins) : 0,
    avgLoss: losses ? round(-grossLoss / losses) : 0,
    profitFactor: grossLoss > 0 ? Math.round((grossWin / grossLoss) * 100) / 100 : null,
    avgReturnPct: pctCount ? Math.round((pctSum / pctCount) * 10) / 10 : 0,
    streak,
    bestStreak,
    pnl7d: round(pnl7d),
    pnl30d: round(pnl30d),
  };
}

/** Running total of daily P&L, for the profile curve. */
export function cumulative(days: number[]): number[] {
  let run = 0;
  return days.map((value) => {
    run += num(value);
    return Math.round(run * 100) / 100;
  });
}

/** Group trades into one row per day (UTC), newest day first, keeping order inside a day. */
export function groupByDay<T extends { time: number }>(rows: T[]): { day: number; rows: T[] }[] {
  const out: { day: number; rows: T[] }[] = [];
  for (const row of rows) {
    const day = Math.floor(num(row.time) / 86_400_000);
    const last = out[out.length - 1];
    if (last && last.day === day) last.rows.push(row);
    else out.push({ day, rows: [row] });
  }
  return out;
}
