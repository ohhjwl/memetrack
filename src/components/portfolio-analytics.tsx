import { useEffect, useId, useMemo, useState } from "react";
import type { Fill } from "@/lib/paper";
import { onLiveFills, readLiveFills, type LiveFill } from "@/lib/live-fills";
import { cn, money, pnl } from "@/lib/utils";
import { Pills } from "@/components/pnl-calendar";
import {
  analyze,
  holdLabel,
  paperTrades,
  rangeStart,
  walletFees,
  walletTrades,
  type AnalyticsRange,
  type AnalyticsStats,
  type AnalyzedTrade,
  type FeeTotals,
} from "@/lib/portfolio-analytics-core";

type Source = "all" | "paper" | "wallet";
type Prefs = { source: Source; range: AnalyticsRange };

const PREFS_KEY = "mt-analytics";
const DEFAULT_PREFS: Prefs = { source: "all", range: "30d" };

function readPrefs(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") as Partial<Prefs>;
    return {
      source: raw.source === "paper" || raw.source === "wallet" ? raw.source : "all",
      range: raw.range === "7d" || raw.range === "90d" || raw.range === "all" ? raw.range : "30d",
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function savePrefs(prefs: Prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* optional */
  }
}

/** Fees live on the device copy of a swap; the chain copy replaces it in the merged list. */
function useDeviceFeeLog() {
  const [rows, setRows] = useState<LiveFill[]>([]);
  useEffect(() => {
    setRows(readLiveFills());
    return onLiveFills(() => setRows(readLiveFills()));
  }, []);
  return rows;
}

const signedPct = (n: number) => `${n >= 0 ? "+" : ""}${Math.abs(n) >= 1000 ? Math.round(n).toLocaleString() : n.toFixed(1)}%`;
const smallMoney = (n: number) => (n >= 0 && n < 100 ? `$${n.toFixed(2)}` : money(n));

/**
 * Trading analytics on Portfolio: win rate, hold times, profit factor, best and worst trades,
 * results by hold time and by coin, and fees paid. Paper, wallet, or both, over 7D / 30D / 90D / All.
 */
export function PortfolioAnalytics({ fills, liveFills = [] }: { fills: Fill[]; liveFills?: LiveFill[] }) {
  const titleId = useId();
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  useEffect(() => setPrefs(readPrefs()), []);
  const update = (next: Partial<Prefs>) =>
    setPrefs((current) => {
      const merged = { ...current, ...next };
      savePrefs(merged);
      return merged;
    });

  const deviceLog = useDeviceFeeLog();
  const paper = useMemo(() => paperTrades(fills), [fills]);
  const wallet = useMemo(() => walletTrades(liveFills), [liveFills]);
  const since = useMemo(() => rangeStart(prefs.range), [prefs.range]);
  const trades = useMemo<AnalyzedTrade[]>(
    () => (prefs.source === "paper" ? paper : prefs.source === "wallet" ? wallet : [...paper, ...wallet]),
    [paper, wallet, prefs.source],
  );
  const stats = useMemo(() => analyze(trades, since), [trades, since]);
  const fees = useMemo(() => walletFees(liveFills, deviceLog, since), [liveFills, deviceLog, since]);
  const showSource = prefs.source === "all" && paper.length > 0 && wallet.length > 0;

  return (
    <section className="rounded-2xl border border-line bg-panel p-3 sm:p-4" aria-labelledby={titleId}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 id={titleId} className="text-sm font-semibold tracking-tight">
            Trading analytics
          </h3>
          <p className="text-xs text-faint">Every sell is one trade. Hold time counts from the buys it sold, oldest first.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Pills
            label="Source"
            value={prefs.source}
            onChange={(source) => update({ source })}
            options={[
              { id: "all", label: "All" },
              { id: "paper", label: "Paper" },
              { id: "wallet", label: "Wallet" },
            ]}
          />
          <Pills
            label="Period"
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

      <Tiles stats={stats} fees={fees} source={prefs.source} />

      {stats.trades === 0 ? (
        <p className="mt-3 rounded-xl bg-raise px-3 py-3 text-sm text-muted">
          {trades.length === 0
            ? prefs.source === "wallet"
              ? "No closed wallet trades yet. Sells of coins you bought from a saved wallet show up here."
              : "No closed trades yet. Your stats fill in after your first sell."
            : "No trades closed in this period. Try a longer one."}
        </p>
      ) : (
        <>
          <Insight stats={stats} />
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <TradeList title="Best trades" trades={stats.best} showSource={showSource} empty="No winning trades in this period." />
            <TradeList title="Worst trades" trades={stats.worst} showSource={showSource} empty="No losing trades in this period." />
          </div>
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            <HoldTable stats={stats} />
            <CoinTable stats={stats} />
          </div>
        </>
      )}

      {prefs.source !== "paper" ? <FeeLine fees={fees} /> : null}
    </section>
  );
}

function Tiles({ stats, fees, source }: { stats: AnalyticsStats; fees: FeeTotals; source: Source }) {
  const empty = stats.trades === 0;
  const pf = stats.profitFactor;
  const feeValue = source === "paper" ? "$0" : fees.known ? smallMoney(fees.total) : "—";
  const feeHint =
    source === "paper"
      ? "paper trades are free"
      : fees.swaps === 0
        ? "no wallet swaps"
        : fees.known === fees.swaps
          ? `${fees.swaps} swap${fees.swaps === 1 ? "" : "s"}`
          : `${fees.known} of ${fees.swaps} swaps known`;
  return (
    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
      <Tile
        label="Win rate"
        value={stats.winRate == null ? "—" : `${Math.round(stats.winRate)}%`}
        hint={empty ? "no closed trades" : `${stats.wins}W · ${stats.losses}L`}
        bar={stats.winRate}
        sub={empty ? undefined : `${stats.wins}W · ${stats.losses}L of ${stats.trades}`}
      />
      <Tile label="Avg hold" value={holdLabel(stats.avgHold)} hint={stats.medianHold != null ? `median ${holdLabel(stats.medianHold)}` : " "} />
      <Tile
        label="Profit factor"
        value={empty ? "—" : pf == null ? (stats.grossWin > 0 ? "No losses" : "—") : `${pf >= 10 ? pf.toFixed(0) : pf.toFixed(2)}x`}
        tone={pf == null ? undefined : pf >= 1 ? 1 : -1}
        hint={empty ? " " : `${money(stats.grossWin)} won · ${money(stats.grossLoss)} lost`}
      />
      <Tile
        label="Avg per trade"
        value={stats.expectancy == null ? "—" : pnl(stats.expectancy)}
        tone={stats.expectancy ?? undefined}
        hint={stats.avgPct == null ? " " : `avg return ${signedPct(stats.avgPct)}`}
      />
      <Tile
        label="Avg win"
        value={stats.avgWin == null ? "—" : pnl(stats.avgWin)}
        tone={stats.avgWin ?? undefined}
        hint={stats.avgHoldWin != null ? `held ${holdLabel(stats.avgHoldWin)}` : " "}
      />
      <Tile
        label="Avg loss"
        value={stats.avgLoss == null ? "—" : pnl(stats.avgLoss)}
        tone={stats.avgLoss ?? undefined}
        hint={stats.avgHoldLoss != null ? `held ${holdLabel(stats.avgHoldLoss)}` : " "}
      />
      <Tile label="Fees paid" value={feeValue} hint={feeHint} />
      <Tile label="Streaks" value={empty ? "—" : `${stats.winStreak}W · ${stats.lossStreak}L`} hint="longest in a row" />
    </div>
  );
}

function Tile({ label, value, hint, tone, bar, sub }: { label: string; value: string; hint?: string; tone?: number; bar?: number | null; sub?: string }) {
  return (
    <div className="rounded-xl bg-raise px-3 py-2.5">
      <div className="eyebrow">{label}</div>
      <div className={cn("mt-1 truncate text-base font-semibold tabular-nums tracking-tight", tone !== undefined && tone !== 0 && (tone > 0 ? "text-up" : "text-down"))}>
        {value}
      </div>
      {bar != null ? (
        <>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-down/40" aria-hidden>
            <div className="h-full rounded-full bg-up" style={{ width: `${bar}%` }} />
          </div>
          {sub ? <div className="mt-1 truncate text-xs text-faint">{sub}</div> : null}
        </>
      ) : (
        <div className="mt-0.5 truncate text-xs text-faint">{hint || " "}</div>
      )}
    </div>
  );
}

/** One plain sentence on what hold times work, when there's enough to say it. */
function Insight({ stats }: { stats: AnalyticsStats }) {
  const rows = stats.holds.filter((row) => row.trades > 0);
  if (stats.timed < 4 || rows.length < 2) return null;
  const best = [...rows].sort((a, b) => b.pnl - a.pnl)[0];
  const worst = [...rows].sort((a, b) => a.pnl - b.pnl)[0];
  const parts: string[] = [];
  if (best.pnl > 0) parts.push(`Your best results come from holds of ${best.label.toLowerCase()} (${pnl(best.pnl)}, ${Math.round(best.winRate ?? 0)}% wins).`);
  if (worst.pnl < 0 && worst.id !== best.id) parts.push(`Holds of ${worst.label.toLowerCase()} cost you ${money(-worst.pnl)}.`);
  if (!parts.length) return null;
  return <p className="mt-3 rounded-xl border border-hot/25 bg-hot/5 px-3 py-2 text-sm text-fg">{parts.join(" ")}</p>;
}

function TradeList({ title, trades, showSource, empty }: { title: string; trades: AnalyzedTrade[]; showSource: boolean; empty: string }) {
  return (
    <div className="rounded-xl border border-line">
      <h4 className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted">{title}</h4>
      {trades.length === 0 ? <p className="border-t border-line px-3 py-2.5 text-sm text-faint">{empty}</p> : null}
      {trades.map((trade) => (
        <div key={trade.id} className="flex items-center gap-2 border-t border-line px-3 py-2">
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-sm font-semibold">{trade.symbol}</span>
              {showSource ? (
                <span className={cn("rounded-full px-1.5 py-px text-[0.625rem] font-semibold uppercase", trade.source === "paper" ? "bg-raise text-muted" : "bg-up/10 text-up")}>
                  {trade.source}
                </span>
              ) : null}
            </span>
            <span className="block truncate text-xs text-faint">
              {new Date(trade.closedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
              {trade.holdMs != null ? ` · held ${holdLabel(trade.holdMs)}` : ""}
              {` · ${money(trade.cost)} in`}
            </span>
          </span>
          <span className="text-right tabular-nums">
            <span className={cn("block text-sm font-semibold", trade.pnl >= 0 ? "text-up" : "text-down")}>{pnl(trade.pnl)}</span>
            <span className={cn("block text-xs", trade.pnl >= 0 ? "text-up/80" : "text-down/80")}>{signedPct(trade.pct)}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

function HoldTable({ stats }: { stats: AnalyticsStats }) {
  const scale = Math.max(1, ...stats.holds.map((row) => Math.abs(row.pnl)));
  return (
    <div className="rounded-xl border border-line">
      <h4 className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted">By hold time</h4>
      {stats.holds.map((row) => (
        <div key={row.id} className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-2 border-t border-line px-3 py-2 text-sm">
          <span className="truncate text-xs text-muted">{row.label}</span>
          <span className="flex items-center gap-2">
            <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-raise" aria-hidden>
              {row.trades ? (
                <span
                  className={cn("absolute inset-y-0 left-0 rounded-full", row.pnl >= 0 ? "bg-up" : "bg-down")}
                  style={{ width: `${Math.max(3, (Math.abs(row.pnl) / scale) * 100)}%` }}
                />
              ) : null}
            </span>
            <span className="w-16 text-right text-xs tabular-nums text-faint">
              {row.trades ? `${row.trades} · ${Math.round(row.winRate ?? 0)}%` : "—"}
            </span>
          </span>
          <span className={cn("w-20 text-right text-xs font-semibold tabular-nums", !row.trades ? "text-faint" : row.pnl >= 0 ? "text-up" : "text-down")}>
            {row.trades ? pnl(row.pnl) : ""}
          </span>
        </div>
      ))}
      {stats.timed < stats.trades ? (
        <p className="border-t border-line px-3 py-2 text-xs text-faint">
          {stats.trades - stats.timed} sell{stats.trades - stats.timed === 1 ? "" : "s"} with no known buy left out.
        </p>
      ) : null}
    </div>
  );
}

function CoinTable({ stats }: { stats: AnalyticsStats }) {
  const coins = stats.coins.length > 6 ? [...stats.coins.slice(0, 3), ...stats.coins.slice(-3)] : stats.coins;
  return (
    <div className="rounded-xl border border-line">
      <h4 className="flex items-center justify-between px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted">
        <span>By coin</span>
        <span className="font-normal normal-case tracking-normal text-faint">{stats.coins.length} traded</span>
      </h4>
      {coins.map((coin, index) => (
        <div
          key={coin.tokenId}
          className={cn("flex items-center gap-2 border-t border-line px-3 py-2 text-sm", stats.coins.length > 6 && index === 3 && "border-t-2 border-dashed")}
        >
          <span className="min-w-0 flex-1 truncate font-semibold">{coin.symbol}</span>
          <span className="text-xs tabular-nums text-faint">
            {coin.trades} trade{coin.trades === 1 ? "" : "s"} · {Math.round((coin.wins / coin.trades) * 100)}% wins
          </span>
          <span className={cn("w-20 text-right text-xs font-semibold tabular-nums", coin.pnl >= 0 ? "text-up" : "text-down")}>{pnl(coin.pnl)}</span>
        </div>
      ))}
    </div>
  );
}

function FeeLine({ fees }: { fees: FeeTotals }) {
  if (fees.swaps === 0) return null;
  return (
    <p className="mt-3 text-xs text-faint">
      Wallet fees this period: MemeTrack fee <span className="tabular-nums text-muted">{smallMoney(fees.platform)}</span>, Solana network and priority{" "}
      <span className="tabular-nums text-muted">{smallMoney(fees.network)}</span>
      {fees.known < fees.swaps
        ? `. Fees are known for ${fees.known} of ${fees.swaps} swaps: only swaps made on MemeTrack from this device record them.`
        : "."}
    </p>
  );
}
