import { useEffect, useMemo, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Droplets, ExternalLink, Pause, Play, Search, Sparkles, Wallet } from "lucide-react";
import {
  DEFAULT_CHAIN_FILTERS,
  KIND_FILTERS,
  MIN_USD_STEPS,
  agoShort,
  cleanFilters,
  durationShort,
  filterEvents,
  shortAddr,
  summarize,
  tier,
  usdShort,
  whaleFlow,
  type ChainEvent,
  type ChainFilters,
  type ChainStats,
  type ChainToken,
  type KindFilter,
} from "@/lib/chain-core";
import { FRESH_MS, useChain } from "@/lib/chain";
import { cn, price } from "@/lib/utils";

const FILTER_KEY = "mt-chain-filters";

const KIND_LABEL: Record<KindFilter, string> = {
  all: "All",
  swaps: "Swaps",
  buys: "Buys",
  sells: "Sells",
  pools: "New pools",
  liquidity: "Liquidity",
};

export type ChainActions = {
  onCoin: (token: ChainToken) => void;
  onWallet: (address: string) => void;
};

function useFilters(): [ChainFilters, (patch: Partial<ChainFilters>) => void] {
  const [filters, setFilters] = useState<ChainFilters>(DEFAULT_CHAIN_FILTERS);
  useEffect(() => {
    try {
      setFilters(cleanFilters(JSON.parse(localStorage.getItem(FILTER_KEY) ?? "null")));
    } catch {
      /* private mode */
    }
  }, []);
  const update = (patch: Partial<ChainFilters>) =>
    setFilters((current) => {
      const next = cleanFilters({ ...current, ...patch });
      try {
        localStorage.setItem(FILTER_KEY, JSON.stringify(next));
      } catch {
        /* private mode */
      }
      return next;
    });
  return [filters, update];
}

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/* ---------- pieces ---------- */

function KindIcon({ event }: { event: ChainEvent }) {
  const base = "grid size-7 shrink-0 place-items-center rounded-full";
  switch (event.kind) {
    case "buy":
      return (
        <span className={cn(base, "bg-up/12 text-up")} aria-hidden>
          <ArrowUpRight className="size-4" />
        </span>
      );
    case "sell":
      return (
        <span className={cn(base, "bg-down/12 text-down")} aria-hidden>
          <ArrowDownRight className="size-4" />
        </span>
      );
    case "pool":
      return (
        <span className={cn(base, "bg-hot/15 text-hot")} aria-hidden>
          <Sparkles className="size-3.5" />
        </span>
      );
    default:
      return (
        <span className={cn(base, event.kind === "liq-add" ? "bg-up/12 text-up" : "bg-down/12 text-down")} aria-hidden>
          <Droplets className="size-3.5" />
        </span>
      );
  }
}

function headline(event: ChainEvent) {
  switch (event.kind) {
    case "buy":
      return "bought";
    case "sell":
      return "sold";
    case "pool":
      return "new pool";
    case "liq-add":
      return "liquidity added";
    case "liq-drop":
      return "liquidity drained";
  }
}

function detail(event: ChainEvent) {
  if (event.kind === "pool") return `${usdShort(event.usd)} liq · ${event.token.dex}`;
  if (event.kind === "liq-add" || event.kind === "liq-drop") {
    const before = event.liqBefore ?? 0;
    const after = event.liqAfter ?? 0;
    const change = before > 0 ? Math.round(((after - before) / before) * 100) : 0;
    return `${usdShort(before)} → ${usdShort(after)} (${change > 0 ? "+" : ""}${change}%)`;
  }
  return `MC ${usdShort(event.token.marketCap)} · ${event.token.dex}`;
}

function EventRow({ event, now, fresh, actions, wide }: { event: ChainEvent; now: number; fresh: boolean; actions: ChainActions; wide?: boolean }) {
  const size = event.kind === "buy" || event.kind === "sell" ? tier(event.usd) : 0;
  const amountTone =
    event.kind === "buy" || event.kind === "liq-add" ? "text-up" : event.kind === "sell" || event.kind === "liq-drop" ? "text-down" : "text-fg";
  return (
    <li
      className={cn(
        "group flex items-center gap-2.5 border-b border-line/50 px-3 py-2 transition-colors",
        fresh ? "bg-hot/[0.07]" : "hover:bg-raise/60",
        size === 3 && "border-l-2 border-l-hot",
      )}
    >
      <KindIcon event={event} />
      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => actions.onCoin(event.token)} title={`Open ${event.token.symbol}`}>
        <div className="flex min-w-0 items-baseline gap-1.5 text-[0.8125rem]">
          {event.wallet && wide ? <span className="shrink-0 font-mono text-xs text-muted">{shortAddr(event.wallet)}</span> : null}
          <span className="shrink-0 text-faint">{headline(event)}</span>
          <span className="truncate font-semibold">{event.token.symbol}</span>
        </div>
        <div className="truncate text-[0.6875rem] text-faint">{detail(event)}</div>
      </button>
      <div className="shrink-0 text-right">
        <div className={cn("text-[0.8125rem] font-semibold tabular-nums", amountTone, size >= 2 && "text-sm")}>
          {event.kind === "liq-drop" ? "-" : event.kind === "liq-add" ? "+" : ""}
          {usdShort(event.usd)}
          {size === 3 ? <span className="ml-1 text-[0.625rem] font-bold uppercase text-hot">whale</span> : null}
        </div>
        <div className="flex items-center justify-end gap-1.5 text-[0.6875rem] text-faint">
          {event.wallet ? (
            <button
              type="button"
              className="tap inline-flex items-center gap-0.5 rounded hover:text-fg"
              onClick={() => actions.onWallet(event.wallet!)}
              aria-label={`Track wallet ${event.wallet}`}
              title="Open in wallet tracker"
            >
              <Wallet className="size-3" aria-hidden />
              {wide ? null : shortAddr(event.wallet).slice(0, 4)}
            </button>
          ) : null}
          {event.tx ? (
            <a
              href={`https://solscan.io/tx/${event.tx}`}
              target="_blank"
              rel="noreferrer"
              className="tap inline-flex items-center rounded hover:text-fg"
              aria-label="View transaction on Solscan"
              title="View on Solscan"
            >
              <ExternalLink className="size-3" aria-hidden />
            </a>
          ) : null}
          <time dateTime={new Date(event.at).toISOString()} className="tabular-nums">
            {agoShort(event.at, now)}
          </time>
        </div>
      </div>
    </li>
  );
}

function FilterBar({ filters, setFilters, compact }: { filters: ChainFilters; setFilters: (patch: Partial<ChainFilters>) => void; compact?: boolean }) {
  return (
    <div className={cn("flex items-center gap-1.5 border-b border-line px-2 py-1.5", compact ? "" : "flex-wrap")}>
      <div role="radiogroup" aria-label="Activity type" className="no-scrollbar flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
        {KIND_FILTERS.map((kind) => (
          <button
            key={kind}
            type="button"
            role="radio"
            aria-checked={filters.kind === kind}
            onClick={() => setFilters({ kind })}
            className={cn(
              "h-7 shrink-0 rounded-full px-2.5 text-xs font-medium",
              filters.kind === kind ? "bg-hot text-bg" : "text-muted hover:bg-raise hover:text-fg",
            )}
          >
            {KIND_LABEL[kind]}
          </button>
        ))}
      </div>
      <label className="flex shrink-0 items-center gap-1 text-[0.6875rem] text-faint">
        <span className={compact ? "sr-only" : "sr-only sm:not-sr-only"}>Min size</span>
        <select
          value={filters.minUsd}
          onChange={(e) => setFilters({ minUsd: Number(e.target.value) })}
          className="h-7 rounded-full border border-line bg-raise px-2 text-xs font-medium text-fg"
          aria-label="Minimum size in dollars"
        >
          {MIN_USD_STEPS.map((step) => (
            <option key={step} value={step}>
              {usdShort(step)}+
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function FeedList({
  events,
  arrived,
  actions,
  loading,
  error,
  wide,
  emptyNote,
}: {
  events: ChainEvent[];
  arrived: Record<string, number>;
  actions: ChainActions;
  loading: boolean;
  error: string | null;
  wide?: boolean;
  emptyNote: string;
}) {
  const now = useNow();
  if (loading && events.length === 0) {
    return (
      <div className="space-y-2 p-3" aria-busy>
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-10 animate-pulse rounded-lg bg-raise" />
        ))}
      </div>
    );
  }
  if (events.length === 0) {
    return <p className="px-4 py-8 text-center text-sm text-faint">{error ? `${error}. Retrying…` : emptyNote}</p>;
  }
  return (
    <ul aria-live="polite" aria-relevant="additions">
      {events.map((event) => {
        const seen = arrived[event.id];
        return <EventRow key={event.id} event={event} now={now} fresh={seen != null && seen > 0 && now - seen < FRESH_MS} actions={actions} wide={wide} />;
      })}
    </ul>
  );
}

/** Hold the list still while paused; new rows apply on resume. */
function useHeld(events: ChainEvent[], paused: boolean) {
  const [held, setHeld] = useState(events);
  useEffect(() => {
    if (!paused) setHeld(events);
  }, [events, paused]);
  const waiting = paused ? events.filter((e) => !held.some((h) => h.id === e.id)).length : 0;
  return { shown: paused ? held : events, waiting };
}

function PauseButton({ paused, waiting, onToggle }: { paused: boolean; waiting: number; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={paused}
      className="tap inline-flex h-7 items-center gap-1 rounded-full px-2 text-xs font-medium text-muted hover:bg-raise hover:text-fg"
    >
      {paused ? <Play className="size-3.5" aria-hidden /> : <Pause className="size-3.5" aria-hidden />}
      {paused ? (waiting ? `${waiting} new` : "Resume") : "Pause"}
    </button>
  );
}

function fmtInt(n: number) {
  return Math.round(n).toLocaleString("en-US");
}

/* ---------- desk panel ---------- */

export function ChainPanel({ actions, onOpen }: { actions: ChainActions; onOpen: () => void }) {
  const chain = useChain(true);
  const [filters, setFilters] = useFilters();
  const [paused, setPaused] = useState(false);
  const visible = useMemo(() => filterEvents(chain.events, filters).slice(0, 80), [chain.events, filters]);
  const { shown, waiting } = useHeld(visible, paused);
  const s = chain.stats;
  return (
    <>
      <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold tracking-tight">Chain tracker</h2>
          <p className="truncate text-[0.6875rem] tabular-nums text-faint">
            {s ? `SOL ${price(s.solUsd)} · ${fmtInt(s.tps)} TPS · slot ${fmtInt(s.slot)}` : "Solana swaps, pools and liquidity"}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <PauseButton paused={paused} waiting={waiting} onToggle={() => setPaused((p) => !p)} />
          <button type="button" onClick={onOpen} className="h-7 rounded-full px-2.5 text-xs font-medium text-muted hover:bg-raise hover:text-fg">
            Open
          </button>
        </div>
      </div>
      <FilterBar filters={filters} setFilters={setFilters} compact />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <FeedList
          events={shown}
          arrived={chain.arrived}
          actions={actions}
          loading={chain.loading}
          error={chain.error}
          emptyNote="Nothing this size yet. Lower the min size or wait a few seconds."
        />
      </div>
    </>
  );
}

/* ---------- full view ---------- */

function StatCard({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "up" | "down" }) {
  return (
    <div className="rounded-2xl border border-line bg-panel px-3.5 py-3">
      <div className="text-[0.6875rem] font-medium uppercase tracking-wide text-faint">{label}</div>
      <div className={cn("mt-0.5 font-display text-xl font-bold tabular-nums", tone === "up" && "text-up", tone === "down" && "text-down")}>{value}</div>
      {sub ? <div className="truncate text-[0.6875rem] text-faint">{sub}</div> : null}
    </div>
  );
}

function StatsGrid({ stats, error }: { stats: ChainStats | null; error: string | null }) {
  if (!stats) {
    return (
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className={cn("h-[4.75rem] rounded-2xl bg-raise", !error && "animate-pulse")} />
        ))}
        {error ? <p className="col-span-full text-xs text-faint">Network stats: {error}. Retrying…</p> : null}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      <StatCard label="SOL" value={stats.solUsd ? price(stats.solUsd) : "–"} sub="USD" />
      <StatCard label="TPS" value={fmtInt(stats.tps)} sub={`${fmtInt(stats.userTps)} user (non-vote)`} />
      <StatCard label="Slot" value={fmtInt(stats.slot)} sub={`${Math.round(stats.slotMs)} ms per slot`} />
      <StatCard label={`Epoch ${stats.epoch}`} value={`${Math.round(stats.epochProgress * 100)}%`} sub={`${durationShort(stats.epochLeftMs)} left`} />
      <StatCard label="Priority fee" value={fmtInt(stats.priorityP50)} sub={`µ◎/CU median · p75 ${fmtInt(stats.priorityP75)}`} />
      <StatCard label="Swap cost" value={stats.swapCostUsd ? `$${stats.swapCostUsd.toFixed(stats.swapCostUsd < 0.1 ? 4 : 3)}` : "–"} sub="Base + median priority" />
    </div>
  );
}

export function ChainDesk({
  actions,
  onClose,
  pinned,
  onPin,
}: {
  actions: ChainActions;
  onClose: () => void;
  /** Whether the Chain tracker panel shows on the desk. */
  pinned: boolean;
  onPin: (shown: boolean) => void;
}) {
  const chain = useChain(true);
  const [filters, setFilters] = useFilters();
  const [query, setQuery] = useState("");
  const [paused, setPaused] = useState(false);
  const now = useNow(5000);
  const visible = useMemo(() => filterEvents(chain.events, filters, query).slice(0, 200), [chain.events, filters, query]);
  const { shown, waiting } = useHeld(visible, paused);
  const flow = useMemo(() => whaleFlow(chain.events, 60 * 60 * 1000, now), [chain.events, now]);
  const sum = useMemo(() => summarize(chain.events, 15 * 60 * 1000, now), [chain.events, now]);
  const net = sum.buyUsd - sum.sellUsd;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-6">
      <div className="mx-auto flex max-w-5xl flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">Chain tracker</h2>
            <p className="text-sm text-muted">
              Live Solana activity: big swaps on trending pools, new pools, and pools whose liquidity jumps or drains. Tap a coin to chart it, or a
              wallet to track it.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => onPin(!pinned)}
              aria-pressed={pinned}
              className="hidden h-8 rounded-full border border-line px-3.5 text-sm font-medium text-muted hover:bg-raise hover:text-fg lg:block"
            >
              {pinned ? "On desk" : "Add to desk"}
            </button>
            <button
              type="button"
              className="h-8 rounded-full border border-line px-3.5 text-sm font-medium text-muted hover:bg-raise hover:text-fg"
              onClick={onClose}
            >
              Done
            </button>
          </div>
        </div>

        <section aria-label="Network">
          <StatsGrid stats={chain.stats} error={chain.statsError} />
        </section>

        <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
          <section aria-label="Activity" className="flex min-h-[28rem] flex-col overflow-hidden rounded-2xl border border-line bg-panel">
            <div className="flex items-center gap-2 border-b border-line px-3 py-2">
              <label className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-full border border-line bg-raise px-3">
                <Search className="size-3.5 shrink-0 text-faint" aria-hidden />
                <span className="sr-only">Filter by coin or wallet</span>
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Coin, mint or wallet"
                  className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-faint"
                />
              </label>
              <PauseButton paused={paused} waiting={waiting} onToggle={() => setPaused((p) => !p)} />
              <span className="hidden shrink-0 items-center gap-1.5 text-[0.6875rem] text-faint sm:inline-flex">
                <span className={cn("size-1.5 rounded-full", chain.error ? "bg-down" : "animate-pulse bg-up")} />
                {chain.updatedAt ? `${agoShort(chain.updatedAt, now)} ago` : "Connecting"}
              </span>
            </div>
            <FilterBar filters={filters} setFilters={setFilters} />
            <div className="min-h-0 flex-1">
              <FeedList
                events={shown}
                arrived={chain.arrived}
                actions={actions}
                loading={chain.loading}
                error={chain.error}
                wide
                emptyNote={query ? "No activity for that coin or wallet yet." : "Nothing this size yet. Lower the min size or wait a few seconds."}
              />
            </div>
          </section>

          <aside className="flex flex-col gap-4">
            <section className="rounded-2xl border border-line bg-panel p-3.5">
              <h3 className="text-sm font-semibold">Last 15 minutes</h3>
              <dl className="mt-2 grid grid-cols-2 gap-2 text-sm">
                <div>
                  <dt className="text-[0.6875rem] text-faint">Big swaps</dt>
                  <dd className="font-semibold tabular-nums">{sum.swaps}</dd>
                </div>
                <div>
                  <dt className="text-[0.6875rem] text-faint">Net flow</dt>
                  <dd className={cn("font-semibold tabular-nums", net > 0 ? "text-up" : net < 0 ? "text-down" : "")}>
                    {net > 0 ? "+" : ""}
                    {usdShort(net)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[0.6875rem] text-faint">New pools</dt>
                  <dd className="font-semibold tabular-nums">{sum.pools}</dd>
                </div>
                <div>
                  <dt className="text-[0.6875rem] text-faint">Liquidity drains</dt>
                  <dd className={cn("font-semibold tabular-nums", sum.drops > 0 && "text-down")}>{sum.drops}</dd>
                </div>
              </dl>
            </section>
            <section className="rounded-2xl border border-line bg-panel p-3.5">
              <h3 className="text-sm font-semibold">Whale flow, 1h</h3>
              <p className="text-[0.6875rem] text-faint">Big buys minus big sells per coin</p>
              {flow.length === 0 ? (
                <p className="mt-3 text-xs text-faint">Waiting for big swaps…</p>
              ) : (
                <ol className="mt-2 flex flex-col">
                  {flow.map((row) => (
                    <li key={row.token.address}>
                      <button
                        type="button"
                        onClick={() => actions.onCoin(row.token)}
                        className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left hover:bg-raise"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{row.token.symbol}</span>
                          <span className="block text-[0.6875rem] text-faint">
                            {row.count} swaps · {row.wallets} wallets
                          </span>
                        </span>
                        <span className={cn("text-sm font-semibold tabular-nums", row.net >= 0 ? "text-up" : "text-down")}>
                          {row.net >= 0 ? "+" : ""}
                          {usdShort(row.net)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </section>
            <p className="px-1 text-[0.6875rem] leading-relaxed text-faint">
              Swaps come from GeckoTerminal for the busiest trending pools, a few pools every 15 s. Liquidity drains are pools that lost 60%+ of their
              liquidity since the last check: a pulled LP or a heavy dump. Network stats come from Solana RPC.
            </p>
          </aside>
        </div>
      </div>
    </div>
  );
}
