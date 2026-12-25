/**
 * Portfolio detail: what each paper position is made of, and where the book's risk sits.
 * Pure, tested with node --test. Works from the paper book alone.
 */
import type { EquityPoint, Fill, Lot } from "./paper.ts";

export type PositionDetail = {
  tokenId: string;
  value: number;
  cost: number;
  avg: number;
  mark: number;
  pnl: number;
  /** Percent. */
  pnlPct: number;
  /** Share of the whole book (cash included), 0..1. */
  share: number;
  /** When this position was opened, if the fills still reach back that far. */
  openedAt: number | null;
  buys: number;
  sells: number;
  /** Already banked on this position by partial sells. */
  banked: number;
  /** False when there is no price: value falls back to cost. */
  priced: boolean;
};

/**
 * The fills that make up the position held now, newest first: walk back from today's quantity
 * until it reaches zero. Null when the saved fills (200 at most) run out before the first buy.
 */
export function openingFills(lot: Pick<Lot, "tokenId" | "qty">, fills: Fill[]): Fill[] | null {
  const own = fills.filter((fill) => fill.tokenId === lot.tokenId && fill.qty > 0).sort((a, b) => b.time - a.time);
  const used: Fill[] = [];
  const dust = lot.qty * 1e-6;
  let held = lot.qty;
  for (const fill of own) {
    used.push(fill);
    held += fill.side === "buy" ? -fill.qty : fill.qty;
    if (held <= dust) return used;
  }
  return null;
}

export function positionDetails(lots: Lot[], fills: Fill[], cash: number, markOf: (tokenId: string) => number): PositionDetail[] {
  const rows = lots.map((lot) => {
    const mark = markOf(lot.tokenId);
    const priced = Number.isFinite(mark) && mark > 0;
    const value = priced ? lot.qty * mark : lot.cost;
    const own = openingFills(lot, fills);
    const known = own ?? fills.filter((fill) => fill.tokenId === lot.tokenId);
    return {
      tokenId: lot.tokenId,
      value,
      cost: lot.cost,
      avg: lot.qty > 0 ? lot.cost / lot.qty : 0,
      mark: priced ? mark : 0,
      pnl: value - lot.cost,
      pnlPct: lot.cost > 0 ? ((value - lot.cost) / lot.cost) * 100 : 0,
      share: 0,
      openedAt: own ? own[own.length - 1].time : null,
      buys: known.filter((fill) => fill.side === "buy").length,
      sells: known.filter((fill) => fill.side === "sell").length,
      banked: own ? own.reduce((sum, fill) => sum + (fill.side === "sell" ? fill.pnl : 0), 0) : 0,
      priced,
    };
  });
  const total = Math.max(0, cash) + rows.reduce((sum, row) => sum + row.value, 0);
  return rows.map((row) => ({ ...row, share: total > 0 ? row.value / total : 0 })).sort((a, b) => b.value - a.value);
}

export type BookRisk = {
  invested: number;
  /** Shares of the whole book, 0..1. */
  investedShare: number;
  cashShare: number;
  /** What the book loses, from today's value, if every stop loss fills at its level, and how many have one. */
  stopLossUsd: number | null;
  withStop: number;
  positions: number;
};

/** Where a position gets out, and how much of it (1 = all). */
export type StopAt = { price: number; fraction: number };

/** `stops`: the stop loss by token id, for positions that have one. */
export function bookRisk(rows: PositionDetail[], cash: number, stops: Record<string, StopAt | undefined> = {}): BookRisk {
  const invested = rows.reduce((sum, row) => sum + row.value, 0);
  const total = Math.max(0, cash) + invested;
  let withStop = 0;
  let loss = 0;
  for (const row of rows) {
    const stop = stops[row.tokenId];
    if (!stop || !(stop.price > 0) || !(stop.fraction > 0)) continue;
    withStop += 1;
    // From today's value down to the stop. A stop above today's price has nothing left to lose.
    const now = row.priced ? row.mark : row.avg;
    if (now > 0) loss += Math.max(0, row.value * (1 - stop.price / now)) * Math.min(1, stop.fraction);
  }
  return {
    invested,
    investedShare: total > 0 ? invested / total : 0,
    cashShare: total > 0 ? Math.max(0, cash) / total : 0,
    stopLossUsd: withStop > 0 ? loss : null,
    withStop,
    positions: rows.length,
  };
}

export type CurveStats = { high: number; low: number; /** Largest fall from a high, USD and percent. */ drop: number; dropPct: number; from: number; to: number };

export function equityStats(curve: EquityPoint[]): CurveStats | null {
  const points = curve.filter((point) => Number.isFinite(point.v) && point.v > 0);
  if (points.length < 2) return null;
  let peak = points[0].v;
  const out: CurveStats = { high: peak, low: peak, drop: 0, dropPct: 0, from: points[0].t, to: points[points.length - 1].t };
  for (const { v } of points) {
    peak = Math.max(peak, v);
    out.high = Math.max(out.high, v);
    out.low = Math.min(out.low, v);
    if (peak - v > out.drop) {
      out.drop = peak - v;
      out.dropPct = ((peak - v) / peak) * 100;
    }
  }
  return out;
}

export function spanText(ms: number): string {
  const mins = Math.max(1, Math.round(ms / 60_000));
  if (mins < 60) return `${mins}m`;
  if (mins < 60 * 48) return `${Math.round(mins / 60)}h`;
  return `${Math.round(mins / 1440)}d`;
}
