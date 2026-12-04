import { useEffect, useState } from "react";
import { BellRing, ChevronDown, Flame, Snowflake, TrendingUp } from "lucide-react";
import type { Token } from "@/lib/market";
import { useNarratives } from "@/lib/narratives";
import { heatDelta, heatSeries, type HeatWindow, type Mood, type NarrativeCoin, type NarrativeStat } from "@/lib/narratives-core";
import { cn } from "@/lib/utils";

const WINDOWS: { id: HeatWindow; label: string; long: string }[] = [
  { id: "h1", label: "1H", long: "1 hour" },
  { id: "h24", label: "24H", long: "24 hours" },
];

const MOOD: Record<Mood, { label: string; className: string }> = {
  hot: { label: "Hot", className: "bg-hot text-bg" },
  warming: { label: "Warming", className: "bg-up/15 text-up" },
  steady: { label: "Steady", className: "bg-chip text-muted" },
  cooling: { label: "Cooling", className: "bg-down/12 text-down" },
  cold: { label: "Cold", className: "bg-down/20 text-down" },
};

function signed(value: number) {
  const abs = Math.abs(value);
  const text = abs >= 100 ? abs.toFixed(0) : abs.toFixed(1);
  return `${value >= 0 ? "+" : "-"}${text}%`;
}

/** $16M, $940K, $8.2K. */
function short(value: number) {
  const units: [number, string][] = [
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ];
  for (const [size, unit] of units) {
    if (value >= size) {
      const n = value / size;
      return `$${n >= 10 ? n.toFixed(0) : n.toFixed(1)}${unit}`;
    }
  }
  return `$${Math.round(value)}`;
}

function ago(ts: number, now: number) {
  const mins = Math.round((now - ts) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  return `${Math.round(mins / 60)}h ago`;
}

/**
 * Narratives panel: coins grouped by theme (dogs, AI, politics…), hottest theme first.
 * Each row shows the theme's heat (0–100, 50 is flat), its weighted move, volume, coin
 * count and a 6-hour heat sparkline kept on this device. Open a row to see its biggest coins.
 */
export function NarrativesPanel({
  tokens,
  onPick,
  focus,
  onAlerts,
}: {
  tokens: Token[];
  onPick: (token: Token) => void;
  /** Open this theme (from a narrative heat alert link). `at` makes a repeat link count again. */
  focus?: { id: string; at: number } | null;
  /** Open Settings > Alerts, where narrative heat alerts are set up. */
  onAlerts?: () => void;
}) {
  const state = useNarratives(tokens);
  const [open, setOpen] = useState<string | null>(null);
  const hasStats = state.stats.length > 0;
  useEffect(() => {
    if (!focus || !hasStats) return;
    setOpen(focus.id);
    // Wait a frame for the row to open, then bring it into view.
    const frame = requestAnimationFrame(() => document.getElementById(`theme-row-${focus.id}`)?.scrollIntoView({ block: "nearest" }));
    return () => cancelAnimationFrame(frame);
  }, [focus, hasStats]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const windowInfo = WINDOWS.find((item) => item.id === state.window)!;
  const hottest = state.stats.find((item) => item.accelerating && item.heat >= 57);

  return (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2.5">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold tracking-tight">Narratives</h2>
          <p className="truncate text-[0.6875rem] text-faint">Hottest themes, {windowInfo.long}</p>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {onAlerts ? (
            <button
              type="button"
              onClick={onAlerts}
              title="Alert me when a theme heats up"
              aria-label="Alert me when a theme heats up"
              className="tap grid size-7 place-items-center rounded-full text-faint hover:bg-raise hover:text-fg"
            >
              <BellRing className="size-3.5" aria-hidden />
            </button>
          ) : null}
          <div role="radiogroup" aria-label="Heat window" className="flex items-center gap-0.5">
            {WINDOWS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={state.window === item.id}
                onClick={() => state.setWindow(item.id)}
                className={cn("h-7 rounded-full px-2.5 text-xs font-medium", state.window === item.id ? "bg-chip text-fg" : "text-faint hover:bg-raise hover:text-fg")}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {hottest ? (
        <div className="flex items-center gap-2 border-b border-line bg-hot/[0.06] px-3 py-2 text-xs">
          <Flame className="size-3.5 shrink-0 text-hot" aria-hidden />
          <span className="min-w-0">
            <span className="font-semibold text-fg">
              {hottest.emoji} {hottest.label}
            </span>{" "}
            <span className="text-muted">is heating up: {signed(hottest.move.h1)} in the last hour</span>
          </span>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {state.loading ? (
          <ul aria-label="Loading themes" className="space-y-2 p-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <li key={index} className="h-[4.25rem] animate-pulse rounded-xl bg-raise" />
            ))}
          </ul>
        ) : state.error ? (
          <p className="p-4 text-sm text-muted">Couldn't load themes right now. {state.error}. It tries again on its own.</p>
        ) : state.stats.length === 0 ? (
          <p className="p-4 text-sm text-muted">No themed coins with real volume in the feed yet.</p>
        ) : (
          <ol className="divide-y divide-line/60">
            {state.stats.map((stat, index) => (
              <ThemeRow
                key={stat.id}
                rank={index + 1}
                stat={stat}
                window={state.window}
                series={heatSeries(state.history, stat.id)}
                delta={heatDelta(state.history, stat.id, stat.heat, now)}
                open={open === stat.id}
                onToggle={() => setOpen((current) => (current === stat.id ? null : stat.id))}
                onPick={onPick}
              />
            ))}
          </ol>
        )}
      </div>

      {state.stats.length > 0 ? (
        <p className="border-t border-line px-3 py-1.5 text-[0.6875rem] text-faint">
          {state.coins} coins in {state.stats.length} themes
          {state.updatedAt ? ` · scanned ${ago(state.updatedAt, now)}` : ""}
        </p>
      ) : null}
    </>
  );
}

function ThemeRow({
  rank,
  stat,
  window,
  series,
  delta,
  open,
  onToggle,
  onPick,
}: {
  rank: number;
  stat: NarrativeStat;
  window: HeatWindow;
  series: number[];
  delta: number | null;
  open: boolean;
  onToggle: () => void;
  onPick: (token: Token) => void;
}) {
  const mood = MOOD[stat.mood];
  const move = stat.move[window];
  const listId = `theme-${stat.id}`;
  const showDelta = delta != null && Math.abs(delta) >= 3;
  return (
    <li id={`theme-row-${stat.id}`}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={onToggle}
        className="flex w-full flex-col gap-1.5 px-3 py-2.5 text-left hover:bg-raise/60"
      >
        <span className="flex w-full min-w-0 items-center gap-2">
          <span className="w-4 shrink-0 text-right text-[0.6875rem] tabular-nums text-faint">{rank}</span>
          <span aria-hidden className="text-base leading-none">
            {stat.emoji}
          </span>
          <span className="min-w-0 flex-1 truncate text-[0.8125rem] font-semibold">{stat.label}</span>
          {stat.accelerating && !showDelta ? <TrendingUp className="size-3.5 shrink-0 text-up" aria-label="Accelerating" /> : null}
          {stat.mood === "cold" ? <Snowflake className="size-3.5 shrink-0 text-down" aria-hidden /> : null}
          {showDelta ? (
            <span
              className={cn("inline-flex shrink-0 items-center text-[0.6875rem] font-semibold tabular-nums", delta! > 0 ? "text-up" : "text-down")}
              title="Heat change over the last 30+ minutes"
            >
              {delta! > 0 ? "+" : ""}
              {delta}
            </span>
          ) : null}
          <Sparkline values={series} />
          <span className="w-7 shrink-0 text-right font-display text-sm font-bold tabular-nums" aria-label={`Heat ${stat.heat} of 100`}>
            {stat.heat}
          </span>
        </span>
        <HeatBar heat={stat.heat} />
        <span className="flex w-full min-w-0 items-center gap-1.5 pl-6 text-[0.6875rem] tabular-nums text-muted">
          <span className={cn("shrink-0 rounded-full px-1.5 py-px text-[0.625rem] font-semibold uppercase tracking-wide", mood.className)}>{mood.label}</span>
          <span className={cn("shrink-0 font-semibold", move >= 0 ? "text-up" : "text-down")}>{signed(move)}</span>
          <span className="min-w-0 truncate">
            {short(stat.volume)} · {stat.coins} {stat.coins === 1 ? "coin" : "coins"}
          </span>
          <ChevronDown className={cn("ml-auto size-3.5 shrink-0 text-faint transition-transform", open && "rotate-180")} aria-hidden />
        </span>
      </button>
      {open ? (
        <ul id={listId} aria-label={`${stat.label} coins`} className="space-y-0.5 px-2 pb-2.5">
          {stat.top.slice(0, 8).map((coin) => (
            <li key={coin.id}>
              <CoinRow coin={coin} window={window} onPick={onPick} />
            </li>
          ))}
          <li className="px-2 pt-1 text-[0.6875rem] text-faint">
            {stat.fresh > 0 ? `${stat.fresh} under a day old · ` : ""}{Math.round(stat.share * 100)}% of scanned volume · {stat.breadth[window] >= 0.5 ? "most" : "few"} coins up ({Math.round(stat.breadth[window] * 100)}%) ·{" "}
            {Math.round(stat.flow[window] * 100)}% buys
          </li>
        </ul>
      ) : null}
    </li>
  );
}

function CoinRow({ coin, window, onPick }: { coin: NarrativeCoin; window: HeatWindow; onPick: (token: Token) => void }) {
  const change = coin.change[window];
  const { themes: _themes, ...token } = coin;
  return (
    <button type="button" onClick={() => onPick(token)} className="flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-raise">
      <Mark coin={coin} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-semibold">{coin.symbol}</span>
        <span className="block truncate text-[0.6875rem] text-faint">{short(coin.marketCap)} MC</span>
      </span>
      <span className="text-right text-xs tabular-nums">
        <span className={cn("block font-semibold", change >= 0 ? "text-up" : "text-down")}>{signed(change)}</span>
        <span className="block text-[0.6875rem] text-faint">{short(coin.volume)} vol</span>
      </span>
    </button>
  );
}

function HeatBar({ heat }: { heat: number }) {
  // Grows out from the middle: right (lime) when hot, left (red) when cold.
  const left = heat >= 50 ? 50 : heat;
  const width = Math.abs(heat - 50);
  return (
    <span aria-hidden className="relative ml-6 block h-1.5 w-[calc(100%-1.5rem)] overflow-hidden rounded-full bg-chip">
      <span className="absolute inset-y-0 left-1/2 w-px bg-line" />
      <span className={cn("absolute inset-y-0 rounded-full", heat >= 50 ? "bg-hot" : "bg-down")} style={{ left: `${left}%`, width: `${Math.max(width, 1)}%` }} />
    </span>
  );
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const w = 36;
  const h = 14;
  const min = Math.min(...values, 40);
  const max = Math.max(...values, 60);
  const span = Math.max(1, max - min);
  const points = values.map((value, index) => `${((index / (values.length - 1)) * w).toFixed(1)},${(h - ((value - min) / span) * h).toFixed(1)}`).join(" ");
  const rising = values[values.length - 1] >= values[0];
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden className="overflow-visible">
      <polyline points={points} fill="none" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" className={rising ? "stroke-hot" : "stroke-down"} />
    </svg>
  );
}

function Mark({ coin }: { coin: Pick<NarrativeCoin, "symbol" | "image"> }) {
  const [failed, setFailed] = useState(false);
  if (!coin.image || failed) {
    return (
      <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-chip text-[0.625rem] font-semibold ring-1 ring-inset ring-fg/10">
        {(coin.symbol || "?").slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return <img src={coin.image} alt="" loading="lazy" className="size-6 shrink-0 rounded-full object-cover ring-1 ring-fg/10" onError={() => setFailed(true)} />;
}
