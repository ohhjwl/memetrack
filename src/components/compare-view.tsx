import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link2, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";
import { ChainChip } from "@/components/chain-chip";
import { CoinMark } from "@/components/coin-mark";
import { CompareChart } from "@/components/compare-chart";
import { WINDOWS } from "@/lib/coin-detail-core";
import { compareGroups, compareLink, headlines, HUES, isComparable, isPicked, MAX_COMPARE, type Cell, type CoinFacts, type Picked, type SpanId } from "@/lib/coin-compare-core";
import { searchTokens, type Token, type WindowKey } from "@/lib/market";
import { useCoinFacts } from "@/lib/use-coin-compare";
import { useTokensById } from "@/lib/use-watch-alerts";
import { cn, money } from "@/lib/utils";

const TONE = { up: "text-up", down: "text-down", hot: "text-hot" } as const;

/** Search any coin, or pick one of the suggestions. */
function CoinPicker({ picks, suggestions, onPick, focus }: { picks: Picked[]; suggestions: Token[]; onPick: (token: Token) => void; focus: boolean }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; tokens: Token[]; failed: boolean } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const q = query.trim();

  useEffect(() => {
    if (focus) input.current?.focus();
  }, [focus]);

  useEffect(() => {
    if (q.length < 2) return;
    // A slow answer to an earlier search must never replace the current one.
    let stop = false;
    const timer = window.setTimeout(() => {
      searchTokens(q).then(
        (tokens) => !stop && setFound({ query: q, tokens, failed: false }),
        () => !stop && setFound({ query: q, tokens: [], failed: true }),
      );
    }, 280);
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [q]);

  const typing = q.length >= 2;
  const answer = typing && found?.query === q ? found : null;
  const rows = (typing ? (answer?.tokens ?? []) : suggestions).filter((token) => isComparable(token.id) && !isPicked(picks, token.id)).slice(0, 8);
  const note = typing && !answer ? "Searching…" : answer?.failed ? "Search isn't answering right now. Try again in a moment." : answer && !rows.length ? "No other coins match that." : null;
  return (
    <section aria-label="Add a coin" className="rounded-2xl border border-line bg-panel p-4">
      <label className="flex h-11 items-center gap-2 rounded-xl border border-line bg-raise px-3 focus-within:border-faint">
        <Search aria-hidden className="size-4 shrink-0 text-faint" />
        <span className="sr-only">Search for a coin to compare</span>
        <input ref={input} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name, ticker or address" className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-faint sm:text-sm" />
      </label>
      {typing ? null : rows.length ? <h3 className="mt-3 text-xs font-medium text-muted">Recent, starred and trending</h3> : null}
      <p role="status" className={cn("text-sm text-muted", note && "mt-3")}>
        {note}
      </p>
      {rows.length ? (
        <ul className="mt-2 grid gap-1 sm:grid-cols-2 lg:grid-cols-4">
          {rows.map((token) => (
            <li key={token.id}>
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  onPick(token);
                }}
                aria-label={`Add ${token.symbol}, ${token.name}, ${money(token.marketCap)} market cap`}
                className="flex w-full items-center gap-2.5 rounded-xl p-2 text-left hover:bg-raise"
              >
                <CoinMark token={token} className="size-8" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-semibold">{token.symbol}</span>
                    <ChainChip chain={token.chain} />
                  </span>
                  <span className="block truncate text-xs text-faint tabular-nums">{money(token.marketCap)} MC</span>
                </span>
                <Plus aria-hidden className="size-4 shrink-0 text-muted" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function Value({ cell, best, symbol }: { cell: Cell; best: boolean; symbol: string }) {
  if (cell.pending) {
    return (
      <span className="text-faint">
        …<span className="sr-only">loading</span>
      </span>
    );
  }
  return (
    <span className={cn("inline-flex items-baseline gap-1.5 break-words", cell.tone ? TONE[cell.tone] : cell.text === "—" ? "text-faint" : "text-fg", best && "font-bold")}>
      {cell.text}
      {best ? (
        <span title={`${symbol} is ahead`} className="shrink-0 rounded bg-hot/15 px-1 text-[0.625rem] font-semibold text-hot">
          Best
        </span>
      ) : null}
    </span>
  );
}

/** Phones put each label on its own line above the values, so three coins fit. */
const COLUMNS: Record<number, string> = {
  1: "grid-cols-1 sm:grid-cols-[11rem_minmax(0,1fr)]",
  2: "grid-cols-2 sm:grid-cols-[11rem_repeat(2,minmax(0,1fr))]",
  3: "grid-cols-3 sm:grid-cols-[11rem_repeat(3,minmax(0,1fr))]",
};

function CompareTable({ coins, window, onWindow, onOpen }: { coins: { facts: CoinFacts; pick: Picked }[]; window: WindowKey; onWindow: (id: WindowKey) => void; onOpen: (token: Token) => void }) {
  const groups = useMemo(() => compareGroups(coins.map((coin) => coin.facts), window), [coins, window]);
  const columns = COLUMNS[coins.length];
  const names = coins.map((coin) => coin.facts.token.symbol);
  return (
    <>
      {coins.length > 1 ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-4 rounded-2xl border border-line bg-panel p-4 sm:grid-cols-4">
          {headlines(groups).map((item) => (
            <div key={item.id} className="min-w-0">
              <dt className="text-xs text-faint">{item.label}</dt>
              <dd className="mt-0.5 truncate font-display text-lg font-bold tracking-tight">{item.pending ? "…" : item.best == null ? "No clear lead" : names[item.best]}</dd>
              <dd className="text-xs text-muted tabular-nums">{item.pending ? "Still checking" : item.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <div role="table" aria-label="Coins compared" className="rounded-2xl border border-line bg-panel pb-2">
        <div role="row" className={cn("sticky -top-3 z-10 grid gap-x-3 rounded-t-2xl border-b border-line bg-panel px-4 py-2.5 sm:-top-6", columns)}>
          <span role="columnheader" className="sr-only sm:not-sr-only">
            <span className="sr-only">Figure</span>
          </span>
          {coins.map(({ facts, pick }) => (
            <span key={facts.token.id} role="columnheader" className="min-w-0">
              <button type="button" onClick={() => onOpen(facts.token)} aria-label={`Open ${facts.token.symbol}`} className="tap relative flex max-w-full items-center gap-1.5 text-left text-sm font-semibold hover:underline">
                <span aria-hidden className="h-4 w-1 shrink-0 rounded-full" style={{ background: HUES[pick.hue] }} />
                <CoinMark token={facts.token} className="size-5" />
                <span className="truncate">{facts.token.symbol}</span>
              </button>
            </span>
          ))}
        </div>
        {groups.map((group) => (
          <Fragment key={group.id}>
            <div role="row" className="flex flex-wrap items-center justify-between gap-2 px-4 pb-1.5 pt-5">
              <h3 role="rowheader" className="font-display text-base font-bold tracking-tight">
                {group.title}
              </h3>
              {group.id === "volume" ? (
                <span role="cell">
                  <span role="group" aria-label="Volume window" className="flex items-center rounded-full bg-raise p-0.5">
                    {WINDOWS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={window === item.id}
                        onClick={() => onWindow(item.id)}
                        className={cn("h-7 rounded-full px-2.5 text-xs font-medium tabular-nums", window === item.id ? "bg-chip text-fg shadow-sm" : "text-muted hover:text-fg")}
                      >
                        {item.label}
                      </button>
                    ))}
                  </span>
                </span>
              ) : null}
            </div>
            {group.rows.map((row) => (
              <div key={row.id} role="row" className={cn("grid gap-x-3 gap-y-0.5 border-t border-line/50 px-4 py-2 text-sm tabular-nums", columns)}>
                <span role="rowheader" className="col-span-full text-xs text-muted sm:col-span-1 sm:text-[0.8125rem]">
                  {row.label}
                  {row.hint ? <span className="block text-[0.6875rem] leading-snug text-faint">{row.hint}</span> : null}
                </span>
                {row.cells.map((cell, i) => (
                  <span key={coins[i].facts.token.id} role="cell" className="min-w-0">
                    <Value cell={cell} best={row.best === i} symbol={names[i]} />
                  </span>
                ))}
              </div>
            ))}
          </Fragment>
        ))}
      </div>
    </>
  );
}

/** Compare: two or three coins side by side on safety, holders, volume and price. */
export function CompareView({ picks, pool, suggestions, onAdd, onRemove, onOpen }: { picks: Picked[]; /** Coins the desk already has live prices for. */ pool: Token[]; suggestions: Token[]; onAdd: (token: Token) => void; onRemove: (id: string) => void; onOpen: (token: Token) => void }) {
  const [window, setWindow] = useState<WindowKey>("h24");
  const [span, setSpan] = useState<SpanId>("24h");
  const [adding, setAdding] = useState(false);
  // A coin just picked shows at once, before its own price read is back.
  const [seen, setSeen] = useState<Token[]>([]);
  const ids = useMemo(() => picks.map((pick) => pick.id), [picks]);
  const { list, loading } = useTokensById(ids, pool, null);
  const tokens = picks.map((pick) => list.find((token) => token.id === pick.id) ?? seen.find((token) => token.id === pick.id) ?? null);

  // Always three reads, in place order: hooks can't come and go with the number of coins.
  const a = useCoinFacts(tokens[0] ?? null);
  const b = useCoinFacts(tokens[1] ?? null);
  const c = useCoinFacts(tokens[2] ?? null);
  const coins = useMemo(() => [a, b, c].flatMap((facts, i) => (facts && picks[i] ? [{ facts, pick: picks[i], token: facts.token }] : [])), [a, b, c, picks]);

  const room = picks.length < MAX_COMPARE;
  const picking = room && (adding || picks.length < 2);
  const copyLink = () =>
    navigator.clipboard?.writeText(compareLink(location.origin, ids)).then(
      () => toast("Link copied", { description: "It opens this comparison." }),
      () => toast("Couldn't copy the link"),
    );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">Compare coins</h2>
          {picks.length > 1 ? (
            <button type="button" onClick={copyLink} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3 text-sm font-medium text-muted hover:bg-raise hover:text-fg">
              <Link2 aria-hidden className="size-4" />
              Copy link
            </button>
          ) : null}
        </div>
        {picks.length === 0 ? <p className="-mt-2 text-sm text-muted">Pick two or three coins to see their safety, holders, volume and price side by side.</p> : null}
        {picks.length ? (
          <ul aria-label="Coins being compared" className="flex flex-wrap items-center gap-2">
            {picks.map((pick, i) => {
              const token = tokens[i];
              const name = token?.symbol ?? `${pick.id.split(":")[1].slice(0, 4)}…`;
              return (
                <li key={pick.id} className="flex h-10 max-w-full items-center gap-2 rounded-full border border-line bg-panel pl-2.5 pr-1 text-sm">
                  <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: HUES[pick.hue] }} />
                  <span className="truncate font-semibold">{name}</span>
                  {token ? <ChainChip chain={token.chain} /> : <span className="text-xs text-faint">{loading ? "Loading…" : "No price found"}</span>}
                  <button type="button" onClick={() => onRemove(pick.id)} aria-label={`Remove ${name}`} className="tap relative grid size-7 shrink-0 place-items-center rounded-full text-muted hover:bg-raise hover:text-fg">
                    <X aria-hidden className="size-4" />
                  </button>
                </li>
              );
            })}
            {room && picks.length >= 2 ? (
              <li>
                <button type="button" aria-expanded={picking} onClick={() => setAdding((on) => !on)} className="inline-flex h-10 items-center gap-1.5 rounded-full border border-dashed border-line px-3.5 text-sm font-medium text-muted hover:bg-raise hover:text-fg">
                  <Plus aria-hidden className="size-4" />
                  Add a third
                </button>
              </li>
            ) : null}
          </ul>
        ) : null}
        {picking ? (
          <CoinPicker
            picks={picks}
            suggestions={suggestions}
            focus={adding}
            onPick={(token) => {
              setSeen((current) => [token, ...current].slice(0, 6));
              setAdding(false);
              onAdd(token);
            }}
          />
        ) : null}
        {coins.length ? (
          <>
            <CompareChart coins={coins} span={span} onSpan={setSpan} />
            <CompareTable coins={coins} window={window} onWindow={setWindow} onOpen={onOpen} />
            <p className="text-xs leading-relaxed text-faint">
              &quot;Best&quot; marks the coin ahead on that one figure. It isn&apos;t a tip to buy. A dash means the source has no answer for that coin. Safety is a quick read of public data, not a guarantee.
            </p>
          </>
        ) : null}
      </div>
    </div>
  );
}
