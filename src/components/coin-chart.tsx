import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bell } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { CHART_FRAMES, estimateCandles, loadCandles, type Candle, type FrameId } from "@/lib/candles";
import type { RugReport, Token } from "@/lib/market";
import type { Safety } from "@/lib/paper";
import { cn, money, pct, price, shortAddr } from "@/lib/utils";
import { buyUrl, venueLabel, type VenueId } from "@/lib/venues";
import { bondingEstimate } from "@/lib/pulse";
import { ChartStudio, type PlotApi } from "@/components/chart-draw";
import { TradeTicket } from "@/components/trade-ticket";
import { SafetyBadge, SafetyCard } from "@/components/safety-badge";

type PlacedMark = {
  id: string;
  x: number;
  y: number;
  tag: string;
  fill: string;
  ink: string;
  size: number;
  z: number;
};

const MARK_FILLS = ["#f5c518", "#22c55e", "#60a5fa", "#a78bfa", "#fb923c", "#f472b6", "#34d399", "#38bdf8", "#facc15", "#fb7185"];
const MARK_TAGS = ["SB", "DB", "MJ", "KR", "AX", "NV", "LT", "WM", "HC", "JR", "PL", "QK"];

function cssColor(name: string, fallback: string) {
  if (typeof document === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

export function CoinChart({
  token,
  venue,
  rug,
  rugLoading,
  similar,
  onPick,
  onClose,
  onCopy,
  onAlert,
  onSwap,
  onInbox,
  unread = 0,
  children,
  paper,
  wallet,
  flags = [],
  journal = [],
  onNote,
  onLiq,
  quick,
  onQuick,
  quickSizes,
  slippageBps,
  onSlippage,
  seedSol,
}: {
  token: Token;
  venue: VenueId;
  rug: RugReport | null;
  rugLoading: boolean;
  similar: Token[];
  onPick: (token: Token) => void;
  onClose: () => void;
  onCopy: (address: string) => void;
  onAlert: (target: number) => void;
  onSwap: (usd: number) => void;
  onInbox?: () => void;
  unread?: number;
  children?: ReactNode;
  wallet?: {
    connected: boolean;
    sol: number;
    solUsd: number;
    holding: number;
    busy: boolean;
    onConnect: () => void;
    onTrade: (side: "buy" | "sell", usd: number) => void;
    onBuySol?: (sol: number) => void;
  };
  paper?: {
    on: boolean;
    cash: number;
    qty: number;
    tp: number | null;
    sl: number | null;
    safety: Safety | null;
    onBuy: (usd: number) => void;
    onSell: (fraction: number) => void;
    onStops: (tp: number | null, sl: number | null) => void;
    onCard: () => void;
  };
  flags?: string[];
  journal?: { id: string; side: string; note?: string }[];
  onNote?: (fillId: string, note: string) => void;
  onLiq?: (floor: number) => void;
  quick?: boolean;
  onQuick?: (on: boolean) => void;
  quickSizes?: number[];
  slippageBps?: number;
  onSlippage?: (bps: number) => void;
  seedSol?: number | null;
}) {
  const [frame, setFrame] = useState<FrameId>("1m");
  const [candles, setCandles] = useState<Candle[]>([]);
  const [live, setLive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hover, setHover] = useState<Candle | null>(null);
  const [showMa, setShowMa] = useState(false);
  const [showVol, setShowVol] = useState(true);
  const [showMarks, setShowMarks] = useState(true);
  const [marks, setMarks] = useState<PlacedMark[]>([]);
  const [plotRev, setPlotRev] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const plotRef = useRef<PlotApi | null>(null);
  const run = useServerFn(loadCandles);
  const label = venueLabel(venue);
  const href = buyUrl(venue, token);
  const [liqFloor, setLiqFloor] = useState("");
  const [noteDraft, setNoteDraft] = useState("");
  const bond = bondingEstimate(token);
  const topTen = rug && rug.holders.length > 0 ? rug.holders.slice(0, 10).reduce((sum, holder) => sum + holder.pct, 0) : null;
  const last = candles[candles.length - 1];
  const shown = hover ?? last;
  const up = shown ? shown.close >= shown.open : token.change.h24 >= 0;
  const mcScale = token.price > 0 && token.marketCap > 0 ? token.marketCap / token.price : 0;

  useEffect(() => {
    let stop = false;
    setLoading(true);
    setHover(null);
    run({ data: { chain: token.chain, pair: token.pair, address: token.address, frame } })
      .then((result) => {
        if (stop) return;
        if (result.candles.length) {
          setCandles(result.candles);
          setLive(result.live);
        } else {
          setCandles(estimateCandles(token.price, token.change.h24));
          setLive(false);
        }
      })
      .catch(() => {
        if (stop) return;
        setCandles(estimateCandles(token.price, token.change.h24));
        setLive(false);
      })
      .finally(() => {
        if (!stop) setLoading(false);
      });
    return () => {
      stop = true;
    };
  }, [run, token.id, token.chain, token.pair, token.address, token.price, token.change.h24, frame]);

  useEffect(() => {
    const node = host.current;
    if (!node || candles.length === 0) return;
    let dead = false;
    let chart: { remove: () => void } | null = null;
    let watcher: ResizeObserver | null = null;

    void import("lightweight-charts").then((lib) => {
      if (dead || !host.current) return;
      const rawBg = cssColor("--color-bg", "#07070a");
      const text = cssColor("--color-faint", "#6a6a74");
      const well = chartWell(rawBg);
      const grid = luminance(well) > 150 ? "rgba(15, 23, 42, 0.16)" : "rgba(244, 245, 247, 0.22)";
      const upColor = cssColor("--color-up", "#3ddc84");
      const downColor = cssColor("--color-down", "#ff4d6d");
      const instance = lib.createChart(host.current, {
        autoSize: true,
        layout: {
          background: { type: lib.ColorType.Solid, color: well },
          textColor: cssColor("--color-fg", "#e7e7ee"),
          fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
          fontSize: 12,
        },
        grid: {
          vertLines: { color: grid, style: lib.LineStyle.SparseDotted },
          horzLines: { color: grid, style: lib.LineStyle.SparseDotted },
        },
        rightPriceScale: {
          borderVisible: true,
          borderColor: grid,
          minimumWidth: 112,
          scaleMargins: { top: 0.12, bottom: showVol ? 0.20 : 0.08 },
          textColor: text,
        },
        timeScale: {
          borderVisible: false,
          timeVisible: frame !== "1D" && frame !== "3D" && frame !== "1W",
          secondsVisible: false,
          rightOffset: 6,
        },
        localization: {
          priceFormatter: (value: number) => {
            if (mcScale > 0) return compactUsd(value * mcScale);
            return axisPrice(value);
          },
        },
        crosshair: {
          mode: lib.CrosshairMode.Normal,
          vertLine: { color: text, style: lib.LineStyle.Dashed, labelBackgroundColor: grid, width: 1 },
          horzLine: { color: text, style: lib.LineStyle.Dashed, labelBackgroundColor: grid, width: 1 },
        },
        handleScroll: true,
        handleScale: true,
      });
      chart = instance;
      if (dead) {
        instance.remove();
        return;
      }
      const series = instance.addSeries(lib.CandlestickSeries, {
        upColor,
        downColor,
        wickUpColor: upColor,
        wickDownColor: downColor,
        borderUpColor: upColor,
        borderDownColor: downColor,
        borderVisible: true,
        priceLineVisible: true,
        priceLineStyle: lib.LineStyle.Dashed,
        priceLineColor: cssColor("--color-fg", "#f4f5f7"),
        lastValueVisible: true,
        priceFormat: {
          type: "custom",
          minMove: 0.000000000001,
          formatter: (value: number) => (mcScale > 0 ? compactUsd(value * mcScale) : axisPrice(value)),
        },
      });
      if (showVol) {
        const volume = instance.addSeries(lib.HistogramSeries, {
          priceFormat: { type: "volume" },
          priceScaleId: "volume",
        });
        instance.priceScale("volume").applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
        volume.setData(
          candles.map((bar) => ({
            time: bar.time as import("lightweight-charts").UTCTimestamp,
            value: bar.volume,
            color: fade(bar.close >= bar.open ? upColor : downColor, 0.35),
          })),
        );
      }
      series.setData(
        candles.map((bar) => ({
          time: bar.time as import("lightweight-charts").UTCTimestamp,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
        })),
      );
      if (showMa) {
        const fast = movingAverage(candles, 7);
        const slow = movingAverage(candles, 21);
        const ma7 = instance.addSeries(lib.LineSeries, {
          color: cssColor("--color-hot", "#ff5a36"),
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
        const ma21 = instance.addSeries(lib.LineSeries, {
          color: cssColor("--color-muted", "#9a9aa6"),
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
        ma7.setData(fast);
        ma21.setData(slow);
      }
      instance.timeScale().fitContent();
      plotRef.current = {
        timeToX: (time) => {
          const x = instance.timeScale().timeToCoordinate(time as import("lightweight-charts").UTCTimestamp);
          return x == null ? null : x;
        },
        priceToY: (value) => {
          const y = series.priceToCoordinate(value);
          return y == null ? null : y;
        },
        xToTime: (x) => {
          const time = instance.timeScale().coordinateToTime(x);
          return typeof time === "number" ? time : null;
        },
        yToPrice: (y) => {
          const value = series.coordinateToPrice(y);
          return value == null ? null : value;
        },
      };
      if (dead) return;
      setPlotRev((n) => n + 1);
      const flow = flowMarks(candles, token.address);
      const redraw = () => {
        if (dead || !showMarks) {
          setMarks([]);
          return;
        }
        const next: PlacedMark[] = [];
        for (const mark of flow) {
          const x = instance.timeScale().timeToCoordinate(mark.time as import("lightweight-charts").UTCTimestamp);
          const y = series.priceToCoordinate(mark.price);
          if (x == null || y == null) continue;
          next.push({ ...mark, x, y });
        }
        setMarks(next);
      };
      const bump = () => {
        if (!dead) setPlotRev((n) => n + 1);
      };
      redraw();
      instance.timeScale().subscribeVisibleLogicalRangeChange(() => {
        redraw();
        bump();
      });
      watcher = new ResizeObserver(() => redraw());
      if (host.current) watcher.observe(host.current);
      instance.subscribeCrosshairMove((param) => {
        const stamp = typeof param.time === "number" ? param.time : 0;
        const bar = param.seriesData.get(series);
        if (!stamp || !bar || !("close" in bar) || typeof bar.close !== "number") {
          setHover(null);
          return;
        }
        const match = candles.find((item) => item.time === stamp);
        setHover({
          time: stamp,
          open: "open" in bar && typeof bar.open === "number" ? bar.open : (match?.open ?? bar.close),
          high: "high" in bar && typeof bar.high === "number" ? bar.high : (match?.high ?? bar.close),
          low: "low" in bar && typeof bar.low === "number" ? bar.low : (match?.low ?? bar.close),
          close: bar.close,
          volume: match?.volume ?? 0,
        });
      });
    });

    return () => {
      dead = true;
      plotRef.current = null;
      watcher?.disconnect();
      chart?.remove();
      setMarks([]);
    };
  }, [candles, frame, showMa, showVol, showMarks, token.address, token.marketCap, token.price, mcScale]);

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-bg text-fg">
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-3 py-2.5 sm:px-4">
        <button type="button" onClick={onClose} className="h-9 rounded-full border border-line px-3.5 text-sm font-medium text-muted hover:bg-raise hover:text-fg">
          Back
        </button>
        <div className="min-w-0">
          <div className="truncate text-base font-semibold tracking-tight">
            {token.symbol} <span className="ml-0.5 text-sm font-normal text-faint">{token.name}</span>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-faint">
            {token.chain} · {shortAddr(token.address)}
            <SafetyBadge token={token} />
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="text-right">
            <div className="text-lg font-semibold tracking-tight tabular-nums">{price(shown?.close ?? token.price)}</div>
            <div className={cn("text-xs font-medium tabular-nums", token.change.h24 >= 0 ? "text-up" : "text-down")}>
              {pct(token.change.h24)} 24h
            </div>
          </div>
          <div className="hidden text-right text-xs text-faint sm:block">
            <div className="tabular-nums text-fg">MC {money(mcScale > 0 && shown ? shown.close * mcScale : token.marketCap)}</div>
            <div className="tabular-nums">Liq {money(token.liquidity)}</div>
          </div>
          <button
            type="button"
            aria-label="Notifications"
            onClick={onInbox}
            className="relative grid size-9 place-items-center rounded-full border border-line text-muted hover:bg-raise hover:text-fg"
          >
            <Bell className="size-4" />
            {unread > 0 ? <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-hot ring-2 ring-bg" /> : null}
          </button>
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="grid h-9 place-items-center rounded-full bg-fg px-4 text-sm font-semibold text-bg hover:opacity-90"
          >
            Open {label}
          </a>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        <section className="flex h-[min(64dvh,32rem)] min-w-0 shrink-0 flex-col lg:h-auto lg:min-h-0 lg:flex-1 lg:shrink">
          <div className="flex items-center gap-2 border-b border-line px-2 py-2">
            <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
              {CHART_FRAMES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFrame(item.id)}
                  className={cn(
                    "h-7 shrink-0 rounded-full px-2.5 text-xs font-medium tabular-nums",
                    frame === item.id ? "bg-fg text-bg" : "text-faint hover:bg-raise hover:text-fg",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowMa((on) => !on)}
              className={cn("h-7 shrink-0 rounded-full border px-3 text-xs font-medium", showMa ? "border-hot bg-hot text-bg" : "border-line text-muted hover:text-fg")}
            >
              MA
            </button>
            <button
              type="button"
              onClick={() => setShowVol((on) => !on)}
              className={cn("h-7 shrink-0 rounded-full border px-3 text-xs font-medium", showVol ? "border-fg bg-fg text-bg" : "border-line text-muted hover:text-fg")}
            >
              Vol
            </button>
            <button
              type="button"
              onClick={() => setShowMarks((on) => !on)}
              className={cn("h-7 shrink-0 rounded-full border px-3 text-xs font-medium", showMarks ? "border-fg bg-fg text-bg" : "border-line text-muted hover:text-fg")}
            >
              Bubbles
            </button>
          </div>
          {shown ? (
            <div className="grid grid-cols-4 gap-px border-b border-line bg-line text-[11px] sm:grid-cols-8">
              <Stat label={mcScale > 0 ? "MC" : "Last"} value={mcScale > 0 ? compactUsd(shown.close * mcScale) : axisPrice(shown.close)} tone={up ? "up" : "down"} />
              <Stat label="Open" value={mcScale > 0 ? compactUsd(shown.open * mcScale) : axisPrice(shown.open)} />
              <Stat label="High" value={mcScale > 0 ? compactUsd(shown.high * mcScale) : axisPrice(shown.high)} tone="up" />
              <Stat label="Low" value={mcScale > 0 ? compactUsd(shown.low * mcScale) : axisPrice(shown.low)} tone="down" />
              <Stat label="Change" value={pct(((shown.close - shown.open) / shown.open) * 100)} tone={up ? "up" : "down"} />
              <Stat label="Vol" value={shown.volume > 0 ? money(shown.volume) : "—"} />
              <Stat label="Buys" value={String(token.buys24)} />
              <Stat label="Sells" value={String(token.sells24)} />
            </div>
          ) : null}
          <div className="flex min-h-52 flex-1 overflow-hidden lg:min-h-0">
            <ChartStudio tokenId={token.id} plot={plotRef} revision={plotRev}>
              {loading && candles.length === 0 ? (
                <div className="absolute inset-0 grid place-items-center text-sm text-muted">Loading chart…</div>
              ) : null}
              <div ref={host} className="absolute inset-0" />
              <p className="pointer-events-none absolute right-3 top-2 z-10 rounded-md border border-line bg-bg/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted backdrop-blur">MC</p>
              <div className="pointer-events-none absolute inset-0 overflow-hidden">
                {marks.map((mark) => (
                  <span
                    key={mark.id}
                    className="absolute grid place-items-center rounded-full font-bold leading-none"
                    style={{
                      left: mark.x,
                      top: mark.y,
                      width: mark.size,
                      height: mark.size,
                      fontSize: mark.size > 30 ? 11 : 9,
                      transform: "translate(-50%, -50%)",
                      background: mark.fill,
                      color: mark.ink,
                      boxShadow: "0 1px 2px rgba(0,0,0,0.45)",
                      zIndex: mark.z,
                    }}
                  >
                    {mark.tag}
                  </span>
                ))}
              </div>
              <p className="pointer-events-none absolute bottom-2 left-2 text-xs text-faint">
                {live ? "Pool candles" : loading ? "Loading candles…" : "Estimated path"} · {token.symbol}/USD · {frame}
              </p>
            </ChartStudio>
          </div>
        </section>

        <aside className="flex shrink-0 flex-col border-t border-line bg-panel/40 lg:w-[24rem] lg:border-t-0 lg:border-l">
          <TradeTicket
            token={token}
            venueLabel={label}
            venueHref={href}
            onSwap={onSwap}
            onAlert={onAlert}
            onCopy={() => onCopy(token.address)}
            paper={paper}
            live={wallet}
            quick={quick}
            onQuick={onQuick}
            quickSizes={quickSizes}
            slippageBps={slippageBps}
            onSlippage={onSlippage}
            seedSol={seedSol}
          />
          <div className="min-h-0 flex-1 overflow-y-auto">
          <SafetyCard token={token} rug={rug} loading={rugLoading} />
          <div className="grid grid-cols-3 gap-2 p-3 text-center">
            <Cell label="Mcap" value={money(token.marketCap)} />
            <Cell label="Liq" value={money(token.liquidity)} />
            <Cell
              label="Rug"
              value={token.chain === "solana" ? (rugLoading ? "…" : (rug?.label ?? "—")) : "n/a"}
              tone={rug?.label === "Good" ? "up" : rug?.label === "Bad" || rug?.label === "Risky" ? "down" : undefined}
            />
            <Cell label="Holders" value={rug?.totalHolders != null ? rug.totalHolders.toLocaleString() : "—"} />
            <Cell
              label="Top 10"
              value={topTen != null ? `${topTen.toFixed(0)}%` : "—"}
              tone={topTen != null && topTen >= 50 ? "down" : undefined}
            />
            <Cell label="Age" value={token.created ? ago(token.created) : "—"} />
            <Cell label="5m buys" value={String(token.buys5 || 0)} tone="up" />
            <Cell label="5m sells" value={String(token.sells5 || 0)} tone="down" />
            <Cell label="Mint" value={rug?.mintOn == null ? "—" : rug.mintOn ? "On" : "Off"} tone={rug?.mintOn ? "down" : "up"} />
            <Cell label="Freeze" value={rug?.freezeOn == null ? "—" : rug.freezeOn ? "On" : "Off"} tone={rug?.freezeOn ? "down" : "up"} />
            <Cell label="LP" value={rug?.locked == null ? "—" : rug.locked >= 90 ? "Locked" : `${rug.locked.toFixed(0)}%`} />
            <Cell label="Vol" value={money(token.volume)} />
            <Cell label="5m" value={pct(token.change.m5)} tone={token.change.m5 >= 0 ? "up" : "down"} />
            <Cell label="1h" value={pct(token.change.h1)} tone={token.change.h1 >= 0 ? "up" : "down"} />
            {bond != null ? <Cell label="Bond est." value={`${bond.toFixed(0)}%`} tone="hot" /> : null}
          </div>
          {flags.length > 0 ? (
            <div className="flex flex-wrap gap-1 px-3">
              {flags.map((flag) => (
                <span key={flag} className="rounded-full bg-down/10 px-2 py-0.5 text-[11px] font-medium text-down ring-1 ring-inset ring-down/20">
                  {flag}
                </span>
              ))}
            </div>
          ) : null}
          {onLiq ? (
            <form
              className="flex gap-2 px-3 pt-2"
              onSubmit={(event) => {
                event.preventDefault();
                const floor = Number(liqFloor);
                if (floor > 0) onLiq(floor);
              }}
            >
              <input
                value={liqFloor}
                onChange={(event) => setLiqFloor(event.target.value.replace(/[^0-9.]/g, ""))}
                inputMode="decimal"
                placeholder="Alert if liq under"
                className="h-9 min-w-0 flex-1 rounded-full border border-line bg-raise px-3.5 text-xs outline-none"
              />
              <button type="submit" className="h-9 rounded-full bg-chip px-3.5 text-xs font-medium hover:bg-line">
                Arm
              </button>
            </form>
          ) : null}
          {journal.length > 0 && onNote ? (
            <form
              className="px-3 pt-2"
              onSubmit={(event) => {
                event.preventDefault();
                const latest = journal[0];
                if (latest && noteDraft.trim()) onNote(latest.id, noteDraft);
                setNoteDraft("");
              }}
            >
              <p className="text-xs text-faint">Journal · last fill {journal[0]?.side}{journal[0]?.note ? ` · ${journal[0].note}` : ""}</p>
              <div className="mt-1 flex gap-2">
                <input
                  value={noteDraft}
                  onChange={(event) => setNoteDraft(event.target.value.slice(0, 140))}
                  placeholder="Note this fill"
                  className="h-9 min-w-0 flex-1 rounded-full border border-line bg-raise px-3.5 text-xs outline-none"
                />
                <button type="submit" className="h-9 rounded-full bg-chip px-3.5 text-xs font-medium hover:bg-line">
                  Save
                </button>
              </div>
            </form>
          ) : null}
          <p className="px-3 text-xs text-muted">
            Buys {token.buys24} · Sells {token.sells24}
            {rug?.locked != null ? ` · LP locked ${rug.locked.toFixed(0)}%` : ""}
            {rug?.totalHolders != null ? ` · ${rug.totalHolders.toLocaleString()} holders` : ""}
          </p>
          <div className="flex gap-2 px-3 pt-3">
            <a href={token.url} target="_blank" rel="noreferrer" className="grid h-10 flex-1 place-items-center rounded-full border border-line text-sm font-medium hover:bg-raise">
              Pair
            </a>
          </div>
          {rug && rug.holders.length > 0 ? (
            <div className="px-3 pt-3">
              <p className="eyebrow">Top holders</p>
              <div className="mt-2 space-y-1.5">
                {rug.holders.map((holder, index) => {
                  const tags = holderTags(holder.pct, index, rug.mintOn);
                  return (
                    <div key={holder.address} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-muted">{shortAddr(holder.address)}</span>
                      <span className="text-faint">{tags}</span>
                      <span className={cn("tabular-nums", holder.pct >= 10 ? "text-down" : "text-fg")}>{holder.pct.toFixed(1)}%</span>
                    </div>
                  );
                })}
              </div>
              <p className="mt-1 text-xs text-faint">Concentrated means 10% or more. Possible dev is only a guess: largest holder while mint is still on.</p>
            </div>
          ) : null}
          {similar.length > 0 ? (
            <div className="px-3 pt-3">
              <p className="eyebrow">Similar</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {similar.map((item) => (
                  <button key={item.id} type="button" onClick={() => onPick(item)} className="h-8 rounded-full border border-line px-3 text-xs font-medium hover:bg-raise">
                    {item.symbol}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          <div className="px-3 pb-4">{children}</div>
          </div>
        </aside>
      </div>
    </div>
  );
}

function ago(ts?: number) {
  if (!ts) return "—";
  const mins = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (mins < 60) return `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

function movingAverage(candles: Candle[], length: number) {
  const rows: { time: import("lightweight-charts").UTCTimestamp; value: number }[] = [];
  let sum = 0;
  for (let i = 0; i < candles.length; i += 1) {
    sum += candles[i].close;
    if (i >= length) sum -= candles[i - length].close;
    if (i >= length - 1) rows.push({ time: candles[i].time as import("lightweight-charts").UTCTimestamp, value: sum / length });
  }
  return rows;
}

function holderTags(pctHeld: number, index: number, mintOn: boolean | null) {
  const tags: string[] = [];
  if (pctHeld >= 10) tags.push("Concentrated");
  if (index === 0 && mintOn) tags.push("Possible dev");
  return tags.join(" · ");
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" }) {
  return (
    <div className="bg-bg px-2.5 py-1.5">
      <div className="text-faint">{label}</div>
      <div className={cn("truncate font-medium tabular-nums", tone === "up" && "text-up", tone === "down" && "text-down")}>{value}</div>
    </div>
  );
}

function axisPrice(n: number) {
  if (!Number.isFinite(n) || n === 0) return "0";
  const abs = Math.abs(n);
  if (abs >= 1000) return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (abs >= 1) return n.toFixed(4);
  if (abs >= 0.01) return n.toFixed(6);
  if (abs >= 0.0001) return n.toFixed(8);
  return n.toPrecision(6);
}

function compactUsd(n: number) {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(0)}K`;
  if (abs >= 1) return `${sign}$${abs.toFixed(0)}`;
  return `${sign}$${abs.toPrecision(2)}`;
}

function Cell({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" | "hot" }) {
  return (
    <div className="rounded-xl border border-line/60 bg-raise px-2 py-2">
      <div className="text-[11px] text-faint">{label}</div>
      <div className={cn("text-sm font-semibold tabular-nums", tone === "up" && "text-up", tone === "down" && "text-down", tone === "hot" && "text-hot")}>{value}</div>
    </div>
  );
}

function fade(color: string, alpha: number) {
  if (color.startsWith("#") && (color.length === 7 || color.length === 4)) {
    const hex = color.length === 4 ? `#${color[1]}${color[1]}${color[2]}${color[2]}${color[3]}${color[3]}` : color;
    const a = Math.round(Math.min(1, Math.max(0, alpha)) * 255)
      .toString(16)
      .padStart(2, "0");
    return `${hex}${a}`;
  }
  return color;
}

function luminance(fill: string) {
  if (!fill.startsWith("#") || fill.length < 7) return 0;
  const n = Number.parseInt(fill.slice(1, 7), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function mixHex(from: string, to: string, amount: number) {
  if (!from.startsWith("#") || from.length < 7 || !to.startsWith("#") || to.length < 7) return from;
  const a = Number.parseInt(from.slice(1, 7), 16);
  const b = Number.parseInt(to.slice(1, 7), 16);
  const mix = (shift: number) => {
    const left = (a >> shift) & 255;
    const right = (b >> shift) & 255;
    return Math.round(left + (right - left) * amount);
  };
  const r = mix(16);
  const g = mix(8);
  const bl = mix(0);
  return `#${[r, g, bl].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}

function chartWell(bg: string) {
  if (luminance(bg) > 150) return bg;
  return mixHex(bg, "#243044", 0.78);
}

function inkFor(fill: string) {
  return luminance(fill) > 160 ? "#141418" : "#ffffff";
}

function hashSeed(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return h >>> 0;
}

function mulberry(seed: number) {
  let h = seed || 1;
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

function flowMarks(candles: Candle[], seed: string) {
  if (candles.length < 4) return [];
  const rand = mulberry(hashSeed(seed));
  const marks: { id: string; time: number; price: number; tag: string; fill: string; ink: string; size: number; z: number }[] = [];
  let z = 1;
  const push = (bar: Candle, price: number, tag: string, fill: string, k: number, size: number) => {
    const span = Math.max(bar.high - bar.low, bar.close * 0.004);
    const clamped = Math.min(bar.high + span * 0.85, Math.max(bar.low, price));
    marks.push({ id: `${bar.time}-${k}-${tag}-${marks.length}`, time: bar.time, price: clamped, tag, fill, ink: inkFor(fill), size, z });
    z += 1;
  };

  const stackAt = Math.min(candles.length - 8, Math.max(4, Math.floor(candles.length * (0.32 + rand() * 0.08))));
  const stackBar = candles[stackAt];
  const stackTag = MARK_TAGS[Math.floor(rand() * 4)];
  const stackFill = "#f5c518";
  for (let k = 0; k < 9; k += 1) {
    const t = k / 8;
    push(stackBar, stackBar.low + (stackBar.high - stackBar.low) * (0.15 + t * 1.15), stackTag, stackFill, k, 28);
  }

  candles.forEach((bar, i) => {
    if (i === stackAt) return;
    const t = i / (candles.length - 1);
    const rising = bar.close >= bar.open;
    let count = 0;
    if (t > 0.78) count = 5 + Math.floor(rand() * 5);
    else if (t > 0.58) count = 2 + Math.floor(rand() * 3);
    else if (t > 0.35 && rand() < 0.5) count = 1;
    else if (rand() < 0.12) count = 1;
    const span = Math.max(bar.high - bar.low, bar.close * 0.01);
    for (let k = 0; k < count; k += 1) {
      const fill = rising ? MARK_FILLS[Math.floor(rand() * MARK_FILLS.length)] : "#f43f5e";
      const tag = MARK_TAGS[Math.floor(rand() * MARK_TAGS.length)];
      const along = bar.close + (rand() - 0.35) * span * (t > 0.7 ? 1.4 : 0.6);
      const size = t > 0.8 && rand() < 0.35 ? 34 : 22 + Math.floor(rand() * 10);
      push(bar, along, tag, fill, k + 20, size);
    }
  });
  return marks.slice(-150);
}
