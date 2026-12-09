/**
 * Pure rules for real-wallet orders that MemeTrack watches on the server and the
 * wallet owner approves when they hit ("watched orders"). No runtime imports, so
 * the browser, the server and `node --test` share it.
 *
 * Why approve-when-hit: MemeTrack holds no keys and no funds, so nothing but the
 * wallet can sign a sell. The server watches the price around the clock (the
 * scheduled /api/alerts/run plus any open desk), and when an order hits it sends
 * a push / Telegram alert and puts an Approve card on every open desk. The swap
 * that follows is a normal Jupiter swap with the platform fee.
 *
 * Lifecycle:
 *   armed      waiting for the price
 *   triggered  hit; waiting for the owner to approve (until prompt_until)
 *   sending    an approve is in flight on one device (claimed so two devices never both sell)
 *   filled     the wallet sent the swap (signature kept)
 *   cancelled / expired / missed / failed
 *
 * A sell the owner didn't approve in time re-arms (up to MAX_REARMS times), so a
 * stop loss keeps nagging while the price stays below it. A buy that isn't
 * approved in time is missed: buying later, at another price, isn't what was asked.
 */

import { firesAbove, type OrderKind, type OrderMetric, type OrderSide } from "./orders-core.ts";

export type WalletOrderStatus = "armed" | "triggered" | "sending" | "filled" | "cancelled" | "expired" | "missed" | "failed";
export type WalletOrderSource = "ticket" | "copy" | "snipe" | "device";

export type WalletOrder = {
  id: string;
  wallet: string;
  tokenId: string;
  mint: string;
  symbol: string;
  side: OrderSide;
  kind: OrderKind;
  above: boolean;
  triggerPrice: number;
  metric: OrderMetric;
  target: number;
  /** Trailing stop distance in percent (stop losses only), else null. */
  trailPct: number | null;
  /** Highest price seen since a trailing stop was armed. */
  peakPrice: number | null;
  /** Buys: SOL to spend. */
  sol: number;
  /** Sells: share of the wallet's balance when it fires, 0 to 1. */
  fraction: number;
  groupId: string | null;
  source: WalletOrderSource;
  status: WalletOrderStatus;
  reason: string | null;
  hitPrice: number | null;
  hitAt: number | null;
  promptUntil: number | null;
  rearms: number;
  signature: string | null;
  fillPrice: number | null;
  filledAt: number | null;
  expiresAt: number | null;
  createdAt: number;
};

export type NewWalletOrder = {
  wallet: string;
  tokenId: string;
  mint: string;
  symbol: string;
  side: OrderSide;
  kind: OrderKind;
  metric: OrderMetric;
  target: number;
  seenPrice: number;
  seenMcap: number;
  trailPct: number | null;
  sol: number;
  fraction: number;
  /** Optional stop loss placed with a take profit; one cancels the other. */
  stop: { metric: OrderMetric; target: number } | null;
  expiresDays: number;
  source: WalletOrderSource;
};

export const MAX_ARMED_WALLET_ORDERS = 40;
export const MIN_WALLET_ORDER_SOL = 0.01;
export const TRAIL_CHOICES = [5, 10, 15, 25] as const;
/** How long the owner has to approve once an order hits. */
export const SELL_PROMPT_MS = 15 * 60_000;
export const BUY_PROMPT_MS = 5 * 60_000;
/** A sell that wasn't approved re-arms this many times, then it is missed. */
export const MAX_REARMS = 4;
/** A claimed ('sending') order with no answer after this goes back to triggered. */
export const SENDING_STUCK_MS = 3 * 60_000;

const SOL_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function num(value: unknown) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function walletOrderLabel(order: Pick<WalletOrder, "side" | "kind" | "trailPct">) {
  if (order.side === "buy") return order.kind === "limit" ? "Limit buy" : "Breakout buy";
  if (order.kind === "stop") return order.trailPct ? "Trailing stop" : "Stop loss";
  return "Take profit";
}

/** Trigger of a trailing stop for a given peak. */
export function trailTrigger(peak: number, trailPct: number) {
  if (!(peak > 0) || !(trailPct > 0)) return 0;
  return peak * (1 - trailPct / 100);
}

export type Step =
  | { type: "none" }
  | { type: "trail"; peak: number; trigger: number }
  | { type: "trigger"; price: number; promptUntil: number }
  | { type: "rearm" }
  | { type: "miss"; reason: string }
  | { type: "expire" };

/**
 * What one check should do with an order, given the live price. Pure: the
 * server applies the result with a status-guarded update.
 */
export function stepOrder(order: Pick<WalletOrder, "status" | "side" | "above" | "triggerPrice" | "trailPct" | "peakPrice" | "promptUntil" | "rearms" | "expiresAt">, price: number, now: number): Step {
  if (order.status === "armed") {
    if (order.expiresAt != null && order.expiresAt < now) return { type: "expire" };
    if (!(price > 0)) return { type: "none" };
    if (order.trailPct && order.trailPct > 0 && !order.above) {
      const peak = Math.max(order.peakPrice ?? 0, price);
      const trigger = trailTrigger(peak, order.trailPct);
      if (price <= trigger) return { type: "trigger", price, promptUntil: now + SELL_PROMPT_MS };
      if (peak > (order.peakPrice ?? 0) * 1.0005) return { type: "trail", peak, trigger };
      return { type: "none" };
    }
    if (!(order.triggerPrice > 0)) return { type: "none" };
    const hit = order.above ? price >= order.triggerPrice : price <= order.triggerPrice;
    if (!hit) return { type: "none" };
    return { type: "trigger", price, promptUntil: now + (order.side === "sell" ? SELL_PROMPT_MS : BUY_PROMPT_MS) };
  }
  if (order.status === "triggered") {
    if (order.promptUntil == null || order.promptUntil > now) return { type: "none" };
    if (order.side === "buy") return { type: "miss", reason: "not approved in time" };
    if (order.rearms >= MAX_REARMS) return { type: "miss", reason: "not approved after several alerts" };
    if (order.expiresAt != null && order.expiresAt < now) return { type: "expire" };
    return { type: "rearm" };
  }
  return { type: "none" };
}

/** Why a watched wallet order can't be placed, or "". */
export function walletOrderProblem(input: Pick<NewWalletOrder, "side" | "kind" | "trailPct" | "sol" | "fraction">, triggerPrice: number, now: number) {
  if (input.side === "sell" && input.kind === "stop" && input.trailPct) {
    if (!(input.fraction > 0 && input.fraction <= 1)) return "Pick how much of the bag to sell";
    if (!(now > 0)) return "No live price for this coin yet";
    return "";
  }
  if (!(triggerPrice > 0)) return "Enter a trigger price or market cap";
  if (input.side === "buy" && !(input.sol >= MIN_WALLET_ORDER_SOL)) return `Minimum is ${MIN_WALLET_ORDER_SOL} SOL`;
  if (input.side === "sell" && !(input.fraction > 0 && input.fraction <= 1)) return "Pick how much of the bag to sell";
  if (!(now > 0)) return "No live price for this coin yet";
  const above = firesAbove(input.side, input.kind);
  if (above && triggerPrice <= now) return input.side === "sell" ? "A take profit has to be above the current price" : "A breakout buy has to be above the current price";
  if (!above && triggerPrice >= now) return input.side === "sell" ? "A stop loss has to be below the current price" : "A limit buy has to be below the current price";
  return "";
}

/** Server-side cleanup of a new watched order from the browser. Null when unusable. */
export function cleanNewWalletOrder(input: unknown): NewWalletOrder | null {
  if (!input || typeof input !== "object") return null;
  const row = input as Record<string, unknown>;
  const wallet = typeof row.wallet === "string" ? row.wallet.trim() : "";
  const mint = typeof row.mint === "string" ? row.mint.trim() : "";
  if (!SOL_ADDRESS.test(wallet) || !SOL_ADDRESS.test(mint)) return null;
  const side = row.side === "buy" || row.side === "sell" ? row.side : null;
  const kind = row.kind === "limit" || row.kind === "stop" ? row.kind : null;
  if (!side || !kind) return null;
  const metric: OrderMetric = row.metric === "mcap" ? "mcap" : "price";
  const trailRaw = num(row.trailPct);
  const trailPct = side === "sell" && kind === "stop" && trailRaw > 0 ? Math.min(90, Math.max(1, Math.round(trailRaw))) : null;
  const target = num(row.target);
  if (!trailPct && !(target > 0)) return null;
  let stop: NewWalletOrder["stop"] = null;
  if (side === "sell" && kind === "limit" && row.stop && typeof row.stop === "object") {
    const s = row.stop as Record<string, unknown>;
    const stopTarget = num(s.target);
    if (stopTarget > 0) stop = { metric: s.metric === "mcap" ? "mcap" : "price", target: stopTarget };
  }
  const days = num(row.expiresDays);
  const source = row.source === "copy" || row.source === "snipe" || row.source === "device" ? row.source : "ticket";
  return {
    wallet,
    tokenId: `solana:${mint}`,
    mint,
    symbol: typeof row.symbol === "string" ? row.symbol.replace(/[<>]/g, "").trim().slice(0, 24) || "?" : "?",
    side,
    kind,
    metric,
    target: trailPct ? 0 : target,
    seenPrice: Math.max(0, num(row.seenPrice)),
    seenMcap: Math.max(0, num(row.seenMcap)),
    trailPct,
    sol: side === "buy" ? Math.round(Math.max(0, num(row.sol)) * 1e6) / 1e6 : 0,
    fraction: side === "sell" ? Math.min(1, Math.max(0, num(row.fraction))) : 0,
    stop,
    expiresDays: days > 0 ? Math.min(90, Math.max(1, Math.round(days))) : 30,
    source,
  };
}

/** Raw token amount to sell: the order's share of what the wallet holds now. */
export function sellRaw(heldRaw: string, fraction: number) {
  let held: bigint;
  try {
    held = BigInt(heldRaw);
  } catch {
    return "0";
  }
  if (held <= 0n || !(fraction > 0)) return "0";
  if (fraction >= 0.995) return held.toString();
  return ((held * BigInt(Math.round(fraction * 10_000))) / 10_000n).toString();
}

/** Text for the push / Telegram note when an order hits. */
export function hitNote(order: Pick<WalletOrder, "side" | "kind" | "trailPct" | "symbol" | "sol" | "fraction" | "rearms">, priceText: string) {
  const label = walletOrderLabel(order);
  const again = order.rearms > 0 ? " (reminder)" : "";
  const what = order.side === "buy" ? `buy ${order.sol} SOL of ${order.symbol}` : `sell ${Math.round(order.fraction * 100)}% of your ${order.symbol}`;
  return {
    title: `${label} hit: ${order.symbol}${again}`,
    body: `Now ${priceText}. Open MemeTrack and approve to ${what}. Nothing is sold without your wallet's approval.`,
  };
}

/** Is this order waiting on its owner right now? */
export function awaitingApproval(order: Pick<WalletOrder, "status" | "promptUntil">, now: number) {
  return order.status === "triggered" && (order.promptUntil == null || order.promptUntil > now);
}
