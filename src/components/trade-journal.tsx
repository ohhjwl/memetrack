import { useEffect, useId, useMemo, useState } from "react";
import { RowButton } from "@/components/controls";
import { TagChips } from "@/components/journal-parts";
import { Pills } from "@/components/pnl-calendar";
import type { LiveFill } from "@/lib/live-fills";
import type { Fill } from "@/lib/paper";
import { holdLabel, paperTrades, rangeStart, walletTrades, type AnalyticsRange } from "@/lib/portfolio-analytics-core";
import { habitStats, headlines, isJournaled, journalRows, matchesSearch, MIN_TRADES, missingSnapshots, tagId, type HabitStat, type JournalRow, type JournalTarget } from "@/lib/trade-journal-core";
import type { JournalApi } from "@/lib/use-trade-journal";
import { cn, money, pnl } from "@/lib/utils";

type Source = "all" | "paper" | "wallet";
type Prefs = { source: Source; range: AnalyticsRange };
type Show = "all" | "review" | "done";
type Pick = { kind: "tag" | "spotted"; id: string; label: string };

const PREFS_KEY = "mt-trade-journal";
const PAGE = 8;
const HABITS_SHOWN = 8;

function readPrefs(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") as Partial<Prefs>;
    return {
      source: raw.source === "paper" || raw.source === "wallet" ? raw.source : "all",
      range: raw.range === "7d" || raw.range === "30d" || raw.range === "90d" ? raw.range : "all",
    };
  } catch {
    return { source: "all", range: "all" };
  }
}

const trades = (n: number) => `${n} trade${n === 1 ? "" : "s"}`;

/**
 * Trade journal on Portfolio: every closed trade with its tags and note, and which habits (the
 * tags you pick, plus patterns read from the fills) made or lost money.
 */
export function TradeJournal({ fills, liveFills = [], journal, onOpen }: { fills: Fill[]; liveFills?: LiveFill[]; journal: JournalApi; onOpen: (target: JournalTarget) => void }) {
  const titleId = useId();
  const [prefs, setPrefs] = useState<Prefs>({ source: "all", range: "all" });
  const [show, setShow] = useState<Show>("all");
  const [pick, setPick] = useState<Pick | null>(null);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);
  useEffect(() => setPrefs(readPrefs()), []);
  const update = (next: Partial<Prefs>) => {
    const merged = { ...prefs, ...next };
    setPrefs(merged);
    setShown(PAGE);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(merged));
    } catch {
      /* optional */
    }
  };

  const closed = useMemo(() => [...paperTrades(fills), ...walletTrades(liveFills)], [fills, liveFills]);
  const all = useMemo(() => journalRows(closed, journal.entries), [closed, journal.entries]);

  // Keep a copy of journaled trades with their notes, so they outlive the paper book's last 200 fills.
  const { entries, ready, put } = journal;
  useEffect(() => {
    if (ready) put(missingSnapshots(all, entries));
  }, [all, entries, ready, put]);

  const rows = useMemo(() => {
    const since = rangeStart(prefs.range);
    return all.filter((row) => row.trade.time >= since && (prefs.source === "all" || row.trade.source === prefs.source));
  }, [all, prefs]);
  const tags = useMemo(() => habitStats(rows, "tag"), [rows]);
  const spotted = useMemo(() => habitStats(rows, "spotted"), [rows]);
  const { best, worst } = useMemo(() => headlines([...tags, ...spotted]), [tags, spotted]);
  const done = rows.filter(isJournaled).length;

  const list = rows.filter(
    (row) =>
      (show === "all" || isJournaled(row) === (show === "done")) &&
      (!pick || (pick.kind === "tag" ? row.tags.some((tag) => tagId(tag) === pick.id) : row.spotted.includes(pick.id))) &&
      matchesSearch(row, query),
  );
  const choose = (stat: HabitStat) => {
    setPick((current) => (current?.kind === stat.kind && current.id === stat.id ? null : { kind: stat.kind, id: stat.id, label: stat.label }));
    setShow("all");
    setShown(PAGE);
  };

  return (
    <section id="trade-journal" className="scroll-mt-4 rounded-2xl border border-line bg-panel p-3 sm:p-4" aria-labelledby={titleId}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 id={titleId} className="text-sm font-semibold tracking-tight">
            Trade journal
          </h3>
          <p className="text-xs text-faint">Tag why you traded and see which habits pay. Only you can see it.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Pills
            label="Journal source"
            value={prefs.source}
            onChange={(source) => update({ source })}
            options={[
              { id: "all", label: "All" },
              { id: "paper", label: "Paper" },
              { id: "wallet", label: "Wallet" },
            ]}
          />
          <Pills
            label="Journal period"
            value={prefs.range}
            onChange={(range) => update({ range })}
            options={[
              { id: "7d", label: "7D" },
              { id: "30d", label: "30D" },
              { id: "90d", label: "90D" },
              { id: "all", label: "All" },
            ]}
          />
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="mt-3 rounded-xl bg-raise px-3 py-3 text-sm text-muted">
          {all.length ? "No trades closed here in this period. Try a longer one." : "No closed trades yet. After your first sell, come back and write down why you took it."}
        </p>
      ) : (
        <>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <Headline title="Makes you the most" stat={best} empty="No clear winner yet." />
            <Headline title="Costs you the most" stat={worst} empty="Nothing stands out as costly yet." />
          </div>
          <div className="mt-3 grid items-start gap-3 lg:grid-cols-2">
            <HabitTable title="Your tags" stats={tags} pick={pick} onPick={choose} empty="Tag a few trades below and their results add up here." />
            <HabitTable title="Spotted in your trades" stats={spotted} pick={pick} onPick={choose} empty="Nothing spotted yet." />
          </div>
          <p className="mt-2 text-xs text-faint">A trade counts under every habit it shows, so these don't add up to your total. They show what went together, not what caused it.</p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Pills
              label="Which trades"
              value={show}
              onChange={(next) => {
                setShow(next);
                setShown(PAGE);
              }}
              options={[
                { id: "all", label: `All ${rows.length}` },
                { id: "review", label: `To write up ${rows.length - done}` },
                { id: "done", label: `Written ${done}` },
              ]}
            />
            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setShown(PAGE);
              }}
              aria-label="Search your journal"
              placeholder="Search coin, tag or note"
              className="h-8 min-w-0 flex-1 basis-40 rounded-full border border-line bg-raise px-3.5 text-sm outline-none focus:border-hot"
            />
            {pick ? (
              <button type="button" onClick={() => setPick(null)} aria-label={`Stop showing only ${pick.label}`} className="h-8 max-w-full truncate rounded-full bg-hot/12 px-3 text-xs font-medium text-hot">
                {pick.label} ×
              </button>
            ) : null}
          </div>
          <div className="mt-2 rounded-xl border border-line">
            {list.length === 0 ? <p className="px-3 py-3 text-sm text-muted">{show === "review" && !pick && !query ? "Every trade here is written up." : "No trades match."}</p> : null}
            {list.slice(0, shown).map((row) => (
              <Row key={row.key} row={row} showSource={prefs.source === "all"} onOpen={() => onOpen({ key: row.key, trade: row.trade })} />
            ))}
            {list.length > shown ? (
              <button type="button" onClick={() => setShown((n) => n + 24)} className="h-10 w-full border-t border-line text-sm font-medium text-muted hover:bg-raise hover:text-fg">
                Show {Math.min(24, list.length - shown)} more
              </button>
            ) : null}
          </div>
        </>
      )}
      {journal.full ? (
        <p role="alert" className="mt-2 text-xs text-down">
          Your journal is full, so new entries aren't being saved. Delete some old ones to make room.
        </p>
      ) : journal.unsaved > 0 ? (
        <p role="status" className="mt-2 text-xs text-muted">
          Saving to your account. Until then this is kept on this device.
        </p>
      ) : null}
    </section>
  );
}

function Headline({ title, stat, empty }: { title: string; stat: HabitStat | null; empty: string }) {
  return (
    <div className={cn("rounded-xl px-3 py-2.5", stat ? (stat.pnl > 0 ? "bg-up/8" : "bg-down/8") : "bg-raise")}>
      <div className="eyebrow">{title}</div>
      {stat ? (
        <>
          <div className="mt-1 flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate font-semibold tracking-tight">{stat.label}</span>
            <span className={cn("shrink-0 font-semibold tabular-nums", stat.pnl > 0 ? "text-up" : "text-down")}>{pnl(stat.pnl)}</span>
          </div>
          <p className="mt-0.5 text-xs text-muted">
            {pnl(stat.avg)} a trade over {trades(stat.trades)}. Your other trades average {pnl(stat.others ?? 0)}.
          </p>
        </>
      ) : (
        <p className="mt-1 text-sm text-muted">
          {empty} A habit needs {MIN_TRADES} trades to count.
        </p>
      )}
    </div>
  );
}

function HabitTable({ title, stats, pick, onPick, empty }: { title: string; stats: HabitStat[]; pick: Pick | null; onPick: (stat: HabitStat) => void; empty: string }) {
  const [open, setOpen] = useState(false);
  const scale = Math.max(1, ...stats.map((stat) => Math.abs(stat.pnl)));
  // Best and worst ends stay visible when the list is folded: the middle is the dull part.
  const rows = open || stats.length <= HABITS_SHOWN ? stats : [...stats.slice(0, HABITS_SHOWN / 2), ...stats.slice(-HABITS_SHOWN / 2)];
  return (
    <div className="overflow-hidden rounded-xl border border-line">
      <h4 className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted">{title}</h4>
      {stats.length === 0 ? <p className="border-t border-line px-3 py-2.5 text-sm text-faint">{empty}</p> : null}
      {rows.map((stat) => {
        const on = pick?.kind === stat.kind && pick.id === stat.id;
        return (
          <button
            key={stat.id}
            type="button"
            aria-pressed={on}
            title={stat.hint}
            onClick={() => onPick(stat)}
            className={cn("block w-full border-t border-line px-3 py-2 text-left hover:bg-raise", on && "bg-raise")}
          >
            <span className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate text-sm font-medium">{stat.label}</span>
              <span className={cn("shrink-0 text-sm font-semibold tabular-nums", stat.pnl >= 0 ? "text-up" : "text-down")}>{pnl(stat.pnl)}</span>
            </span>
            <span className="mt-1 block h-1 overflow-hidden rounded-full bg-raise" aria-hidden>
              <span className={cn("block h-full rounded-full", stat.pnl >= 0 ? "bg-up" : "bg-down")} style={{ width: `${Math.max(2, (Math.abs(stat.pnl) / scale) * 100)}%` }} />
            </span>
            <span className="mt-1 flex justify-between gap-3 text-xs tabular-nums text-faint">
              <span>
                {trades(stat.trades)} · {Math.round(stat.winRate)}% wins
              </span>
              <span>{stat.trades < MIN_TRADES ? "too few to judge" : `${pnl(stat.avg)} a trade`}</span>
            </span>
          </button>
        );
      })}
      {stats.length > HABITS_SHOWN ? (
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="h-9 w-full border-t border-line text-xs font-medium text-muted hover:bg-raise hover:text-fg">
          {open ? "Show fewer" : `Show all ${stats.length}`}
        </button>
      ) : null}
    </div>
  );
}

function Row({ row, showSource, onOpen }: { row: JournalRow; showSource: boolean; onOpen: () => void }) {
  const { trade } = row;
  const written = isJournaled(row);
  const note = row.note || row.buyNotes[0] || "";
  return (
    <div className="relative flex items-start gap-3 border-t border-line px-3 py-2.5 first:border-t-0 hover:bg-raise/50">
      <RowButton label={`${written ? "Edit" : "Write up"} ${trade.symbol} trade, ${pnl(trade.pnl)}`} onClick={onOpen} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{trade.symbol}</span>
        <span className="block text-xs tabular-nums text-faint">
          {[
            new Date(trade.time).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
            trade.holdMs != null ? `held ${holdLabel(trade.holdMs)}` : "",
            `${money(trade.cost)} in`,
            showSource ? trade.source : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <TagChips tags={row.own} muted={row.inherited} />
        {note ? <span className="mt-1 line-clamp-2 break-words text-xs text-muted">{note}</span> : null}
      </span>
      <span className="shrink-0 text-right">
        <span className={cn("block text-sm font-semibold tabular-nums", trade.pnl >= 0 ? "text-up" : "text-down")}>{pnl(trade.pnl)}</span>
        <span className={cn("block text-xs font-medium", written ? "text-faint" : "text-hot")}>{written ? "Edit" : "Write up"}</span>
      </span>
    </div>
  );
}
