/**
 * Pure helpers for the paper-trading leaderboard. No imports with runtime
 * effects, so `node --experimental-strip-types --test` can run the tests next
 * to this file and both the browser and the server can share it.
 */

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
};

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
  open: { symbol: string; chain: string; address: string; value: number; pnl: number }[];
  recent: CardTrade[];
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
  const fresh = next.fills.filter((fill) => !known.has(fill.id)).reverse();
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

const SOURCES = new Set(["quick", "copy", "wallet", "tp", "sl", "limit"]);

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
  return new Map([...best.entries()].map(([key, value]) => [key, value.price]));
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
