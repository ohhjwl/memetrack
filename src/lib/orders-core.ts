/**
 * Pure helpers for trading orders (limit, stop-loss, take-profit). No imports
 * with runtime effects, so the browser, the server and `node --test` share it.
 *
 * Order kinds, by side:
 *   buy  + limit : buy when the price falls to the trigger ("buy the dip")
 *   buy  + stop  : buy when the price rises to the trigger ("breakout")
 *   sell + limit : sell when the price rises to the trigger (take profit / sell at a target)
 *   sell + stop  : sell when the price falls to the trigger (stop-loss)
 */

import { KNOWN_CHAINS } from "./chains.ts";

export type OrderSide = "buy" | "sell";
export type OrderKind = "limit" | "stop";
export type OrderMetric = "price" | "mcap";
export type OrderStatus = "open" | "filled" | "cancelled" | "expired" | "failed";

export type PaperOrder = {
  id: string;
  tokenId: string;
  chain: string;
  address: string;
  symbol: string;
  side: OrderSide;
  kind: OrderKind;
  /** Fires when price >= trigger (true) or <= trigger (false). */
  above: boolean;
  triggerPrice: number;
  metric: OrderMetric;
  /** What the trader typed: a USD price or a market cap. */
  target: number;
  /** Buys: dollars to spend. */
  usd: number;
  /** Sells: share of the position to sell, 0 to 1. */
  fraction: number;
  groupId: string | null;
  /** Trailing stop: sells this % under the highest price seen since it was placed. */
  trailPct?: number | null;
  status: OrderStatus;
  reason: string | null;
  fillPrice: number | null;
  fillQty: number | null;
  fillUsd: number | null;
  fillPnl: number | null;
  filledAt: number | null;
  expiresAt: number | null;
  createdAt: number;
};

export type NewOrder = {
  tokenId: string;
  chain: string;
  address: string;
  symbol: string;
  side: OrderSide;
  kind: OrderKind;
  metric: OrderMetric;
  target: number;
  /** Market cap and price the trader saw, used to turn a market cap target into a price. */
  seenPrice: number;
  seenMcap: number;
  usd: number;
  fraction: number;
  /** Optional stop-loss placed with a take-profit; the two cancel each other. */
  stop?: { metric: OrderMetric; target: number } | null;
  /** Sell stops only: trail the price instead of a fixed target. */
  trailPct?: number | null;
  expiresDays: number;
};

export const MAX_OPEN_ORDERS = 40;
export const MIN_ORDER_USD = 5;
export const DEFAULT_EXPIRY_DAYS = 30;
export const EXPIRY_CHOICES = [1, 7, 30, 90] as const;

const CHAINS = new Set<string>(KNOWN_CHAINS);

function num(value: unknown) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** Which way the price has to move for an order of this side and kind. */
export function firesAbove(side: OrderSide, kind: OrderKind) {
  return side === "buy" ? kind === "stop" : kind === "limit";
}

export function orderLabel(order: Pick<PaperOrder, "side" | "kind" | "trailPct">) {
  if (order.side === "sell" && order.kind === "stop" && order.trailPct) return "Trailing stop";
  if (order.side === "buy") return order.kind === "limit" ? "Limit buy" : "Breakout buy";
  return order.kind === "limit" ? "Take profit" : "Stop loss";
}

/** "50k", "$1.2m", "2b", "0.00042" -> number. 0 when it can't be read. */
export function parseAmount(raw: string) {
  const text = String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[$,\s]/g, "");
  if (!text) return 0;
  const mult = text.endsWith("b") ? 1e9 : text.endsWith("m") ? 1e6 : text.endsWith("k") ? 1e3 : 1;
  const n = Number(text.replace(/[kmb]$/, ""));
  return Number.isFinite(n) && n > 0 ? n * mult : 0;
}

/**
 * Turn what the trader typed into a USD price trigger. Market cap is price x
 * supply, and supply is fixed for these coins, so the ratio seen now holds.
 */
export function triggerPriceOf(metric: OrderMetric, target: number, seenPrice: number, seenMcap: number) {
  if (!(target > 0)) return 0;
  if (metric === "price") return target;
  if (!(seenPrice > 0) || !(seenMcap > 0)) return 0;
  return (target / seenMcap) * seenPrice;
}

/**
 * Guess whether a typed number is a market cap or a price: anything 20x the
 * current price or more is read as market cap (same rule as price alerts).
 */
export function guessMetric(target: number, seenPrice: number, seenMcap: number): OrderMetric {
  if (seenMcap > 0 && seenPrice > 0 && target > seenPrice * 20) return "mcap";
  return "price";
}

export function crossed(order: Pick<PaperOrder, "above" | "triggerPrice">, price: number) {
  if (!(price > 0) || !(order.triggerPrice > 0)) return false;
  return order.above ? price >= order.triggerPrice : price <= order.triggerPrice;
}

/** Percent the price must move from `now` to reach the trigger. */
export function distancePct(triggerPrice: number, now: number) {
  if (!(now > 0) || !(triggerPrice > 0)) return 0;
  return ((triggerPrice - now) / now) * 100;
}

/**
 * Why an order can't be placed, or "" when it can. The trigger has to be on the
 * right side of the current price, otherwise it would fill at once: that is a
 * market order, and the ticket already does those.
 */
export function orderProblem(side: OrderSide, kind: OrderKind, triggerPrice: number, now: number, size: { usd: number; fraction: number }) {
  if (!(triggerPrice > 0)) return "Enter a trigger price or market cap";
  if (side === "buy" && !(size.usd >= MIN_ORDER_USD)) return `Minimum order is $${MIN_ORDER_USD}`;
  if (side === "sell" && !(size.fraction > 0 && size.fraction <= 1)) return "Pick how much of the bag to sell";
  if (!(now > 0)) return "No live price for this coin yet";
  const above = firesAbove(side, kind);
  if (above && triggerPrice <= now) {
    return side === "sell" ? "A take profit has to be above the current price" : "A breakout buy has to be above the current price";
  }
  if (!above && triggerPrice >= now) {
    return side === "sell" ? "A stop loss has to be below the current price" : "A limit buy has to be below the current price";
  }
  return "";
}

/** Server-side cleanup of a new order from the browser. Null when it is unusable. */
export function cleanNewOrder(input: unknown): NewOrder | null {
  if (!input || typeof input !== "object") return null;
  const row = input as Record<string, unknown>;
  const chain = typeof row.chain === "string" ? row.chain.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16) : "";
  const address = typeof row.address === "string" ? row.address.replace(/[^a-zA-Z0-9]/g, "").slice(0, 64) : "";
  if (!CHAINS.has(chain) || address.length < 20) return null;
  const side = row.side === "buy" || row.side === "sell" ? row.side : null;
  const kind = row.kind === "limit" || row.kind === "stop" ? row.kind : null;
  if (!side || !kind) return null;
  const metric: OrderMetric = row.metric === "mcap" ? "mcap" : "price";
  const trailRaw = num(row.trailPct);
  const trailPct = side === "sell" && kind === "stop" && trailRaw > 0 ? Math.min(90, Math.max(1, Math.round(trailRaw))) : null;
  const target = num(row.target);
  if (!(target > 0) && !trailPct) return null;
  let stop: NewOrder["stop"] = null;
  if (side === "sell" && kind === "limit" && row.stop && typeof row.stop === "object") {
    const s = row.stop as Record<string, unknown>;
    const stopTarget = num(s.target);
    if (stopTarget > 0) stop = { metric: s.metric === "mcap" ? "mcap" : "price", target: stopTarget };
  }
  const days = num(row.expiresDays);
  return {
    tokenId: `${chain}:${address}`,
    chain,
    address,
    symbol: typeof row.symbol === "string" ? row.symbol.trim().slice(0, 24) || "?" : "?",
    side,
    kind,
    metric,
    target,
    seenPrice: Math.max(0, num(row.seenPrice)),
    seenMcap: Math.max(0, num(row.seenMcap)),
    usd: side === "buy" ? Math.round(Math.max(0, num(row.usd)) * 100) / 100 : 0,
    fraction: side === "sell" ? Math.min(1, Math.max(0, num(row.fraction))) : 0,
    stop,
    trailPct,
    expiresDays: days > 0 ? Math.min(90, Math.max(1, Math.round(days))) : DEFAULT_EXPIRY_DAYS,
  };
}

/** Short text for the trigger: "$1.20M MC" or "$0.000412". */
export function triggerText(order: Pick<PaperOrder, "metric" | "target" | "triggerPrice">, fmtMoney: (n: number) => string, fmtPrice: (n: number) => string) {
  return order.metric === "mcap" ? `${fmtMoney(order.target)} MC` : fmtPrice(order.triggerPrice);
}
