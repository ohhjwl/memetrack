import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronDown, Copy, LineChart, Search, Star } from "lucide-react";
import { ChainChip } from "@/components/chain-chip";
import { CoinMark } from "@/components/coin-mark";
import { CALL_KINDS } from "@/lib/callouts-core";
import { chainLabel } from "@/lib/chains";
import type { Token } from "@/lib/market";
import { CALLS_KEY, callBoard, filterCalls, parseCalls, scoreCall, type CallShow, type CallSort, type SavedCall, type ScoredCall } from "@/lib/callouts-stats-core";
import { cn, money, pct, price } from "@/lib/utils";

const PREFS_KEY = "mt-callouts-page";
/** The live feed re-prices and saves its calls every 15 s; this picks those changes up. */
const READ_MS = 4_000;

const SHOWS: { id: CallShow; label: string }[] = [
  { id: "all", label: "All" },
  { id: "up", label: "Up since" },
  { id: "down", label: "Down since" },
  { id: "starred", label: "Starred" },
];
const SORTS: { id: CallSort; label: string }[] = [
  { id: "newest", label: "Newest" },
  { id: "best", label: "Best since call" },
  { id: "worst", label: "Worst since call" },
  { id: "move", label: "Biggest 1h move" },
  { id: "volume", label: "Most volume" },
];
const KINDS: Record<string, string> = Object.fromEntries(Object.entries(CALL_KINDS).map(([id, kind]) => [id, kind.label]));

const signed = (value: number | null) => (value === null ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(Math.abs(value) >= 100 ? 0 : 1)}%`);
const tone = (value: number | null) => (!value ? "text-muted" : value > 0 ? "text-up" : "text-down");

function ago(ts: number) {
  const mins = Math.round((Date.now() - ts) / 60_000);
  if (mins < 1) return "just now";
  return mins < 60 ? `${mins}m ago` : `${Math.round(mins / 60)}h ago`;
}

function readText() {
  try {
    return localStorage.getItem(CALLS_KEY) ?? "";
  } catch {
    return "";
  }
}

function useSavedCalls(): SavedCall[] {
  const [text, setText] = useState("");
  useEffect(() => {
    const read = () => setText(readText());
    read();
    const timer = window.setInterval(read, READ_MS);
    window.addEventListener("storage", read);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("storage", read);
    };
  }, []);
  return useMemo(() => parseCalls(text), [text]);
}

function Figure({ label, value, hint, valueClass }: { label: string; value: string; hint?: ReactNode; valueClass?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-faint">{label}</dt>
      <dd className={cn("mt-0.5 truncate font-display text-xl font-bold tracking-tight tabular-nums", valueClass)}>{value}</dd>
      {hint ? <dd className="mt-0.5 truncate text-xs text-muted tabular-nums">{hint}</dd> : null}
    </div>
  );
}

export type CalloutActions = {
  onPick: (token: Token) => void;
  onStar: (token: Token) => void;
  onCopy: (address: string) => void;
  /** Paper buy at the live price. Null when paper trading is off. */
  onPaperBuy: ((token: Token, usd: number) => void) | null;
  sizes: number[];
};

/** Callouts page: how the calls did, every call with its detail, and the live feed beside them. */
export function CalloutsView({ tokens, starred, feed, ...actions }: CalloutActions & { tokens: Token[]; starred: string[]; feed: ReactNode }) {
  const calls = useSavedCalls();
  const [show, setShow] = useState<CallShow>("all");
  const [sort, setSort] = useState<CallSort>("newest");
  const [chain, setChain] = useState("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || "null") as { show?: string; sort?: string } | null;
      if (SHOWS.some((item) => item.id === saved?.show)) setShow(saved!.show as CallShow);
      if (SORTS.some((item) => item.id === saved?.sort)) setSort(saved!.sort as CallSort);
    } catch {
      /* defaults */
    }
  }, []);
  function remember(next: { show?: CallShow; sort?: CallSort }) {
    if (next.show) setShow(next.show);
    if (next.sort) setSort(next.sort);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ show, sort, ...next }));
    } catch {
      /* lasts for this visit */
    }
  }

  const live = useMemo(() => new Map(tokens.map((token) => [token.id, token])), [tokens]);
  const scored = useMemo(() => calls.map((call) => scoreCall(call, live.get(call.id))), [calls, live]);
  const board = useMemo(() => callBoard(scored), [scored]);
  const stars = useMemo(() => new Set(starred), [starred]);
  const rows = filterCalls(scored, { show, sort, query, chain, starred: stars });
  const chains = [...new Set(calls.map((call) => call.token.chain))];

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-4">
        <div>
          <h2 className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">Callouts</h2>
          <p className="text-sm text-muted">Coins MemeTrack flagged for a big move, and what happened after. Calls are made while a desk is open on this device and kept for 24 hours.</p>
        </div>

        <section aria-label="Scoreboard" className="rounded-2xl border border-line bg-panel p-4 sm:p-5">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3 lg:grid-cols-6">
            <Figure label="Calls" value={String(board.calls)} hint="last 24 hours" />
            <Figure label="Up since the call" value={board.hitRate === null ? "—" : `${Math.round(board.hitRate)}%`} hint={`${board.up} of ${board.scored}`} />
            <Figure label="Middle call" value={signed(board.median)} valueClass={tone(board.median)} hint={`average ${signed(board.average)}`} />
            <Figure label="Best" value={signed(board.best?.since ?? null)} valueClass={tone(board.best?.since ?? null)} hint={board.best?.since ? board.best.token.symbol : undefined} />
            <Figure label="Worst" value={signed(board.worst?.since ?? null)} valueClass={tone(board.worst?.since ?? null)} hint={board.worst?.since ? board.worst.token.symbol : undefined} />
            <Figure
              label="$100 on each"
              value={board.evenStake ? `$${Math.round(board.evenStake.now).toLocaleString()}` : "—"}
              valueClass={board.evenStake ? tone(board.evenStake.now - board.evenStake.put) : undefined}
              hint={board.evenStake ? `from $${board.evenStake.put.toLocaleString()}` : undefined}
            />
          </dl>
          <p className="mt-4 text-xs leading-relaxed text-faint">
            Measured from the market cap at the call to now, before fees and slippage. A call is a fast mover, not a recommendation: many were already up a lot when they were called.
          </p>
        </section>

        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_21rem]">
          <section aria-label="All calls" className="overflow-hidden rounded-2xl border border-line bg-panel">
            <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
              <div role="group" aria-label="Show calls" className="flex gap-1">
                {SHOWS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={show === item.id}
                    onClick={() => remember({ show: item.id })}
                    className={cn("h-8 rounded-full px-3 text-xs font-medium", show === item.id ? "bg-hot text-bg" : "text-muted hover:bg-raise hover:text-fg")}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <label className="relative ml-auto min-w-28 flex-1 sm:max-w-44">
                <span className="sr-only">Find a call by coin</span>
                <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Coin" className="h-8 w-full rounded-full border border-line bg-raise pl-8 pr-3 text-xs outline-none" />
              </label>
              {chains.length > 1 ? (
                <select value={chain} onChange={(event) => setChain(event.target.value)} aria-label="Chain" className="h-8 rounded-full border border-line bg-raise px-3 text-xs outline-none">
                  <option value="all">All chains</option>
                  {chains.map((id) => (
                    <option key={id} value={id}>
                      {chainLabel(id)}
                    </option>
                  ))}
                </select>
              ) : null}
              <select value={sort} onChange={(event) => remember({ sort: event.target.value as CallSort })} aria-label="Sort calls" className="h-8 rounded-full border border-line bg-raise px-3 text-xs outline-none">
                {SORTS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
            {rows.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-muted">{calls.length ? "No calls match these filters." : "Watching for big movers. The first calls show up here within a minute."}</p>
            ) : (
              <ul>
                {rows.map((row) => (
                  <CallRow key={row.key} row={row} open={open === row.key} starred={stars.has(row.id)} onToggle={() => setOpen(open === row.key ? null : row.key)} {...actions} />
                ))}
              </ul>
            )}
          </section>
          <div className="flex h-[36rem] min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-panel lg:sticky lg:top-0 lg:h-[min(44rem,calc(100dvh-13rem))]">{feed}</div>
        </div>
      </div>
    </div>
  );
}

function CallRow({ row, open, starred, onToggle, ...actions }: CalloutActions & { row: ScoredCall; open: boolean; starred: boolean; onToggle: () => void }) {
  const id = `call-${row.key.replace(/[^a-zA-Z0-9]/g, "-")}`;
  const { token } = row;
  return (
    <li className="border-b border-line/60 last:border-b-0">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-raise focus-visible:-outline-offset-2">
        <CoinMark token={token} className="size-9" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-sm font-semibold">{token.symbol}</span>
            <ChainChip chain={token.chain} />
            {row.kind && KINDS[row.kind] ? <span className="shrink-0 rounded bg-chip px-1.5 text-[0.6875rem] font-medium text-muted">{KINDS[row.kind]}</span> : null}
          </span>
          <span className="block truncate text-xs text-faint tabular-nums">
            {ago(row.at)}
            {row.mcAt > 0 ? ` at ${money(row.mcAt)}` : ""}
          </span>
        </span>
        <span className="hidden w-20 text-right text-xs tabular-nums sm:block">
          <span className="block text-sm font-medium text-fg">{money(row.mcNow)}</span>
          <span className="text-faint">MC now</span>
        </span>
        <span className="w-20 text-right tabular-nums">
          <span className={cn("block text-sm font-semibold", tone(row.since))}>{signed(row.since)}</span>
          <span className="text-xs text-faint">since call</span>
        </span>
        <ChevronDown aria-hidden className={cn("size-4 shrink-0 text-faint transition-transform", open && "rotate-180")} />
      </button>
      {open ? <CallDetail id={id} row={row} starred={starred} {...actions} /> : null}
    </li>
  );
}

function CallDetail({ id, row, starred, onPick, onStar, onCopy, onPaperBuy, sizes }: CalloutActions & { id: string; row: ScoredCall; starred: boolean }) {
  const { token } = row;
  const trades = token.buys24 + token.sells24;
  const facts: [string, string, string?][] = [
    ["Best since call", signed(row.best), row.peakMc && row.peakAt ? `${money(row.peakMc)} ${ago(row.peakAt)}` : undefined],
    ["Worst since call", signed(row.worst), row.lowMc ? money(row.lowMc) : undefined],
    ["Price", price(token.price), `${pct(token.change.m5)} in 5m`],
    ["Last hour", signed(token.change.h1), row.snap?.h1 !== undefined ? `${signed(row.snap.h1)} at the call` : undefined],
    ["24 hours", signed(token.change.h24)],
    ["Volume 24h", money(token.volume)],
    ["Liquidity", token.liquidity > 0 ? money(token.liquidity) : "—", row.snap?.liquidity ? `${money(row.snap.liquidity)} at the call` : undefined],
    ["Buys", trades ? `${Math.round((token.buys24 / trades) * 100)}%` : "—", trades ? `of ${trades.toLocaleString()} trades` : undefined],
  ];
  return (
    <div id={id} className="bg-raise/50 px-3 pb-4 pt-3">
      {token.description ? <p className="mb-3 text-sm leading-relaxed text-muted">{token.description}</p> : null}
      {row.path && row.path.length > 2 ? <PathLine row={row} /> : null}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
        {facts.map(([label, value, hint]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-faint">{label}</dt>
            <dd className="mt-0.5 truncate text-sm font-semibold tabular-nums">{value}</dd>
            {hint ? <dd className="truncate text-xs text-muted tabular-nums">{hint}</dd> : null}
          </div>
        ))}
      </dl>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => onPick(token)} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-hot px-4 text-sm font-semibold text-bg hover:brightness-105">
          <LineChart aria-hidden className="size-4" />
          Open chart
        </button>
        {onPaperBuy
          ? sizes.slice(0, 2).map((usd) => (
              <button key={usd} type="button" onClick={() => onPaperBuy(token, usd)} className="h-9 rounded-full border border-line px-3.5 text-sm font-medium hover:bg-chip">
                Paper buy ${usd.toLocaleString()}
              </button>
            ))
          : null}
        <button type="button" aria-pressed={starred} onClick={() => onStar(token)} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3.5 text-sm font-medium hover:bg-chip">
          <Star aria-hidden className={cn("size-4", starred && "text-hot")} fill={starred ? "currentColor" : "none"} />
          {starred ? "Starred" : "Star"}
        </button>
        <button type="button" onClick={() => onCopy(token.address)} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3.5 text-sm font-medium hover:bg-chip">
          <Copy aria-hidden className="size-4" />
          Copy address
        </button>
      </div>
    </div>
  );
}

/** Market cap since the call, with the call's level as the dashed line. */
function PathLine({ row }: { row: ScoredCall }) {
  const points = row.path!;
  const values = [...points.map((point) => point[1]), row.mcAt];
  const lo = Math.min(...values);
  const span = Math.max(...values) - lo || 1;
  const t0 = points[0][0];
  const time = points[points.length - 1][0] - t0 || 1;
  const y = (value: number) => 46 - ((value - lo) / span) * 42;
  const line = points.map(([t, value]) => `${(((t - t0) / time) * 300).toFixed(1)},${y(value).toFixed(1)}`).join(" ");
  return (
    <svg viewBox="0 0 300 50" preserveAspectRatio="none" role="img" aria-label={`Market cap since the call, ${signed(row.since)}`} className="mb-3 h-16 w-full">
      <line x1="0" x2="300" y1={y(row.mcAt)} y2={y(row.mcAt)} stroke="var(--color-faint)" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
      <polyline points={line} fill="none" stroke={(row.since ?? 0) >= 0 ? "var(--color-up)" : "var(--color-down)"} strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
