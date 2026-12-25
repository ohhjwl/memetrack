import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, Flame, Sprout, Waves, type LucideIcon } from "lucide-react";
import { ChainChip } from "@/components/chain-chip";
import { CoinMark } from "@/components/coin-mark";
import { chainLabel } from "@/lib/chains";
import type { Token, WindowKey } from "@/lib/market";
import { buyShare, byChain, bySize, heatOf, leaders, marketStats, treemap, volumeIn, type LeaderKind, type Slice } from "@/lib/market-core";
import { cn, money, pct } from "@/lib/utils";

const WINDOWS: { id: WindowKey; label: string; long: string }[] = [
  { id: "m5", label: "5m", long: "5 minutes" },
  { id: "h1", label: "1h", long: "hour" },
  { id: "h6", label: "6h", long: "6 hours" },
  { id: "h24", label: "24h", long: "24 hours" },
];
type Weight = "volume" | "cap";

const move = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(Math.abs(value) >= 100 ? 0 : 1)}%`;
const tone = (value: number) => (value > 0 ? "text-up" : value < 0 ? "text-down" : "text-muted");

function age(created?: number) {
  if (!created) return "";
  const hours = (Date.now() - created) / 3_600_000;
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m old`;
  return hours < 48 ? `${Math.round(hours)}h old` : `${Math.round(hours / 24)}d old`;
}

function Pills<T extends string>({ label, options, value, onChange }: { label: string; options: { id: T; label: string }[]; value: T; onChange: (id: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 items-center rounded-full bg-raise p-0.5">
      {options.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-pressed={value === item.id}
          onClick={() => onChange(item.id)}
          className={cn("h-7 rounded-full px-3 text-xs font-medium tabular-nums", value === item.id ? "bg-chip text-fg shadow-sm" : "text-muted hover:text-fg")}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

/** Coins as tiles: bigger = more money, stronger colour = bigger move. */
export function Heatmap({ tokens, window, weight, onPick, className, limit = 40 }: { tokens: Token[]; window: WindowKey; weight: Weight; onPick: (token: Token) => void; className?: string; limit?: number }) {
  const box = useRef<HTMLUListElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const watch = new ResizeObserver(([entry]) => setSize({ w: Math.floor(entry.contentRect.width), h: Math.floor(entry.contentRect.height) }));
    watch.observe(node);
    return () => watch.disconnect();
  }, []);
  const tiles = useMemo(() => {
    const amount = (token: Token) => (weight === "cap" ? token.marketCap : (volumeIn(token, window) ?? 0));
    // A square root keeps one giant coin from squashing the rest into slivers.
    const rows = [...tokens].sort((a, b) => amount(b) - amount(a)).slice(0, size.w && size.w < 480 ? Math.min(limit, 18) : limit);
    const area = (token: Token) => Math.sqrt(Math.max(0, amount(token)));
    // Leave the smallest coins out rather than draw tiles too thin to hit (WCAG target size, 24px).
    let tiles = treemap(rows, area, size.w, size.h);
    while (rows.length > 6 && tiles.some((tile) => tile.w < 27 || tile.h < 27)) {
      rows.pop();
      tiles = treemap(rows, area, size.w, size.h);
    }
    return tiles;
  }, [tokens, window, weight, size, limit]);

  return (
    <ul ref={box} aria-label="Heatmap, biggest first" className={cn("relative min-h-0 overflow-hidden rounded-xl", className)}>
      {tiles.map(({ item: token, x, y, w, h }) => {
        const change = token.change[window];
        const heat = Math.round(12 + heatOf(change, window) * 44);
        const color = change >= 0 ? "var(--color-up)" : "var(--color-down)";
        const roomy = w > 52 && h > 38;
        return (
          <li key={token.id} className="absolute p-px" style={{ left: x, top: y, width: w, height: h }}>
            <button
              type="button"
              onClick={() => onPick(token)}
              aria-label={`${token.symbol}, ${move(change)}, ${money(token.marketCap)} market cap. Open chart`}
              title={`${token.name} (${token.symbol})\n${move(change)} · ${money(token.marketCap)} MC · ${money(volumeIn(token, window) ?? token.volume)} volume`}
              style={{ background: `color-mix(in oklab, ${color} ${change === 0 ? 0 : heat}%, var(--color-panel))` }}
              className="heat-tile flex size-full flex-col items-center justify-center overflow-hidden rounded-[5px] text-center text-fg hover:brightness-125 focus-visible:-outline-offset-2 focus-visible:outline-fg"
            >
              {roomy ? (
                <>
                  <span className={cn("max-w-full truncate px-1 font-bold leading-tight", w > 130 && h > 84 ? "text-lg" : "text-xs")}>{token.symbol}</span>
                  <span className={cn("font-medium tabular-nums leading-tight", w > 130 && h > 84 ? "text-sm" : "text-[0.6875rem]")}>{move(change)}</span>
                </>
              ) : null}
            </button>
          </li>
        );
      })}
      {size.w > 0 && tiles.length === 0 ? <li className="grid size-full place-items-center text-sm text-muted">No volume figures for this window yet.</li> : null}
    </ul>
  );
}

function CoinLine({ token, rank, value, note, valueClass, onPick }: { token: Token; rank?: number; value: string; note: string; valueClass?: string; onPick: (token: Token) => void }) {
  return (
    <li>
      <button type="button" onClick={() => onPick(token)} className="coin-row flex w-full items-center gap-2.5 px-3 text-left hover:bg-raise focus-visible:-outline-offset-2">
        {rank ? <span className="w-4 shrink-0 text-xs tabular-nums text-faint">{rank}</span> : null}
        <CoinMark token={token} className="size-7" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-sm font-semibold">{token.symbol}</span>
            <ChainChip chain={token.chain} />
          </span>
          <span className="block truncate text-xs text-faint tabular-nums">{note}</span>
        </span>
        <span className={cn("text-sm font-semibold tabular-nums", valueClass)}>{value}</span>
      </button>
    </li>
  );
}

const LISTS: { kind: LeaderKind; title: string; icon: LucideIcon; empty: string }[] = [
  { kind: "gainers", title: "Gainers", icon: ArrowUpRight, empty: "Nothing is up in this window." },
  { kind: "losers", title: "Losers", icon: ArrowDownRight, empty: "Nothing is down in this window." },
  { kind: "volume", title: "Most traded", icon: Flame, empty: "No volume figures for this window." },
  { kind: "buyers", title: "Most buyers", icon: Waves, empty: "No coin has enough trades in this window." },
  { kind: "newest", title: "Newest", icon: Sprout, empty: "No launch dates yet." },
];

function LeaderRows({ tokens, kind, window, limit, onPick, empty }: { tokens: Token[]; kind: LeaderKind; window: WindowKey; limit: number; onPick: (token: Token) => void; empty: string }) {
  const rows = leaders(tokens, kind, window, limit);
  if (!rows.length) return <p className="px-3 py-6 text-center text-sm text-muted">{empty}</p>;
  return (
    <ol className="divide-y divide-line/50">
      {rows.map((token, i) => {
        const change = token.change[window];
        const volume = volumeIn(token, window);
        const cap = `${money(token.marketCap)} MC`;
        const share = buyShare(token, window);
        const line =
          kind === "volume"
            ? { value: money(volume ?? 0), note: `${cap} · ${move(change)}`, valueClass: undefined }
            : kind === "buyers"
              ? { value: `${Math.round(share ?? 0)}%`, note: `${cap} · ${move(change)}`, valueClass: undefined }
              : { value: move(change), note: kind === "newest" ? `${cap} · ${age(token.created)}` : volume ? `${cap} · ${money(volume)} vol` : cap, valueClass: tone(change) };
        return <CoinLine key={token.id} token={token} rank={i + 1} onPick={onPick} {...line} />;
      })}
    </ol>
  );
}

function Slices({ title, rows, name }: { title: string; rows: Slice[]; name: (id: string) => string }) {
  return (
    <section aria-label={title} className="rounded-2xl border border-line bg-panel p-4">
      <h3 className="text-sm font-semibold tracking-tight">{title}</h3>
      <ul className="mt-3 flex flex-col gap-3">
        {rows.map((row) => (
          <li key={row.id} className="text-xs">
            <span className="flex items-baseline justify-between gap-3">
              <span className="font-medium text-fg">
                {name(row.id)} <span className="font-normal text-faint">{row.coins === 1 ? "1 coin" : `${row.coins} coins`}</span>
              </span>
              <span className="tabular-nums text-muted">
                {money(row.volume)} <span className={tone(row.median)}>{move(row.median)}</span>
              </span>
            </span>
            <span aria-hidden className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-chip">
              <span className="block h-full rounded-full bg-hot" style={{ width: `${Math.max(row.volume ? 1 : 0, row.share)}%` }} />
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-faint">Volume, and the middle coin&apos;s move.</p>
    </section>
  );
}

function Figure({ label, value, hint, valueClass }: { label: string; value: string; hint?: ReactNode; valueClass?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-faint">{label}</dt>
      <dd className={cn("mt-0.5 truncate font-display text-xl font-bold tracking-tight tabular-nums", valueClass)}>{value}</dd>
      {hint ? <dd className="mt-0.5 text-xs text-muted tabular-nums">{hint}</dd> : null}
    </div>
  );
}

/** Market: the whole coin list at a glance. Every figure comes from the coins the desk tracks, not all of crypto. */
export function MarketView({ tokens, loading, onPick }: { tokens: Token[]; loading: boolean; onPick: (token: Token) => void }) {
  const [window, setWindow] = useState<WindowKey>("h24");
  const [weight, setWeight] = useState<Weight>("volume");
  const [chain, setChain] = useState("all");
  const chains = useMemo(() => [...new Set(tokens.map((token) => token.chain))], [tokens]);
  const rows = useMemo(() => tokens.filter((token) => chain === "all" || token.chain === chain), [tokens, chain]);
  const stats = useMemo(() => marketStats(rows, window), [rows, window]);
  const long = WINDOWS.find((item) => item.id === window)!.long;
  const sides = stats.buys + stats.sells;

  if (!tokens.length) {
    return (
      <div role="status" className="flex-1 overflow-hidden p-3 sm:p-6">
        {loading ? <div className="skeleton mx-auto h-96 max-w-6xl rounded-2xl" /> : null}
        <p className={cn("text-center text-sm text-muted", loading && "sr-only")}>{loading ? "Loading the market…" : "The market feed isn't answering. It retries every 45 seconds."}</p>
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">Market</h2>
          <select value={chain} onChange={(event) => setChain(event.target.value)} aria-label="Chain" className="h-8 rounded-full border border-line bg-raise px-3 text-xs outline-none hover:border-faint">
            <option value="all">All chains</option>
            {chains.map((id) => (
              <option key={id} value={id}>
                {chainLabel(id)}
              </option>
            ))}
          </select>
          <Pills label="Window" options={WINDOWS} value={window} onChange={setWindow} />
        </div>

        <section aria-label="Market summary" className="rounded-2xl border border-line bg-panel p-4 sm:p-5">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
            <Figure label={`Up in the last ${long}`} value={`${stats.up} of ${stats.coins}`} hint={`${stats.down} down`} />
            <Figure label="Middle coin" value={move(stats.median)} valueClass={tone(stats.median)} hint="Half did better" />
            <Figure label="Volume" value={money(stats.volume)} hint={`${money(stats.liquidity)} in pools`} />
            <Figure label="Buys" value={sides ? `${Math.round((stats.buys / sides) * 100)}%` : "—"} hint={sides ? `of ${sides.toLocaleString()} trades` : "No trade counts"} />
          </dl>
          {stats.upShare !== null ? (
            <div aria-hidden className="mt-4 flex h-2 gap-0.5 overflow-hidden rounded-full">
              <span className="bg-up" style={{ width: `${stats.upShare}%` }} />
              <span className="flex-1 bg-down" />
            </div>
          ) : null}
        </section>

        <section aria-label="Heatmap" className="rounded-2xl border border-line bg-panel p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold tracking-tight">Heatmap</h3>
            <Pills
              label="Tile size"
              options={[
                { id: "volume", label: "Size by volume" },
                { id: "cap", label: "Market cap" },
              ]}
              value={weight}
              onChange={setWeight}
            />
          </div>
          <Heatmap tokens={rows} window={window} weight={weight} onPick={onPick} className="h-[26rem]" />
        </section>

        <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          {LISTS.map(({ kind, title, icon: Icon, empty }) => (
            <section key={kind} aria-label={title} className="overflow-hidden rounded-2xl border border-line bg-panel pb-1">
              <h3 className="flex items-center gap-2 px-3 pb-2 pt-3.5 text-sm font-semibold tracking-tight">
                <Icon aria-hidden className="size-4 text-hot" />
                {title}
              </h3>
              <LeaderRows tokens={rows} kind={kind} window={window} limit={6} onPick={onPick} empty={empty} />
            </section>
          ))}
          <div className="flex flex-col gap-4">
            {chain === "all" ? <Slices title="By chain" rows={byChain(rows, window)} name={chainLabel} /> : null}
            <Slices title="By size" rows={bySize(rows, window)} name={(id) => id} />
          </div>
        </div>
        <p className="text-xs leading-relaxed text-faint">
          Covers the {tokens.length} coins MemeTrack is following right now, not every coin that trades. Leader lists leave out pools under $5K, where a small trade can print any percentage.
        </p>
      </div>
    </div>
  );
}

/* ---------- desk panels ---------- */

function PanelTitle({ title, window, onWindow }: { title: string; window: WindowKey; onWindow: (next: WindowKey) => void }) {
  return (
    <div className="flex items-center justify-between gap-2 px-3 pb-2 pt-3">
      <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
      <select value={window} onChange={(event) => onWindow(event.target.value as WindowKey)} aria-label={`${title} window`} className="h-7 rounded-full border border-line bg-raise px-2.5 text-xs outline-none hover:border-faint">
        {WINDOWS.map((item) => (
          <option key={item.id} value={item.id}>
            {item.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function HeatmapPanel({ tokens, onPick }: { tokens: Token[]; onPick: (token: Token) => void }) {
  const [window, setWindow] = useState<WindowKey>("h1");
  return (
    <>
      <PanelTitle title="Heatmap" window={window} onWindow={setWindow} />
      <div className="flex min-h-0 flex-1 px-3 pb-3">
        <Heatmap tokens={tokens} window={window} weight="volume" onPick={onPick} className="flex-1" limit={30} />
      </div>
    </>
  );
}

export function MoversPanel({ tokens, onPick }: { tokens: Token[]; onPick: (token: Token) => void }) {
  const [window, setWindow] = useState<WindowKey>("h1");
  const [kind, setKind] = useState<LeaderKind>("gainers");
  const list = LISTS.find((item) => item.kind === kind)!;
  return (
    <>
      <PanelTitle title="Movers" window={window} onWindow={setWindow} />
      <div role="group" aria-label="Movers list" className="no-scrollbar flex gap-1 overflow-x-auto px-3 pb-2">
        {LISTS.map((item) => (
          <button
            key={item.kind}
            type="button"
            aria-pressed={kind === item.kind}
            onClick={() => setKind(item.kind)}
            className={cn("h-7 shrink-0 rounded-full px-2.5 text-xs font-medium", kind === item.kind ? "bg-hot text-bg" : "text-muted hover:bg-raise hover:text-fg")}
          >
            {item.title}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto border-t border-line">
        <LeaderRows tokens={tokens} kind={kind} window={window} limit={20} onPick={onPick} empty={list.empty} />
      </div>
    </>
  );
}

/** The coin list as cards (Settings > Desk, or the switch on the Coins panel). */
export function CoinCards({ tokens, window, starred, onPick, onStar, badge }: { tokens: Token[]; window: WindowKey; starred: string[]; onPick: (token: Token) => void; onStar: (token: Token) => void; badge: (token: Token) => ReactNode }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(11.5rem,1fr))] gap-2 p-2.5">
      {tokens.map((token) => {
        const change = token.change[window];
        const share = buyShare(token, window);
        const on = starred.includes(token.id);
        return (
          <li key={token.id} className="relative rounded-2xl border border-line/60 bg-raise p-3 hover:border-faint">
            <button type="button" onClick={() => onPick(token)} aria-label={`${token.symbol}, ${token.name}, ${pct(change)}. Open chart`} className="absolute inset-0 rounded-2xl" />
            <div className="flex items-center gap-2">
              <CoinMark token={token} className="size-8" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{token.symbol}</p>
                <p className="truncate text-xs text-muted">{token.name}</p>
              </div>
              <button
                type="button"
                aria-pressed={on}
                aria-label={on ? `Unstar ${token.symbol}` : `Star ${token.symbol}`}
                onClick={() => onStar(token)}
                className={cn("tap relative z-10 -mr-1 grid size-7 place-items-center self-start rounded-full text-base leading-none hover:bg-chip", on ? "text-hot" : "text-faint")}
              >
                <span aria-hidden>{on ? "★" : "☆"}</span>
              </button>
            </div>
            <div className="mt-3 flex items-baseline justify-between gap-2 tabular-nums">
              <span className="text-base font-semibold">{money(token.marketCap)}</span>
              <span className={cn("text-sm font-semibold", tone(change))}>{move(change)}</span>
            </div>
            <div className="mt-2 flex items-center gap-1.5">
              <ChainChip chain={token.chain} />
              <span className="relative z-10">{badge(token)}</span>
              <span className="ml-auto text-xs tabular-nums text-muted">{money(token.volume)} vol</span>
            </div>
            {share !== null ? (
              <span aria-hidden title={`${Math.round(share)}% buys`} className="mt-2.5 flex h-1 gap-px overflow-hidden rounded-full">
                <span className="bg-up" style={{ width: `${share}%` }} />
                <span className="flex-1 bg-down" />
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
