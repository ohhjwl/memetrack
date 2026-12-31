import { useState } from "react";
import { JournalButton, TagChips } from "@/components/journal-parts";
import { Pills } from "@/components/pnl-calendar";
import { ShareCardButton } from "@/components/share-card";
import { chainLabel } from "@/lib/chains";
import type { EquityPoint, Fill } from "@/lib/paper";
import { downloadPnlCard } from "@/lib/pnl-card";
import { bookRisk, equityStats, spanText, type PositionDetail, type StopAt } from "@/lib/position-detail-core";
import type { JournalEntries, JournalTarget } from "@/lib/trade-journal-core";
import { cn, money, pct, pnl, price } from "@/lib/utils";

/** The detailed parts of Portfolio: where the paper book sits, each position's make-up, and the fill log. */

const share = (fraction: number) => `${(fraction * 100).toFixed(fraction > 0 && fraction < 0.1 ? 1 : 0)}%`;
const tone = (value: number) => (Math.abs(value) < 0.005 ? "text-muted" : value > 0 ? "text-up" : "text-down");
const SLICES = ["bg-hot", "bg-up", "bg-pay", "bg-muted"];

/** Cash against coins, the biggest positions, and what the stop losses leave at risk. */
export function BookBreakdown({ rows, names, cash, stops }: { rows: PositionDetail[]; names: Record<string, string>; cash: number; stops: Record<string, StopAt | undefined> }) {
  if (!rows.length) return null;
  const risk = bookRisk(rows, cash, stops);
  const top = rows.slice(0, SLICES.length - 1);
  const rest = rows.slice(top.length);
  const slices = [
    ...top.map((row, i) => ({ id: row.tokenId, label: names[row.tokenId] ?? "Coin", value: row.value, share: row.share, color: SLICES[i] })),
    ...(rest.length ? [{ id: "rest", label: `${rest.length} more`, value: rest.reduce((sum, row) => sum + row.value, 0), share: rest.reduce((sum, row) => sum + row.share, 0), color: SLICES[SLICES.length - 1] }] : []),
    { id: "cash", label: "Cash", value: cash, share: risk.cashShare, color: "bg-chip" },
  ];
  const biggest = rows[0];
  return (
    <section aria-label="Where the paper book sits" className="rounded-2xl border border-line bg-panel p-3 sm:p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold tracking-tight">Where the book sits</h3>
        <span className="text-xs text-faint tabular-nums">
          {money(risk.invested)} in {rows.length} {rows.length === 1 ? "coin" : "coins"}
        </span>
      </div>
      <div aria-hidden className="mt-3 flex h-2.5 gap-0.5 overflow-hidden rounded-full">
        {slices.map((slice) => (
          <span key={slice.id} className={slice.color} style={{ width: `${slice.share * 100}%` }} />
        ))}
      </div>
      <ul className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1.5 text-xs tabular-nums">
        {slices.map((slice) => (
          <li key={slice.id} className="flex items-center gap-1.5">
            <span aria-hidden className={cn("size-2 rounded-full", slice.color)} />
            <span className="font-medium">{slice.label}</span>
            <span className="text-muted">{share(slice.share)}</span>
            <span className="text-faint">{money(slice.value)}</span>
          </li>
        ))}
      </ul>
      <dl className="mt-3 grid gap-x-6 gap-y-2 border-t border-line pt-3 text-xs sm:grid-cols-3">
        <div>
          <dt className="text-faint">Biggest position</dt>
          <dd className={cn("mt-0.5 font-semibold", biggest.share >= 0.25 && "text-down")}>
            {names[biggest.tokenId] ?? "Coin"}, {share(biggest.share)} of the book
          </dd>
        </div>
        <div>
          <dt className="text-faint">With a stop loss</dt>
          <dd className="mt-0.5 font-semibold">
            {risk.withStop} of {risk.positions}
          </dd>
        </div>
        <div>
          <dt className="text-faint">If every stop hits</dt>
          <dd className="mt-0.5 font-semibold tabular-nums">
            {risk.stopLossUsd == null ? "No stops set" : risk.stopLossUsd > 0 ? <span className="text-down">-{money(risk.stopLossUsd)} from here</span> : "Nothing more to lose"}
          </dd>
        </div>
      </dl>
    </section>
  );
}

/** High, low and biggest drop of the equity curve, under the chart. */
export function EquityFacts({ curve }: { curve: EquityPoint[] }) {
  const stats = equityStats(curve);
  if (!stats) return null;
  const rows = [
    { label: "High", value: money(stats.high) },
    { label: "Low", value: money(stats.low) },
    { label: "Biggest drop", value: stats.drop > 0 ? `-${money(stats.drop)} (${stats.dropPct.toFixed(1)}%)` : "None" },
    { label: "Covers", value: spanText(stats.to - stats.from) },
  ];
  return (
    <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-line pt-2.5 text-xs sm:grid-cols-4">
      {rows.map((row) => (
        <div key={row.label}>
          <dt className="text-faint">{row.label}</dt>
          <dd className="mt-0.5 font-semibold tabular-nums">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The numbers under one position's name. */
export function PositionFacts({ row, chain }: { row: PositionDetail; chain: string }) {
  const facts = [
    { label: "Worth now", value: row.priced ? money(row.value) : "No price" },
    { label: "Paid", value: money(row.cost) },
    { label: "Return", value: row.priced ? pct(row.pnlPct) : "—", className: row.priced ? tone(row.pnl) : undefined },
    { label: "Share of book", value: share(row.share) },
    { label: "Break-even", value: price(row.avg) },
    { label: "Price now", value: row.priced ? price(row.mark) : "—" },
    { label: "Held", value: row.openedAt ? spanText(Date.now() - row.openedAt) : "—" },
    row.sells > 0
      ? { label: "Banked so far", value: pnl(row.banked), className: tone(row.banked) }
      : { label: "Buys", value: row.buys > 0 ? String(row.buys) : "—" },
  ];
  return (
    <dl aria-label={`Position on ${chainLabel(chain)}`} className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-xs min-[420px]:grid-cols-4">
      {facts.map((fact) => (
        <div key={fact.label} className="min-w-0">
          <dt className="text-faint">{fact.label}</dt>
          <dd className={cn("mt-0.5 truncate font-semibold tabular-nums", fact.className)}>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

const SOURCE_TEXT: Record<Fill["source"], string> = { quick: "", copy: "Copy trade", wallet: "Wallet copy", tp: "Take profit", sl: "Stop loss", limit: "Limit order", snipe: "Sniper", recurring: "Recurring buy" };
const PAGE = 12;

/** Every saved paper fill, newest first, with price, time and how it was placed. */
export type FillJournal = { entries: JournalEntries; targets: Map<string, JournalTarget>; onOpen: (target: JournalTarget) => void };

export function FillLog({ fills, journal }: { fills: Fill[]; journal: FillJournal }) {
  const [side, setSide] = useState<"all" | "buy" | "sell">("all");
  const [shown, setShown] = useState(PAGE);
  const rows = side === "all" ? fills : fills.filter((fill) => fill.side === side);
  const bought = rows.reduce((sum, fill) => sum + (fill.side === "buy" ? fill.usd : 0), 0);
  const sold = rows.reduce((sum, fill) => sum + (fill.side === "sell" ? fill.usd : 0), 0);
  return (
    <section className="rounded-2xl border border-line bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div>
          <h3 className="text-sm font-semibold tracking-tight">
            Fills <span className="font-normal text-faint tabular-nums">{rows.length}</span>
          </h3>
          {rows.length ? (
            <p className="text-xs text-faint tabular-nums">
              {[bought > 0 ? `${money(bought)} bought` : "", sold > 0 ? `${money(sold)} sold` : ""].filter(Boolean).join(" · ")}
            </p>
          ) : null}
        </div>
        {fills.length ? (
          <Pills
            label="Which fills"
            value={side}
            options={[
              { id: "all", label: "All" },
              { id: "buy", label: "Buys" },
              { id: "sell", label: "Sells" },
            ]}
            onChange={(next) => {
              setSide(next);
              setShown(PAGE);
            }}
          />
        ) : null}
      </div>
      {rows.length === 0 ? <p className="px-3 pb-3 text-sm text-muted">{fills.length ? `No ${side === "buy" ? "buys" : "sells"} yet.` : "Buys and sells land here."}</p> : null}
      {rows.slice(0, shown).map((fill) => (
        <FillRow key={fill.id} fill={fill} journal={journal} />
      ))}
      {rows.length > shown ? (
        <button type="button" onClick={() => setShown((n) => n + 24)} className="h-10 w-full border-t border-line text-sm font-medium text-muted hover:bg-raise hover:text-fg">
          Show {Math.min(24, rows.length - shown)} more
        </button>
      ) : null}
    </section>
  );
}

function FillRow({ fill, journal }: { fill: Fill; journal: FillJournal }) {
  const target = journal.targets.get(fill.id);
  const written = target ? journal.entries[target.key] : undefined;
  const sell = fill.side === "sell";
  const entry = sell && fill.qty > 0 ? (fill.usd - fill.pnl) / fill.qty : fill.price;
  const change = sell && entry > 0 ? ((fill.price - entry) / entry) * 100 : 0;
  const when = new Date(fill.time).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <div className="flex items-center gap-3 border-t border-line px-3 py-2 text-sm">
      <span className={cn("w-10 shrink-0 rounded-md py-1 text-center text-xs font-semibold", sell ? "bg-down/12 text-down" : "bg-up/12 text-up")}>{sell ? "Sell" : "Buy"}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{fill.symbol}</span>
        <span className="block text-xs text-faint tabular-nums">
          {[`${when} at ${price(fill.price)}`, SOURCE_TEXT[fill.source]].filter(Boolean).join(" · ")}
        </span>
        {written ? <TagChips tags={written.tags} /> : null}
        {written?.note ? <span className="mt-0.5 line-clamp-2 break-words text-xs text-muted">{written.note}</span> : null}
      </span>
      <span className="shrink-0 text-right tabular-nums">
        <span className="block font-semibold">{money(fill.usd)}</span>
        {sell ? (
          <span className={cn("block text-xs", tone(fill.pnl))}>
            {pnl(fill.pnl)} ({pct(change)})
          </span>
        ) : null}
      </span>
      {target ? <JournalButton target={target} entries={journal.entries} onOpen={journal.onOpen} /> : null}
      {sell ? (
        <ShareCardButton
          target={{ kind: "trade", fillId: fill.id, symbol: fill.symbol }}
          fallback={() => downloadPnlCard({ symbol: fill.symbol, entry, mark: fill.price, pnlUsd: fill.pnl, pct: change, label: "Closed" })}
        />
      ) : null}
    </div>
  );
}
