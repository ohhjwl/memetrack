/**
 * The numbers behind the coin page's detail cards (desk and public page). Pure, tested with
 * node --test. Everything is worked out from what DexScreener already sends for the pool, so
 * these cards cost no extra request. What isn't known stays null and the card leaves it out.
 */
import type { Token, WindowKey } from "./market.ts";
import { money } from "./utils.ts";

export type DetailCoin = Pick<Token, "price" | "marketCap" | "liquidity" | "volume" | "change" | "volumes" | "trades" | "buys24" | "sells24" | "created">;

export const WINDOWS: { id: WindowKey; label: string; long: string; minutes: number }[] = [
  { id: "m5", label: "5m", long: "5 minutes", minutes: 5 },
  { id: "h1", label: "1h", long: "1 hour", minutes: 60 },
  { id: "h6", label: "6h", long: "6 hours", minutes: 360 },
  { id: "h24", label: "24h", long: "24 hours", minutes: 1440 },
];

export type FlowRow = {
  id: WindowKey;
  label: string;
  change: number;
  volume: number | null;
  buys: number | null;
  sells: number | null;
  /** Buys as a share of all trades, 0..1. */
  buyShare: number | null;
  /** Volume per minute against the coin's own 24h average (1 = normal). */
  pace: number | null;
};

const ok = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;

/** One row per window. Pace needs a coin at least a day old: a younger one has no 24h average yet. */
export function flowRows(coin: DetailCoin, now = Date.now()): FlowRow[] {
  const day = coin.volumes?.h24 ?? coin.volume;
  const fullDay = coin.created != null && coin.created > 0 && now - coin.created >= 86_400_000;
  return WINDOWS.map(({ id, label, minutes }) => {
    const raw = coin.volumes ? coin.volumes[id] : id === "h24" ? coin.volume : null;
    const volume = ok(raw) ? raw : null;
    const counts = coin.trades?.[id] ?? (id === "h24" ? { buys: coin.buys24, sells: coin.sells24 } : null);
    const total = counts ? counts.buys + counts.sells : 0;
    return {
      id,
      label,
      change: Number.isFinite(coin.change[id]) ? coin.change[id] : 0,
      volume,
      buys: counts?.buys ?? null,
      sells: counts?.sells ?? null,
      buyShare: counts && total > 0 ? counts.buys / total : null,
      pace: id !== "h24" && fullDay && volume != null && day > 0 ? volume / minutes / (day / 1440) : null,
    };
  });
}

export type KeyFigures = {
  /** 24h volume over liquidity: how many times the pool traded over. */
  turnover: number | null;
  /** Liquidity as a share of market cap, 0..1. */
  depth: number | null;
  /** Average trade in the last 24h, USD. */
  avgTrade: number | null;
  tradesPerHour: number | null;
  /** Coins the market cap counts. */
  supply: number | null;
};

export function keyFigures(coin: DetailCoin, now = Date.now()): KeyFigures {
  const trades = coin.buys24 + coin.sells24;
  const age = coin.created && coin.created > 0 ? Math.max(1, (now - coin.created) / 3_600_000) : 24;
  return {
    turnover: coin.liquidity > 0 && coin.volume > 0 ? coin.volume / coin.liquidity : null,
    depth: coin.liquidity > 0 && coin.marketCap > 0 ? coin.liquidity / coin.marketCap : null,
    avgTrade: trades > 0 && coin.volume > 0 ? coin.volume / trades : null,
    tradesPerHour: trades > 0 ? trades / Math.min(24, age) : null,
    supply: coin.price > 0 && coin.marketCap > 0 ? coin.marketCap / coin.price : null,
  };
}

export const TRADE_SIZES = [100, 500, 1_000, 5_000, 10_000] as const;

export type DepthRow = {
  usd: number;
  /** How much worse than the shown price the trade fills, as a fraction (0.02 = 2%). */
  cost: number;
  /** The same in dollars. */
  costUsd: number;
};

/**
 * What a trade this size gives up to the pool, for a plain 50/50 pool: half the liquidity sits
 * on each side, so `usd` in fills `usd / (side + usd)` below the shown price. Buying and selling
 * the same dollar amount cost the same. Fees aren't counted, and routes across several pools do
 * better, so the ticket's live quote is the real answer.
 */
export function tradeDepth(liquidity: number, sizes: readonly number[] = TRADE_SIZES): DepthRow[] {
  if (!(liquidity > 0) || !Number.isFinite(liquidity)) return [];
  const side = liquidity / 2;
  return sizes.map((usd) => {
    const cost = usd / (side + usd);
    return { usd, cost, costUsd: usd * cost };
  });
}

/** The largest trade that stays within `maxCost` (0.02 = 2%). */
export function sizeWithin(liquidity: number, maxCost: number): number | null {
  if (!(liquidity > 0) || !(maxCost > 0) || maxCost >= 1) return null;
  return ((liquidity / 2) * maxCost) / (1 - maxCost);
}

/** One plain sentence on what the last hour looks like next to the day. Null when there's nothing to say. */
export function flowNote(rows: FlowRow[]): string | null {
  const hour = rows.find((row) => row.id === "h1");
  if (!hour || hour.volume == null) return null;
  const trades = (hour.buys ?? 0) + (hour.sells ?? 0);
  const side =
    hour.buyShare == null || trades < 20
      ? null
      : hour.buyShare >= 0.6
        ? "mostly buys"
        : hour.buyShare <= 0.4
          ? "mostly sells"
          : "buys and sells about even";
  const pace =
    hour.pace == null ? null : hour.pace >= 1.5 ? `trading ${hour.pace.toFixed(1)}x its usual pace` : hour.pace <= 0.6 ? "trading slower than usual" : "trading at its usual pace";
  const parts = [pace, side].filter(Boolean);
  return parts.length ? `Last hour: ${parts.join(", ")}.` : null;
}

/** A share as text. Small ones keep a decimal, and never read as a flat 0%. */
export function shareText(fraction: number): string {
  const pct = fraction * 100;
  return pct > 0 && pct < 0.1 ? "<0.1%" : `${pct.toFixed(pct >= 10 ? 0 : 1)}%`;
}

export type Fact = { label: string; value: string; hint?: string; tone?: "up" | "down" | "hot" };

/** The market half of the facts sheet. */
export function marketFacts(coin: DetailCoin, now = Date.now()): Fact[] {
  const k = keyFigures(coin, now);
  const rows: (Fact | null)[] = [
    { label: "Market cap", value: money(coin.marketCap) },
    { label: "Liquidity", value: money(coin.liquidity) },
    k.depth != null
      ? { label: "Liquidity / market cap", value: shareText(k.depth), hint: "How much of the market cap could be sold into the pool. Under 3% is thin.", tone: k.depth < 0.03 ? "down" : undefined }
      : null,
    { label: "Volume, 24h", value: money(coin.volume) },
    k.turnover != null ? { label: "Volume / liquidity", value: `${k.turnover.toFixed(k.turnover >= 10 ? 0 : 1)}x`, hint: "How many times the pool traded over in 24 hours" } : null,
    k.avgTrade != null ? { label: "Average trade", value: money(k.avgTrade), hint: "24h volume divided by the number of trades" } : null,
    k.tradesPerHour != null ? { label: "Trades an hour", value: Math.round(k.tradesPerHour).toLocaleString("en-US") } : null,
    k.supply != null ? { label: "Supply counted", value: k.supply.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 }), hint: "Market cap divided by price" } : null,
  ];
  return rows.filter((row) => row !== null);
}
