import { NotebookPen } from "lucide-react";
import { cn, money, pnl } from "@/lib/utils";
import { hasContent, type JournalEntries, type JournalTarget } from "@/lib/trade-journal-core";

/** Small trade journal pieces shared by Portfolio and the coin page. */

export function TagChips({ tags, muted = [] }: { tags: string[]; muted?: string[] }) {
  if (!tags.length && !muted.length) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {tags.map((tag) => (
        <span key={tag} className="max-w-full truncate rounded-full bg-hot/12 px-2 py-0.5 text-[0.6875rem] font-medium text-hot">
          {tag}
        </span>
      ))}
      {muted.map((tag) => (
        <span key={tag} className="max-w-full truncate rounded-full border border-line px-2 py-0.5 text-[0.6875rem] text-muted">
          {tag}
          <span className="sr-only"> (from the buy)</span>
        </span>
      ))}
    </span>
  );
}

/** Opens the journal editor for one fill. Lime once there is something in it. */
export function JournalButton({ target, entries, onOpen }: { target: JournalTarget; entries: JournalEntries; onOpen: (target: JournalTarget) => void }) {
  const written = hasContent(entries[target.key]);
  const label = `${written ? "Edit" : "Add"} journal note on this ${target.trade.symbol} ${target.trade.side}`;
  return (
    <button
      type="button"
      onClick={() => onOpen(target)}
      aria-label={label}
      title={label}
      className={cn("tap grid size-8 shrink-0 place-items-center rounded-full hover:bg-raise", written ? "text-hot" : "text-faint hover:text-fg")}
    >
      <NotebookPen className="size-4" aria-hidden />
    </button>
  );
}

/** The coin page's journal: your latest fills on this coin, each with its tags and note. */
export function CoinJournal({ targets, entries, onOpen }: { targets: JournalTarget[]; entries: JournalEntries; onOpen: (target: JournalTarget) => void }) {
  if (!targets.length) return null;
  const both = new Set(targets.map((target) => target.trade.source)).size > 1;
  return (
    <section aria-label="Trade journal" className="mx-3 mt-3 rounded-xl border border-line">
      <h3 className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted">Trade journal</h3>
      {targets.map((target) => {
        const entry = entries[target.key];
        const { trade } = target;
        return (
          <div key={target.key} className="flex items-start gap-2 border-t border-line py-1.5 pl-3 pr-1.5">
            <span className="min-w-0 flex-1 py-1">
              <span className="block text-xs tabular-nums text-muted">
                <span className={cn("font-semibold", trade.side === "buy" ? "text-up" : "text-down")}>{trade.side === "buy" ? "Buy" : "Sell"}</span>{" "}
                {money(trade.usd)}
                {trade.pnl != null ? ` · ${pnl(trade.pnl)}` : ""}
                {both ? ` · ${trade.source}` : ""}
                {" · "}
                {new Date(trade.time).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
              </span>
              {entry ? <TagChips tags={entry.tags} /> : null}
              {entry?.note ? <span className="mt-1 line-clamp-2 break-words text-xs text-fg">{entry.note}</span> : null}
            </span>
            <JournalButton target={target} entries={entries} onOpen={onOpen} />
          </div>
        );
      })}
    </section>
  );
}
