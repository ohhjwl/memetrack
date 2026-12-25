/** A few numbers that sum up a trader board (any platform). Pure, tested with node --test. */

export type SummaryRow = { pnl: number; winRate: number | null; trades: number | null };

export type BoardSummary = {
  traders: number;
  /** Everyone on the list added up. */
  total: number;
  /** The middle trader: one huge winner doesn't move it. */
  median: number;
  /** Average win rate, 0..1, over the traders that have one. */
  winRate: number | null;
  /** The top trader's share of all the profit on the list, 0..1. */
  topShare: number | null;
  trades: number | null;
};

export function boardSummary(rows: SummaryRow[]): BoardSummary | null {
  const clean = rows.filter((row) => Number.isFinite(row.pnl));
  if (clean.length < 3) return null;
  const sorted = clean.map((row) => row.pnl).sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const wins = clean.map((row) => row.winRate).filter((rate): rate is number => rate != null && Number.isFinite(rate));
  const gains = sorted.filter((pnl) => pnl > 0);
  const counts = clean.map((row) => row.trades).filter((n): n is number => n != null && Number.isFinite(n));
  return {
    traders: clean.length,
    total: sorted.reduce((sum, pnl) => sum + pnl, 0),
    median,
    winRate: wins.length ? wins.reduce((sum, rate) => sum + rate, 0) / wins.length : null,
    topShare: gains.length ? gains[gains.length - 1] / gains.reduce((sum, pnl) => sum + pnl, 0) : null,
    trades: counts.length ? counts.reduce((sum, n) => sum + n, 0) : null,
  };
}

/** Bar width for a row next to the biggest result on the board, 0..1. */
export function barShare(pnl: number, rows: { pnl: number }[]): number {
  const max = rows.reduce((top, row) => Math.max(top, Math.abs(row.pnl) || 0), 0);
  return max > 0 && Number.isFinite(pnl) ? Math.abs(pnl) / max : 0;
}
