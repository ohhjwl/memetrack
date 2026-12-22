import { barShare, boardSummary, type SummaryRow } from "@/lib/board-summary-core";
import { cn, money } from "@/lib/utils";

/** What the whole list looks like, above the rows: the typical trader, not just the winner. */
export function BoardStats({ rows }: { rows: SummaryRow[] }) {
  const sum = boardSummary(rows);
  if (!sum) return null;
  const stats = [
    { label: "Middle trader", value: `${sum.median > 0 ? "+" : ""}${money(sum.median)}`, tone: sum.median, hint: "Half the list did better, half did worse" },
    sum.winRate != null ? { label: "Avg win rate", value: `${Math.round(sum.winRate * 100)}%`, hint: "Across the traders with a win rate" } : null,
    sum.topShare != null ? { label: "#1's share", value: `${Math.round(sum.topShare * 100)}%`, hint: "How much of all the profit on this list the top trader made" } : null,
  ].filter((stat) => stat !== null);
  return (
    <dl className="flex justify-between gap-3 border-b border-line/60 bg-raise/40 px-3 py-2 text-[0.6875rem]">
      {stats.map((stat) => (
        <div key={stat.label} title={stat.hint} className="min-w-0">
          <dt className="truncate text-faint">{stat.label}</dt>
          <dd className={cn("font-semibold tabular-nums", stat.tone != null && (stat.tone >= 0 ? "text-up" : "text-down"))}>{stat.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A thin bar sized against the biggest result on the list. */
export function ResultBar({ pnl, rows }: { pnl: number; rows: { pnl: number }[] }) {
  return (
    <span aria-hidden className="mt-1 block h-0.5 rounded-full bg-chip">
      <span className={cn("block h-full rounded-full", pnl >= 0 ? "bg-up" : "bg-down")} style={{ width: `${Math.max(1, barShare(pnl, rows) * 100)}%` }} />
    </span>
  );
}
