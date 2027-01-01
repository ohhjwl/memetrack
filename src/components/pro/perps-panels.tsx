import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { chip, GoButton, NumberField, Tabs } from "@/components/pro/pro-parts";
import { parseAmount } from "@/lib/orders-core";
import { FILL_LABEL, HOUR_MS, isMemePerp, leverageOf, liquidationPrice, perpPrice, unrealized, type OrderBook, type PerpFill, type PerpMarket, type PerpPosition } from "@/lib/perps-core";
import type { PerpAccount } from "@/lib/use-perps";
import { cn, money, pct, pnl } from "@/lib/utils";

const dayMove = (market: PerpMarket) => (market.prevDay > 0 ? (market.mark / market.prevDay - 1) * 100 : 0);
const rate = (hourly: number) => `${hourly >= 0 ? "+" : ""}${(hourly * 100).toFixed(4)}%`;
const coins = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n >= 100 ? 1 : 5 });
const toneOf = (n: number) => (n >= 0 ? "text-up" : "text-down");

/* ---------- top bar ---------- */

function Stat({ label, title, tone, children }: { label: string; title?: string; tone?: string; children: string }) {
  return (
    <div className="shrink-0" title={title}>
      <dt className="text-[0.6875rem] text-faint">{label}</dt>
      <dd className={cn("text-xs font-semibold tabular-nums", tone)}>{children}</dd>
    </div>
  );
}

export function MarketBar({ market, now }: { market: PerpMarket; now: number }) {
  const left = Math.ceil((HOUR_MS - (now % HOUR_MS)) / 60_000);
  return (
    <section aria-label={`${market.coin} perp numbers`} className="no-scrollbar flex h-12 shrink-0 items-center gap-4 overflow-x-auto border-b border-line bg-panel px-3">
      <p className="shrink-0 text-sm font-bold">
        {market.coin}-PERP <span className="ml-1 rounded bg-raise px-1.5 py-0.5 text-[0.6875rem] font-semibold text-muted">{market.maxLev}x</span>
      </p>
      <p className="shrink-0 text-base font-bold tabular-nums">{perpPrice(market.mark)}</p>
      <dl className="flex items-center gap-4">
        <Stat label="24h" tone={toneOf(dayMove(market))}>
          {pct(dayMove(market))}
        </Stat>
        <Stat label="Oracle" title="The outside price that funding is worked out from">
          {perpPrice(market.oracle)}
        </Stat>
        <Stat label="Funding, hourly" tone={toneOf(market.funding)} title={market.funding >= 0 ? "Longs pay shorts this much of the position every hour" : "Shorts pay longs this much of the position every hour"}>
          {`${rate(market.funding)} in ${left}m`}
        </Stat>
        <Stat label="Open interest">{money(market.openInterest)}</Stat>
        <Stat label="24h volume">{money(market.volume)}</Stat>
      </dl>
    </section>
  );
}

/* ---------- market list ---------- */

type ListFilter = "all" | "memes" | "movers" | "funding";
const FILTERS: { id: ListFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "memes", label: "Memes" },
  { id: "movers", label: "Movers" },
  { id: "funding", label: "Funding" },
];

export function MarketList({ markets, coin, failed, onPick }: { markets: PerpMarket[]; coin: string; failed: boolean; onPick: (coin: string) => void }) {
  const [filter, setFilter] = useState<ListFilter>("all");
  const [query, setQuery] = useState("");
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = markets.filter((row) => !row.delisted && (filter !== "memes" || isMemePerp(row.coin)) && row.coin.toLowerCase().includes(q));
    const score = (row: PerpMarket) => (filter === "movers" ? Math.abs(dayMove(row)) : filter === "funding" ? Math.abs(row.funding) : row.volume);
    return list.sort((a, b) => score(b) - score(a));
  }, [markets, filter, query]);
  return (
    <section aria-label="Perp markets" className="flex min-h-0 flex-1 flex-col bg-panel">
      <Tabs label="Markets" tabs={FILTERS} value={filter} onChange={setFilter} />
      <label className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3 text-faint">
        <Search aria-hidden className="size-3.5" />
        <span className="sr-only">Find a market</span>
        <input value={query} onChange={(event) => setQuery(event.target.value.slice(0, 20))} placeholder="Find a market" className="w-full min-w-0 bg-transparent text-xs text-fg outline-none placeholder:text-faint focus-visible:shadow-none" />
      </label>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {rows.map((row) => (
          <li key={row.coin}>
            <button type="button" aria-current={row.coin === coin ? "true" : undefined} onClick={() => onPick(row.coin)} className={cn("flex w-full items-center gap-2 border-b border-line/50 px-3 py-2 text-left text-xs hover:bg-raise focus-visible:-outline-offset-2", row.coin === coin && "bg-raise")}>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">
                  {row.coin} <span className="font-normal text-faint">{row.maxLev}x</span>
                </span>
                <span className="block tabular-nums text-faint">{money(row.volume)}</span>
              </span>
              <span className="text-right tabular-nums">
                <span className="block font-semibold">{perpPrice(row.mark)}</span>
                {filter === "funding" ? <span className={cn("block", toneOf(row.funding))}>{rate(row.funding)}/h</span> : <span className={cn("block", toneOf(dayMove(row)))}>{pct(dayMove(row))}</span>}
              </span>
            </button>
          </li>
        ))}
        {rows.length ? null : <li className="p-4 text-center text-xs text-muted">{markets.length ? "No market matches." : failed ? "Perp prices aren't answering. Trying again…" : "Loading markets…"}</li>}
      </ul>
    </section>
  );
}

/* ---------- order book ---------- */

export function BookPanel({ book, failed, rows = 9 }: { book: OrderBook | null; failed: boolean; rows?: number }) {
  if (!book) return <p className="p-3 text-xs text-muted">{failed ? "The order book isn't answering. Trying again…" : "Loading order book…"}</p>;
  const total = (levels: OrderBook["bids"]) => {
    let sum = 0;
    return levels.slice(0, rows).map((level) => ({ ...level, sum: (sum += level.sz * level.px) }));
  };
  const asks = total(book.asks);
  const bids = total(book.bids);
  const top = Math.max(asks.at(-1)?.sum ?? 0, bids.at(-1)?.sum ?? 0, 1);
  const spread = book.asks[0].px - book.bids[0].px;
  const line = (level: (typeof asks)[number], side: "ask" | "bid") => (
    <li key={level.px} className="relative flex justify-between px-3 py-px text-[0.6875rem] tabular-nums">
      <span aria-hidden className={cn("absolute inset-y-0 right-0", side === "ask" ? "bg-down/15" : "bg-up/15")} style={{ width: `${(level.sum / top) * 100}%` }} />
      <span className={cn("relative", side === "ask" ? "text-down" : "text-up")}>{perpPrice(level.px)}</span>
      <span className="relative text-muted">{money(level.sum)}</span>
    </li>
  );
  return (
    <section aria-label="Order book" className="py-1.5">
      <p className="flex justify-between px-3 pb-1 text-[0.6875rem] text-faint">
        <span>Price</span>
        <span>Total up to here</span>
      </p>
      <ul aria-label="Sellers">{[...asks].reverse().map((level) => line(level, "ask"))}</ul>
      <p className="px-3 py-1 text-[0.6875rem] tabular-nums text-faint">
        Spread {perpPrice(spread)} ({((spread / book.asks[0].px) * 100).toFixed(3)}%)
      </p>
      <ul aria-label="Buyers">{bids.map((level) => line(level, "bid"))}</ul>
    </section>
  );
}

/* ---------- account ---------- */

export type AccountTab = "positions" | "orders" | "history";
type Act = (action: Parameters<PerpAccount["act"]>[0], done: string) => Promise<boolean>;
const th = "px-3 py-1.5 text-left font-normal text-faint";
const td = "px-3 py-2 align-top tabular-nums";

export function AccountTabs({ account, markets, tab, onTab, onAct, onPick }: { account: PerpAccount; markets: Map<string, PerpMarket>; tab: AccountTab; onTab: (tab: AccountTab) => void; onAct: Act; onPick: (coin: string) => void }) {
  const book = account.state?.book;
  const count = (n: number | undefined) => (n ? ` (${n})` : "");
  const tabs: { id: AccountTab; label: string }[] = [
    { id: "positions", label: `Positions${count(book?.positions.length)}` },
    { id: "orders", label: `Limit orders${count(book?.orders.length)}` },
    { id: "history", label: "History" },
  ];
  const empty = !account.state ? (account.failed ? "Your perps account isn't answering. Trying again…" : "Loading your account…") : null;
  return (
    <section aria-label="Your paper perps" className="flex min-h-0 flex-1 flex-col bg-panel">
      <Tabs label="Your paper perps" tabs={tabs} value={tab} onChange={onTab} />
      {account.state?.stuck.length ? (
        <p role="status" className="border-b border-line px-3 py-1.5 text-xs text-hot">
          {account.state.stuck.join(", ")} prices aren't answering. Stops and liquidations there are worked out once they do.
        </p>
      ) : null}
      <div className="min-h-0 flex-1 overflow-auto">
        {empty ? (
          <p className="p-4 text-sm text-muted">{empty}</p>
        ) : tab === "positions" ? (
          book!.positions.length ? (
            <ul>
              {book!.positions.map((pos) => (
                <Position key={pos.id} pos={pos} market={markets.get(pos.coin) ?? null} busy={account.busy} onAct={onAct} onPick={onPick} />
              ))}
            </ul>
          ) : (
            <p className="p-4 text-sm text-muted">No open positions. Pick long if you think the price will rise, short if you think it will fall.</p>
          )
        ) : tab === "orders" ? (
          book!.orders.length ? (
            <table className="w-full whitespace-nowrap text-xs">
              <thead>
                <tr>
                  {["Market", "Limit price", "Size", "Margin held", ""].map((label) => (
                    <th key={label} scope="col" className={th}>
                      {label || <span className="sr-only">Cancel</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {book!.orders.map((row) => (
                  <tr key={row.id} className="border-t border-line/50">
                    <td className={td}>
                      <Name coin={row.coin} side={row.side} onPick={onPick} />
                    </td>
                    <td className={td}>{perpPrice(row.price)}</td>
                    <td className={td}>{money(row.size * row.price)}</td>
                    <td className={td}>{money(row.margin)}</td>
                    <td className={cn(td, "text-right")}>
                      <button type="button" disabled={account.busy} onClick={() => void onAct({ kind: "cancel", id: row.id }, `${row.coin} limit cancelled`)} className={chip(false, "disabled:opacity-40")}>
                        Cancel
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="p-4 text-sm text-muted">No limit orders waiting.</p>
          )
        ) : account.state!.fills.length ? (
          <History fills={account.state!.fills} onPick={onPick} />
        ) : (
          <p className="p-4 text-sm text-muted">Trades show here once you make one.</p>
        )}
      </div>
    </section>
  );
}

function Name({ coin, side, onPick }: { coin: string; side: "long" | "short"; onPick: (coin: string) => void }) {
  return (
    <button type="button" onClick={() => onPick(coin)} className="font-semibold hover:underline">
      {coin} <span className={side === "long" ? "text-up" : "text-down"}>{side === "long" ? "Long" : "Short"}</span>
    </button>
  );
}

function History({ fills, onPick }: { fills: PerpFill[]; onPick: (coin: string) => void }) {
  return (
    <table className="w-full whitespace-nowrap text-xs">
      <thead>
        <tr>
          {["Time", "Market", "What", "Price", "Size", "Fee", "Result, all costs in"].map((label) => (
            <th key={label} scope="col" className={th}>
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {fills.map((fill) => (
          <tr key={fill.id} className="border-t border-line/50">
            <td className={cn(td, "text-muted")}>{new Date(fill.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</td>
            <td className={td}>
              <Name coin={fill.coin} side={fill.side} onPick={onPick} />
            </td>
            <td className={cn(td, fill.kind === "liq" && "font-semibold text-down")}>{FILL_LABEL[fill.kind]}</td>
            <td className={td}>{perpPrice(fill.price)}</td>
            <td className={td}>{money(fill.size * fill.price)}</td>
            <td className={td}>${fill.fee.toFixed(2)}</td>
            <td className={cn(td, fill.pnl != null && toneOf(fill.pnl))}>{fill.pnl == null ? "—" : pnl(fill.pnl)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Position({ pos, market, busy, onAct, onPick }: { pos: PerpPosition; market: PerpMarket | null; busy: boolean; onAct: Act; onPick: (coin: string) => void }) {
  const [editing, setEditing] = useState(false);
  const mark = market?.mark ?? pos.entry;
  const open = unrealized(pos, mark);
  const liq = market ? liquidationPrice(pos, market.tiers) : null;
  const away = liq != null ? Math.abs(liq / mark - 1) * 100 : null;
  const lev = leverageOf(pos, mark);
  const facts: [string, string, string?][] = [
    ["Size", `${money(pos.size * mark)} (${coins(pos.size)})`],
    ["Entry", perpPrice(pos.entry)],
    ["Mark", market ? perpPrice(mark) : "—"],
    ["Liquidation", liq == null ? "None" : `${perpPrice(liq)} (${away!.toFixed(1)}% away)`, away != null && away < 5 ? "text-down" : undefined],
    ["Margin", `$${pos.margin.toFixed(2)}`],
    [pos.funding < 0 ? "Funding received" : "Funding paid", `$${Math.abs(pos.funding).toFixed(2)}`],
    ["TP / SL", `${pos.tp != null ? perpPrice(pos.tp) : "—"} / ${pos.sl != null ? perpPrice(pos.sl) : "—"}`],
  ];
  return (
    <li className="border-b border-line px-3 py-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Name coin={pos.coin} side={pos.side} onPick={onPick} />
        <span className="rounded bg-raise px-1.5 py-0.5 font-semibold tabular-nums text-muted">{Number.isFinite(lev) ? `${lev.toFixed(lev < 10 ? 1 : 0)}x` : "At risk"}</span>
        <span className={cn("font-semibold tabular-nums", toneOf(open))}>
          {pnl(open)} ({pct(pos.margin > 0 ? (open / pos.margin) * 100 : 0)})
        </span>
        <span className="ml-auto flex flex-wrap gap-1">
          <button type="button" aria-expanded={editing} onClick={() => setEditing(!editing)} className={chip(editing)}>
            TP / SL, margin
          </button>
          {[25, 50, 100].map((share) => (
            <button key={share} type="button" disabled={busy} aria-label={`Close ${share}% of ${pos.coin} ${pos.side}`} onClick={() => void onAct({ kind: "close", id: pos.id, fraction: share / 100 }, share === 100 ? `${pos.coin} ${pos.side} closed` : `Closed ${share}% of ${pos.coin}`)} className="h-7 rounded-md bg-down/15 px-2 font-semibold tabular-nums text-down hover:bg-down/25 disabled:opacity-40">
              {share === 100 ? "Close" : `${share}%`}
            </button>
          ))}
        </span>
      </div>
      <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5">
        {facts.map(([label, value, tone]) => (
          <div key={label}>
            <dt className="text-[0.6875rem] text-faint">{label}</dt>
            <dd className={cn("tabular-nums", tone)}>{value}</dd>
          </div>
        ))}
      </dl>
      {editing ? <EditPosition pos={pos} busy={busy} onAct={onAct} onDone={() => setEditing(false)} /> : null}
    </li>
  );
}

function EditPosition({ pos, busy, onAct, onDone }: { pos: PerpPosition; busy: boolean; onAct: Act; onDone: () => void }) {
  const [tp, setTp] = useState(pos.tp ? String(pos.tp) : "");
  const [sl, setSl] = useState(pos.sl ? String(pos.sl) : "");
  const [usd, setUsd] = useState("");
  const more = parseAmount(usd);
  return (
    <div className="mt-3 grid max-w-xl gap-3 sm:grid-cols-2">
      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <NumberField label="Take profit price" value={tp} onChange={setTp} placeholder="None" />
          <NumberField label="Stop loss price" value={sl} onChange={setSl} placeholder="None" />
        </div>
        <button type="button" disabled={busy} onClick={() => void onAct({ kind: "exits", id: pos.id, tp: parseAmount(tp) || null, sl: parseAmount(sl) || null }, "Take profit and stop loss saved").then((ok) => ok && onDone())} className={chip(true, "disabled:opacity-40")}>
          Save TP / SL
        </button>
      </div>
      <div className="space-y-2">
        <NumberField label="Add margin (moves liquidation away)" value={usd} onChange={setUsd} unit="$" placeholder="0" />
        <button type="button" disabled={busy || !more} onClick={() => void onAct({ kind: "margin", id: pos.id, usd: more }, `${money(more)} margin added`).then((ok) => ok && onDone())} className={chip(true, "disabled:opacity-40")}>
          Add margin
        </button>
      </div>
    </div>
  );
}

/** Two presses, because it wipes the history. */
export function ResetPerps({ account }: { account: PerpAccount }) {
  const [asked, setAsked] = useState(false);
  if (!asked)
    return (
      <button type="button" onClick={() => setAsked(true)} className="text-xs text-faint underline hover:text-fg">
        Start over with $10,000
      </button>
    );
  return (
    <div className="space-y-2 rounded-lg border border-line p-2.5 text-xs">
      <p className="text-muted">This closes everything and clears your perps history. It can't be undone.</p>
      <GoButton tone="down" onClick={() => void account.reset().finally(() => setAsked(false))}>
        Start over
      </GoButton>
      <button type="button" onClick={() => setAsked(false)} className="w-full py-1 text-muted hover:text-fg">
        Keep my account
      </button>
    </div>
  );
}
