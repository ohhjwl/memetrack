import { useEffect, useMemo, useState } from "react";
import { Pause, Play, Zap } from "lucide-react";
import type { Token } from "@/lib/market";
import {
  AGE_STEPS,
  ageLabel,
  ageShort,
  cleanFilters,
  DEFAULT_LAUNCH_FILTERS,
  dexLabel,
  isPumpVenue,
  LIQ_STEPS,
  liqLabel,
  passesBasic,
  SCORE_STEPS,
  type Launch,
  type LaunchFilters,
  type LaunchVenue,
} from "@/lib/launches-core";
import { useLaunches } from "@/lib/launches";
import { bondingEstimate } from "@/lib/pulse";
import { scoreRug, useRugReport } from "@/lib/safety";
import { useLaunchCheck } from "@/lib/launch-check";
import { LiveRugChip, SafetyBadge } from "@/components/safety-badge";
import { cn, money, pct } from "@/lib/utils";

type BuyMode = "paper" | "wallet";
type BuyPrefs = { mode: BuyMode; usd: number; sol: number };

const SOL_SIZES = [0.05, 0.1, 0.25, 0.5, 1] as const;
const FILTER_KEY = "mt-launch-filters";
const BUY_KEY = "mt-launch-buy";

function readFilters(): LaunchFilters {
  if (typeof window === "undefined") return DEFAULT_LAUNCH_FILTERS;
  try {
    return cleanFilters(JSON.parse(localStorage.getItem(FILTER_KEY) || "null"));
  } catch {
    return DEFAULT_LAUNCH_FILTERS;
  }
}

function readBuy(paperSizes: number[]): BuyPrefs {
  const fallback: BuyPrefs = { mode: "paper", usd: paperSizes[1] ?? paperSizes[0] ?? 100, sol: 0.1 };
  if (typeof window === "undefined") return fallback;
  try {
    const raw = JSON.parse(localStorage.getItem(BUY_KEY) || "null") as Partial<BuyPrefs> | null;
    if (!raw) return fallback;
    return {
      mode: raw.mode === "wallet" ? "wallet" : "paper",
      usd: typeof raw.usd === "number" && raw.usd >= 1 && raw.usd <= 1_000_000 ? raw.usd : fallback.usd,
      sol: SOL_SIZES.includes(raw.sol as (typeof SOL_SIZES)[number]) ? (raw.sol as number) : fallback.sol,
    };
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* settings are optional */
  }
}

function Coin({ row }: { row: Pick<Launch, "image" | "symbol"> }) {
  const [failed, setFailed] = useState(false);
  if (!row.image || failed) {
    return (
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-chip text-xs font-semibold ring-1 ring-inset ring-fg/10">
        {(row.symbol || "?").slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return <img src={row.image} alt="" loading="lazy" className="size-9 shrink-0 rounded-full object-cover ring-1 ring-fg/10" onError={() => setFailed(true)} />;
}

/** Segmented chips. A real radio group, so arrow keys and screen readers work. */
function Chips<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; text: string }[];
  onChange: (next: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex items-center gap-0.5 rounded-full bg-raise p-0.5">
      {options.map((option) => {
        const on = option.id === value;
        return (
          <button
            key={String(option.id)}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(option.id)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
              event.preventDefault();
              const at = options.findIndex((item) => item.id === value);
              const next = options[(at + (event.key === "ArrowRight" ? 1 : options.length - 1)) % options.length];
              onChange(next.id);
              const group = event.currentTarget.parentElement;
              requestAnimationFrame(() => group?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus());
            }}
            className={cn(
              "h-6 rounded-full px-2.5 text-[0.6875rem] font-medium tabular-nums",
              on ? "bg-chip text-fg shadow-sm" : "text-faint hover:text-fg",
            )}
          >
            {option.text}
          </button>
        );
      })}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[0.6875rem] font-medium text-faint">{label}</span>
      {children}
    </div>
  );
}

export function LaunchFeed({
  header,
  active,
  onPick,
  paperOn,
  paperSizes,
  walletConnected,
  walletBusy,
  onPaperBuy,
  onWalletBuy,
}: {
  /** Shown above the feed (the auto-buy strip). */
  header?: React.ReactNode;
  active: boolean;
  onPick: (token: Token) => void;
  paperOn: boolean;
  paperSizes: number[];
  walletConnected: boolean;
  walletBusy: boolean;
  onPaperBuy: (token: Token, usd: number) => void;
  onWalletBuy: (token: Token, sol: number) => void;
}) {
  const [paused, setPaused] = useState(false);
  const [filters, setFilters] = useState<LaunchFilters>(DEFAULT_LAUNCH_FILTERS);
  const [buy, setBuy] = useState<BuyPrefs>({ mode: "paper", usd: 100, sol: 0.1 });
  const [now, setNow] = useState(() => Date.now());
  const feed = useLaunches(active, paused);

  useEffect(() => {
    setFilters(readFilters());
    setBuy(readBuy(paperSizes));
    // Prefs load once on mount; paperSizes only seeds the default.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ages tick every second while the feed is on screen.
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);

  const updateFilters = (patch: Partial<LaunchFilters>) => {
    setFilters((prev) => {
      const next = { ...prev, ...patch };
      save(FILTER_KEY, next);
      return next;
    });
  };
  const updateBuy = (patch: Partial<BuyPrefs>) => {
    setBuy((prev) => {
      const next = { ...prev, ...patch };
      save(BUY_KEY, next);
      return next;
    });
  };

  const rows = useMemo(() => feed.rows.filter((row) => passesBasic(row, filters, now)), [feed.rows, filters, now]);
  const hiddenBasic = feed.rows.length - rows.length;
  const usdSizes = useMemo(() => [...new Set([...paperSizes, buy.usd])].sort((a, b) => a - b), [paperSizes, buy.usd]);

  const updated = feed.updatedAt ? Math.max(0, Math.round((now - feed.updatedAt) / 1000)) : null;
  const stale = updated != null && updated > 45;
  const buyText = buy.mode === "paper" ? `$${buy.usd.toLocaleString()}` : `${buy.sol} SOL`;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {header}
      {/* Status + quick buy */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold">
          <span
            aria-hidden
            className={cn("size-2 rounded-full", paused ? "bg-hot" : stale || feed.error ? "bg-down" : "live-dot bg-up")}
          />
          {paused ? "Paused" : feed.error && feed.rows.length === 0 ? "Offline" : "Live"}
        </span>
        <span className="text-[0.6875rem] tabular-nums text-faint">
          {feed.loading && !feed.updatedAt
            ? "Connecting…"
            : updated != null
              ? `Updated ${updated < 2 ? "just now" : `${updated}s ago`}`
              : ""}
          {feed.pendingWhilePaused ? " · new coins waiting" : ""}
        </span>
        <button
          type="button"
          onClick={() => setPaused((on) => !on)}
          aria-pressed={paused}
          className="inline-flex h-7 items-center gap-1 rounded-full border border-line px-2.5 text-[0.6875rem] font-medium text-muted hover:border-faint hover:text-fg"
        >
          {paused ? <Play className="size-3" aria-hidden /> : <Pause className="size-3" aria-hidden />}
          {paused ? "Resume" : "Pause"}
        </button>
        <div className="ml-auto flex items-center gap-1.5">
          <Chips<BuyMode>
            label="Quick buy with"
            value={buy.mode}
            options={[
              { id: "paper", text: "Paper" },
              { id: "wallet", text: "Wallet" },
            ]}
            onChange={(mode) => updateBuy({ mode })}
          />
          <label className="sr-only" htmlFor="launch-buy-size">
            Quick buy size
          </label>
          {buy.mode === "paper" ? (
            <select
              id="launch-buy-size"
              value={buy.usd}
              onChange={(event) => updateBuy({ usd: Number(event.target.value) })}
              className="h-7 rounded-full border border-line bg-raise px-2.5 text-xs tabular-nums text-fg outline-none hover:border-faint"
            >
              {usdSizes.map((size) => (
                <option key={size} value={size}>
                  ${size.toLocaleString()}
                </option>
              ))}
            </select>
          ) : (
            <select
              id="launch-buy-size"
              value={buy.sol}
              onChange={(event) => updateBuy({ sol: Number(event.target.value) })}
              className="h-7 rounded-full border border-line bg-raise px-2.5 text-xs tabular-nums text-fg outline-none hover:border-faint"
            >
              {SOL_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size} SOL
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line px-3 py-2">
        <Field label="Safety">
          <Chips<number>
            label="Minimum safety score"
            value={filters.minScore}
            options={SCORE_STEPS.map((step) => ({ id: step, text: step === 0 ? "Any" : `${step}+` }))}
            onChange={(minScore) => updateFilters({ minScore })}
          />
        </Field>
        <Field label="Liquidity">
          <label className="sr-only" htmlFor="launch-liq">
            Minimum liquidity
          </label>
          <select
            id="launch-liq"
            value={filters.minLiq}
            onChange={(event) => updateFilters({ minLiq: Number(event.target.value) })}
            className="h-7 rounded-full border border-line bg-raise px-2.5 text-xs tabular-nums text-fg outline-none hover:border-faint"
          >
            {LIQ_STEPS.map((step) => (
              <option key={step} value={step}>
                {step === 0 ? "Any" : `${liqLabel(step)}+`}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Age">
          <label className="sr-only" htmlFor="launch-age">
            Maximum age
          </label>
          <select
            id="launch-age"
            value={filters.maxAge}
            onChange={(event) => updateFilters({ maxAge: Number(event.target.value) })}
            className="h-7 rounded-full border border-line bg-raise px-2.5 text-xs tabular-nums text-fg outline-none hover:border-faint"
          >
            {AGE_STEPS.map((step) => (
              <option key={step} value={step}>
                Under {ageLabel(step)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Where">
          <Chips<LaunchVenue>
            label="Launch venue"
            value={filters.venue}
            options={[
              { id: "all", text: "All" },
              { id: "pump", text: "Pump" },
              { id: "dex", text: "Other dex" },
            ]}
            onChange={(venue) => updateFilters({ venue })}
          />
        </Field>
      </div>

      {/* Screen readers hear a short note when new coins land, not every row. */}
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {feed.added > 0 && !paused ? `${feed.added} new launch${feed.added === 1 ? "" : "es"}` : ""}
      </p>

      <div className="eyebrow hidden grid-cols-[minmax(0,1fr)_44px_72px_64px_70px_auto] items-center gap-2 border-b border-line/60 px-3 py-2 md:grid">
        <span>Coin</span>
        <span className="text-right">Age</span>
        <span className="text-right">Market cap</span>
        <span className="text-right">Liq</span>
        <span className="text-right">5m buys/sells</span>
        <span className="w-[132px] text-right">Safety · Buy</span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto" role="list" aria-label="New launches, newest first">
        {feed.loading && feed.rows.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-faint">Watching for new launches…</p>
        ) : feed.error && feed.rows.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <p className="text-sm text-down">Launch sources are not answering right now.</p>
            <p className="mt-1 text-xs text-faint">The feed keeps retrying every few seconds.</p>
          </div>
        ) : rows.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <p className="text-sm text-faint">No launches match these filters right now.</p>
            {hiddenBasic > 0 ? (
              <button
                type="button"
                onClick={() => updateFilters({ ...DEFAULT_LAUNCH_FILTERS, maxAge: 1440 })}
                className="mt-2 h-7 rounded-full bg-chip px-3 text-xs font-medium text-fg hover:bg-line"
              >
                Show all {feed.rows.length}
              </button>
            ) : null}
          </div>
        ) : (
          rows.map((row) => (
            <LaunchRow
              key={row.address}
              row={row}
              now={now}
              fresh={feed.isFresh(row.address, now)}
              minScore={filters.minScore}
              buyText={buyText}
              buyDisabled={buy.mode === "wallet" ? walletBusy : false}
              buyHint={
                buy.mode === "paper"
                  ? paperOn
                    ? `Paper buy $${buy.usd} of ${row.symbol}`
                    : "Turn on paper trade in Settings"
                  : walletConnected
                    ? `Buy ${buy.sol} SOL of ${row.symbol} with your wallet. Your wallet asks you to approve it.`
                    : "Connect a wallet first"
              }
              onPick={() => onPick(row)}
              onBuy={() => (buy.mode === "paper" ? onPaperBuy(row, buy.usd) : onWalletBuy(row, buy.sol))}
            />
          ))
        )}
      </div>

      <p className="border-t border-line/60 px-3 py-1.5 text-[0.625rem] leading-snug text-faint">
        New Solana pools from GeckoTerminal and DexScreener, refreshed every few seconds.
        {filters.minScore > 0 ? " Rows under your safety floor hide once RugCheck answers. Brand-new coins often have no report for a few minutes." : ""}
        {hiddenBasic > 0 ? ` ${hiddenBasic} hidden by filters.` : ""} Safety is a quick read, not a guarantee.
      </p>
    </div>
  );
}

function LaunchRow({
  row,
  now,
  fresh,
  minScore,
  buyText,
  buyDisabled,
  buyHint,
  onPick,
  onBuy,
}: {
  row: Launch;
  now: number;
  fresh: boolean;
  minScore: number;
  buyText: string;
  buyDisabled: boolean;
  buyHint: string;
  onPick: () => void;
  onBuy: () => void;
}) {
  // Only fetch reports for the safety floor when it is on. The badge fetches on its own when on screen.
  const { report, loading } = useRugReport(minScore > 0 ? row.address : null, minScore > 0);
  const { check } = useLaunchCheck(minScore > 0 ? row.address : null, false);
  const score = minScore > 0 ? scoreRug(report, check).score : null;
  const checking = minScore > 0 && score == null && loading;
  if (minScore > 0 && !checking && (score == null || score < minScore)) return null;

  const bond = bondingEstimate(row);
  const buys = row.buys5;
  const sells = row.sells5;
  const total = buys + sells;
  const buyShare = total > 0 ? (buys / total) * 100 : 50;
  const pump = isPumpVenue(row.dex);

  return (
    <div
      role="listitem"
      className={cn(
        "group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 border-b border-line/50 px-3 py-2 hover:bg-raise md:grid-cols-[minmax(0,1fr)_44px_72px_64px_70px_auto]",
        fresh && "launch-in",
        checking && "opacity-60",
      )}
    >
      <button
        type="button"
        onClick={onPick}
        className="flex min-w-0 items-center gap-2.5 rounded-lg text-left"
        aria-label={`Open ${row.symbol} chart. ${row.name}, ${dexLabel(row.dex)}, ${ageShort(row.created, now)} old, ${money(row.marketCap)} market cap`}
      >
        <Coin row={row} />
        <span className="min-w-0">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-sm font-semibold tracking-tight">{row.symbol}</span>
            <span
              className={cn(
                "shrink-0 rounded px-1 text-[0.625rem] font-semibold",
                pump ? "bg-hot/15 text-hot" : "bg-chip text-muted",
              )}
            >
              {dexLabel(row.dex)}
            </span>
            {fresh ? <span className="shrink-0 rounded bg-up/15 px-1 text-[0.625rem] font-bold uppercase tracking-wide text-up">New</span> : null}
            <LiveRugChip address={row.address} chain={row.chain} />
          </span>
          <span className="block truncate text-xs text-faint">
            <span className="hidden md:inline">{row.name}</span>
            <span className="md:hidden">
              {ageShort(row.created, now)} · {money(row.marketCap)} · liq {money(row.liquidity)}
            </span>
            {bond != null ? <span className="text-hot"> · {bond.toFixed(0)}% bonded</span> : null}
          </span>
        </span>
      </button>

      <span className="hidden text-right text-xs tabular-nums text-muted md:block">{ageShort(row.created, now)}</span>
      <span className="hidden text-right md:block">
        <span className="block text-[0.8125rem] font-semibold tabular-nums">{money(row.marketCap)}</span>
        <span className={cn("block text-[0.6875rem] tabular-nums", row.change.m5 >= 0 ? "text-up" : "text-down")}>{pct(row.change.m5)}</span>
      </span>
      <span className={cn("hidden text-right text-xs tabular-nums md:block", row.liquidity < 2_000 ? "text-down" : "text-muted")}>
        {money(row.liquidity)}
      </span>
      <span className="hidden md:block" title={`${buys} buys, ${sells} sells in the last 5 minutes`}>
        <span className="flex justify-end gap-1 text-[0.6875rem] tabular-nums">
          <span className="text-up">{buys}</span>
          <span className="text-faint">/</span>
          <span className="text-down">{sells}</span>
        </span>
        <span aria-hidden className="mt-1 flex h-1 overflow-hidden rounded-full bg-down/50">
          <span className="h-full bg-up" style={{ width: `${buyShare}%` }} />
        </span>
      </span>

      <span className="flex items-center justify-end gap-1.5">
        <SafetyBadge token={row} deep />
        <button
          type="button"
          onClick={onBuy}
          disabled={buyDisabled}
          title={buyHint}
          aria-label={buyHint}
          className="inline-flex h-7 min-w-[72px] items-center md:min-w-[84px] justify-center gap-1 rounded-full bg-up/15 px-2.5 text-[0.6875rem] font-semibold tabular-nums text-up ring-1 ring-inset ring-up/30 hover:bg-up/25 disabled:opacity-50"
        >
          <Zap className="size-3" aria-hidden />
          {buyText}
        </button>
      </span>
    </div>
  );
}
