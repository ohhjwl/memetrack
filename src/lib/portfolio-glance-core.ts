/**
 * Portfolio at a glance: the numbers behind the header chip and the "Start here" card.
 * Pure (tests import it directly). Paper book only; real wallets are read on the Portfolio view.
 */
import type { EquityPoint } from "./paper.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Fewer minutes of history than this and a "change" is just noise. */
const MIN_HISTORY_MS = 5 * 60 * 1000;
const MAX_BASELINE_MS = 36 * 60 * 60 * 1000;

export type Glance = {
  equity: number;
  /** Equity change since the baseline in dollars, or null while there isn't enough history. */
  dayChange: number | null;
  /** The same change as a percent of where it started. */
  dayPct: number | null;
  /** How far back the move is measured ("2h", "24h"): the equity curve only keeps a few hours on an open desk. */
  span: string | null;
  open: number;
};

/**
 * The point to measure the move from: the newest point at least 24 h old, else the oldest
 * point once it is 5+ minutes old. Returns its value and age so the label can say the real span.
 * A baseline over 36 h old (a long absence) is dropped: it would not be "the last day".
 * `curve` is oldest first.
 */
export function dayBaseline(curve: EquityPoint[], now: number): { value: number; ageMs: number } | null {
  const points = curve.filter((p) => Number.isFinite(p.t) && Number.isFinite(p.v) && p.v > 0 && p.t <= now);
  if (points.length === 0) return null;
  const old = points.filter((p) => p.t <= now - DAY_MS);
  const pick = old.length > 0 ? old[old.length - 1] : points[0];
  const ageMs = now - pick.t;
  if (ageMs < MIN_HISTORY_MS || ageMs > MAX_BASELINE_MS) return null;
  return { value: pick.v, ageMs };
}

/** "2h", "45m", "24h": how far back a move is measured. */
export function spanLabel(ageMs: number): string {
  const minutes = Math.round(ageMs / 60_000);
  if (minutes < 60) return `${Math.max(minutes, 1)}m`;
  return `${Math.round(minutes / 60)}h`;
}

export function glance(input: {
  equity: number;
  startCash: number;
  curve: EquityPoint[];
  openLots: number;
  fills: number;
  now?: number;
}): Glance {
  const now = input.now ?? Date.now();
  const valid = Number.isFinite(input.equity);
  const equity = valid ? input.equity : 0;
  const base = valid ? dayBaseline(input.curve, now) : null;
  const dayChange = base == null ? null : equity - base.value;
  return {
    equity,
    dayChange,
    dayPct: base == null ? null : (dayChange! / base.value) * 100,
    span: base == null ? null : spanLabel(base.ageMs),
    open: input.openLots,
  };
}

/** "+2.4%" / "-0.8%" / "0.0%". */
export function pctLabel(pct: number | null): string {
  if (pct == null || !Number.isFinite(pct)) return "";
  const text = Math.abs(pct).toFixed(1);
  if (text === "0.0") return "0.0%";
  return `${pct < 0 ? "-" : "+"}${text}%`;
}
