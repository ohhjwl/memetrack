/**
 * The Market page: breadth, leaders and a heatmap, all worked out from the coin list the desk
 * already has. Pure, tested. Type-only imports, so node can run the tests without the app.
 */
import type { Token, WindowKey } from "@/lib/market";

export type MarketStats = {
  coins: number;
  up: number;
  down: number;
  flat: number;
  /** Share of moving coins that are up, 0-100. Null when nothing moved. */
  upShare: number | null;
  /** Middle move: half the coins did better. */
  median: number;
  volume: number;
  liquidity: number;
  buys: number;
  sells: number;
};

/** DexScreener pairs carry volume per window; without it only the 24h figure is known. */
export function volumeIn(token: Token, window: WindowKey): number | null {
  if (token.volumes) return token.volumes[window];
  return window === "h24" ? token.volume : null;
}

function sides(token: Token, window: WindowKey) {
  if (token.trades) return token.trades[window];
  return window === "h24" ? { buys: token.buys24, sells: token.sells24 } : { buys: 0, sells: 0 };
}

export function marketStats(tokens: Token[], window: WindowKey): MarketStats {
  const moves = tokens.map((token) => token.change[window]).filter(Number.isFinite).sort((a, b) => a - b);
  const up = moves.filter((move) => move > 0).length;
  const down = moves.filter((move) => move < 0).length;
  const mid = Math.floor(moves.length / 2);
  const total = { volume: 0, liquidity: 0, buys: 0, sells: 0 };
  for (const token of tokens) {
    const side = sides(token, window);
    total.volume += volumeIn(token, window) ?? 0;
    total.liquidity += token.liquidity || 0;
    total.buys += side.buys;
    total.sells += side.sells;
  }
  return {
    coins: tokens.length,
    up,
    down,
    flat: moves.length - up - down,
    upShare: up + down ? (up / (up + down)) * 100 : null,
    median: moves.length ? (moves.length % 2 ? moves[mid] : (moves[mid - 1] + moves[mid]) / 2) : 0,
    ...total,
  };
}

export type LeaderKind = "gainers" | "losers" | "volume" | "buyers" | "newest";

/** Coins too thin to trade are left out of the leader lists: a $300 pool can print any percentage. */
export const MIN_LIQUIDITY = 5_000;

export function leaders(tokens: Token[], kind: LeaderKind, window: WindowKey, limit = 8): Token[] {
  const real = tokens.filter((token) => token.liquidity >= MIN_LIQUIDITY && Number.isFinite(token.change[window]));
  const by = (score: (token: Token) => number) => [...real].sort((a, b) => score(b) - score(a));
  let rows: Token[];
  if (kind === "gainers") rows = by((token) => token.change[window]).filter((token) => token.change[window] > 0);
  else if (kind === "losers") rows = by((token) => -token.change[window]).filter((token) => token.change[window] < 0);
  else if (kind === "volume") rows = by((token) => volumeIn(token, window) ?? 0).filter((token) => (volumeIn(token, window) ?? 0) > 0);
  else if (kind === "newest") rows = by((token) => token.created ?? 0).filter((token) => token.created);
  else {
    // Buy share needs enough trades to mean something.
    const floor = window === "m5" ? 10 : 50;
    const share = (token: Token) => {
      const side = sides(token, window);
      return side.buys / Math.max(1, side.buys + side.sells);
    };
    rows = by(share).filter((token) => {
      const side = sides(token, window);
      return side.buys + side.sells >= floor && share(token) > 0.5;
    });
  }
  return rows.slice(0, limit);
}

export function buyShare(token: Token, window: WindowKey): number | null {
  const side = sides(token, window);
  const total = side.buys + side.sells;
  return total ? (side.buys / total) * 100 : null;
}

export type CoinSort = "default" | "mcap" | "volume" | "liq" | "buys" | "age" | "move";

/** The coin list in the picked order. "default" keeps the filter's own order; coins with no figure always go last. */
export function sortCoins(tokens: Token[], sort: CoinSort, up: boolean, window: WindowKey): Token[] {
  if (sort === "default") return tokens;
  const read = (token: Token): number | null => {
    if (sort === "mcap") return token.marketCap > 0 ? token.marketCap : null;
    if (sort === "volume") return token.volume;
    if (sort === "liq") return token.liquidity > 0 ? token.liquidity : null;
    if (sort === "move") return token.change[window];
    // Age: a bigger number is older, so "high to low" would put the oldest first. Newest first reads better.
    if (sort === "age") return token.created ? token.created : null;
    const trades = token.buys24 + token.sells24;
    return trades ? token.buys24 / trades : null;
  };
  return [...tokens].sort((a, b) => {
    const x = read(a);
    const y = read(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return up ? x - y : y - x;
  });
}

export type Slice = { id: string; coins: number; volume: number; share: number; median: number };

function slice(id: string, rows: Token[], window: WindowKey, all: number): Slice {
  const stats = marketStats(rows, window);
  return { id, coins: rows.length, volume: stats.volume, share: all > 0 ? (stats.volume / all) * 100 : 0, median: stats.median };
}

export function byChain(tokens: Token[], window: WindowKey): Slice[] {
  const all = marketStats(tokens, window).volume;
  return [...new Set(tokens.map((token) => token.chain))]
    .map((chain) => slice(chain, tokens.filter((token) => token.chain === chain), window, all))
    .sort((a, b) => b.volume - a.volume);
}

const SIZES: [string, number][] = [
  ["Under $100K", 1e5],
  ["$100K to $1M", 1e6],
  ["$1M to $10M", 1e7],
  ["$10M to $100M", 1e8],
  ["Over $100M", Infinity],
];

export function bySize(tokens: Token[], window: WindowKey): Slice[] {
  const all = marketStats(tokens, window).volume;
  let floor = 0;
  return SIZES.map(([id, cap]) => {
    const from = floor;
    floor = cap;
    return slice(id, tokens.filter((token) => token.marketCap >= from && token.marketCap < cap), window, all);
  }).filter((row) => row.coins > 0);
}

/* ---------- heatmap ---------- */

export type Tile<T> = { item: T; x: number; y: number; w: number; h: number };

/**
 * Squarified treemap: areas in proportion to `weight`, tiles kept as close to square as they go.
 * Fills a `width` x `height` box exactly.
 */
export function treemap<T>(items: T[], weight: (item: T) => number, width: number, height: number): Tile<T>[] {
  const rows = items.map((item) => ({ item, weight: weight(item) })).filter((row) => row.weight > 0 && Number.isFinite(row.weight)).sort((a, b) => b.weight - a.weight);
  const total = rows.reduce((sum, row) => sum + row.weight, 0);
  if (!rows.length || !(width > 0) || !(height > 0)) return [];
  const area = rows.map((row) => ({ item: row.item, size: (row.weight / total) * width * height }));
  const out: Tile<T>[] = [];
  let [x, y, w, h] = [0, 0, width, height];
  let at = 0;
  // Worst side ratio in a strip of `sum` area along a side of length `side`.
  const worst = (sum: number, big: number, small: number, side: number) => Math.max((side * side * big) / (sum * sum), (sum * sum) / (side * side * small));
  while (at < area.length) {
    const side = Math.min(w, h);
    let end = at + 1;
    let sum = area[at].size;
    while (end < area.length && worst(sum + area[end].size, area[at].size, area[end].size, side) <= worst(sum, area[at].size, area[end - 1].size, side)) {
      sum += area[end].size;
      end += 1;
    }
    const thick = sum / side;
    let along = 0;
    for (const tile of area.slice(at, end)) {
      const length = tile.size / thick;
      out.push(w >= h ? { item: tile.item, x, y: y + along, w: thick, h: length } : { item: tile.item, x: x + along, y, w: length, h: thick });
      along += length;
    }
    if (w >= h) {
      x += thick;
      w -= thick;
    } else {
      y += thick;
      h -= thick;
    }
    at = end;
  }
  return out;
}

/** How strongly a tile is coloured, 0-1. A move that is big for 24h is huge for 5 minutes. */
export function heatOf(change: number, window: WindowKey): number {
  const full = { m5: 10, h1: 25, h6: 60, h24: 100 }[window];
  return Math.min(1, Math.sqrt(Math.min(1, Math.abs(change) / full)));
}
