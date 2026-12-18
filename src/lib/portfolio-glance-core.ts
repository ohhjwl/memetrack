/**
 * Portfolio at a glance: the numbers behind the header chip and the "Start here" card.
 * Pure (tests import it directly). Paper book only; real wallets are read on the Portfolio view.
 */
import type { EquityPoint } from "./paper.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Fewer minutes of history than this and a "change" is just noise. */
const MIN_HISTORY_MS = 5 * 60 * 1000;

export type Glance = {
  equity: number;
  /** Equity change over the last 24 h in dollars, or null while there isn't enough history. */
  dayChange: number | null;
  /** The same change as a percent of where the day started. */
  dayPct: number | null;
  /** All-time paper P&L against the starting cash. */
  total: number;
  totalPct: number;
  open: number;
  /** True when nothing has been traded yet: drives the "Start here" card. */
  fresh: boolean;
};

/**
 * Equity now against the newest point that is at least 24 h old; with a younger history,
 * against the oldest point once it is 5+ minutes old. `curve` is oldest first.
 */
export function dayBaseline(curve: EquityPoint[], now: number): number | null {
  const points = curve.filter((p) => Number.isFinite(p.t) && Number.isFinite(p.v) && p.v > 0 && p.t <= now);
  if (points.length === 0) return null;
  const old = points.filter((p) => p.t <= now - DAY_MS);
  if (old.length > 0) return old[old.length - 1].v;
  const first = points[0];
  return now - first.t >= MIN_HISTORY_MS ? first.v : null;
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
  const equity = Number.isFinite(input.equity) ? input.equity : 0;
  const base = dayBaseline(input.curve, now);
  const dayChange = base == null ? null : equity - base;
  const total = equity - input.startCash;
  return {
    equity,
    dayChange,
    dayPct: base == null || base <= 0 ? null : (dayChange! / base) * 100,
    total,
    totalPct: input.startCash > 0 ? (total / input.startCash) * 100 : 0,
    open: input.openLots,
    fresh: input.openLots === 0 && input.fills === 0,
  };
}

/** "+2.4%" / "-0.8%" / "0.0%". */
export function pctLabel(pct: number | null): string {
  if (pct == null || !Number.isFinite(pct)) return "";
  const text = Math.abs(pct).toFixed(1);
  if (text === "0.0") return "0.0%";
  return `${pct < 0 ? "-" : "+"}${text}%`;
}
