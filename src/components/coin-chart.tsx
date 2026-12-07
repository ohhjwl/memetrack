import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useModal } from "@/lib/a11y";
import { Bell, BellRing, Star } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import type {
  CandlestickData,
  HistogramData,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  ISeriesMarkersPluginApi,
  LineData,
  SeriesMarker,
  Time,
  UTCTimestamp,
} from "lightweight-charts";
import { CHART_FRAMES, estimateCandles, loadCandles, type Candle, type FrameId } from "@/lib/candles";
import { loadPairLive, type RugReport, type Token } from "@/lib/market";
import type { Safety } from "@/lib/paper";
import { cn, money, pct, price, shortAddr } from "@/lib/utils";
import { buyUrl, venueLabel, type VenueId } from "@/lib/venues";
import { bondingEstimate } from "@/lib/pulse";
import { ChartStudio, type PlotApi } from "@/components/chart-draw";
import { TradeTicket, type TicketLive } from "@/components/trade-ticket";
import type { PaperOrderInput, WalletOrderInput } from "@/components/order-ticket";
import { SafetyBadge, SafetyCard } from "@/components/safety-badge";
import { ChainChip } from "@/components/chain-chip";
import { explorerName, explorerToken } from "@/lib/chains";
import { hasSafety } from "@/lib/safety";

/** A fill you made on this coin, drawn as a marker on its candle. */
export type ChartTrade = {
  id: string;
  time: number;
  side: "buy" | "sell";
  price: number;
  usd: number;
  source: "paper" | "wallet";
};

/** What you hold right now, drawn as an entry line with live P&L. */
export type ChartPosition = {
  source: "paper" | "wallet";
  entry: number;
  qty: number;
  cost: number;
  /** Wallet entries use the price when the swap was sent, so they are close, not exact. */
  approx?: boolean;
};

/**
 * A resting order drawn as a dashed line. Paper take-profit and stop-loss are added by the chart
 * itself; limit orders from the order ticket pass in here.
 */
export type ChartOrderLine = {
  id: string;
  price: number;
  kind: "take-profit" | "stop-loss" | "limit-buy" | "limit-sell";
  label?: string;
};

type Axis = "mc" | "price";
type Palette = { up: string; down: string; fg: string; faint: string; hot: string; pay: string; well: string; grid: string; chip: string };

const AXIS_KEY = "mt-chart-axis";
const LIVE_MS = 5_000;
const REFRESH_MS = 30_000;

function cssColor(name: string, fallback: string) {
  if (typeof document === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function readAxis(): Axis {
  try {
    return localStorage.getItem(AXIS_KEY) === "price" ? "price" : "mc";
  } catch {
    return "mc";
  }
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
  onLive,
  unread = 0,
  children,
  paper,
  wallet,
  trades = [],
  positions = [],
  orders = [],
  flags = [],
  journal = [],
  onNote,
  onLiq,
  quick,
  onQuick,
  quickSizes,
  seedSol,
  preferPaper,
  orderTicket,
  ordersPanel,
  watchlist,
}: {
  /** Star this coin and open its own alert rule (Watchlist). */
  watchlist?: { starred: boolean; alertOn: boolean; onStar: () => void; onAlerts: () => void };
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
  /** Called with fresh price, market cap and flow every few seconds while the chart is open. */
  onLive?: (token: Token) => void;
  unread?: number;
  children?: ReactNode;
  wallet?: TicketLive;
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
  trades?: ChartTrade[];
  positions?: ChartPosition[];
  orders?: ChartOrderLine[];
  flags?: string[];
  journal?: { id: string; side: string; note?: string }[];
  onNote?: (fillId: string, note: string) => void;
  onLiq?: (floor: number) => void;
  quick?: boolean;
  onQuick?: (on: boolean) => void;
  quickSizes?: number[];
  seedSol?: number | null;
  /** First-trade guide: the ticket opens on Paper. */
  preferPaper?: boolean;
  orderTicket?: {
    signedIn: boolean;
    onPaper: (input: PaperOrderInput) => Promise<{ ok: true } | { ok: false; reason: string }>;
    onWallet: (input: WalletOrderInput) => Promise<boolean>;
  };
  ordersPanel?: ReactNode;
}) {
  const screenRef = useRef<HTMLDivElement>(null);
  useModal(screenRef, true, onClose);
  const [frame, setFrame] = useState<FrameId>("1m");
  const [candles, setCandles] = useState<Candle[]>([]);
  const [live, setLive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hover, setHover] = useState<Candle | null>(null);
  const [axis, setAxisState] = useState<Axis>("mc");
  const [showMa, setShowMa] = useState(false);
  const [showVol, setShowVol] = useState(true);
  const [showTrades, setShowTrades] = useState(true);
  const [showLines, setShowLines] = useState(true);
  const [stale, setStale] = useState(false);
  const [ready, setReady] = useState(0);
  const [plotRev, setPlotRev] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const plotRef = useRef<PlotApi | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const maFastRef = useRef<ISeriesApi<"Line"> | null>(null);
  const maSlowRef = useRef<ISeriesApi<"Line"> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const linesRef = useRef<IPriceLine[]>([]);
  const nowLineRef = useRef<IPriceLine | null>(null);
  const paletteRef = useRef<Palette | null>(null);
  const candlesRef = useRef<Candle[]>([]);
  const tokenRef = useRef(token);
  const onLiveRef = useRef(onLive);
  candlesRef.current = candles;
  tokenRef.current = token;
  onLiveRef.current = onLive;
  const run = useServerFn(loadCandles);
  // Axiom, Pump and Fomo are Solana venues; other chains open the coin on DexScreener.
  const label = token.chain === "solana" ? venueLabel(venue) : "DexScreener";
  const href = buyUrl(venue, token);
  const [liqFloor, setLiqFloor] = useState("");
  const [noteDraft, setNoteDraft] = useState("");
  const bond = bondingEstimate(token);
  const topTen = rug && rug.holders.length > 0 ? rug.holders.slice(0, 10).reduce((sum, holder) => sum + holder.pct, 0) : null;
  const last = candles[candles.length - 1];
  const shown = hover ?? last;
  const up = shown ? shown.close >= shown.open : token.change.h24 >= 0;
  // Supply is fixed for these coins, so market cap is price times one number.
  const mcScale = token.price > 0 && token.marketCap > 0 ? token.marketCap / token.price : 0;
  const scale = axis === "mc" ? mcScale : 0;
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  const fmt = (value: number) => (scale > 0 ? compactUsd(value * scale) : axisPrice(value));
  const spec = CHART_FRAMES.find((item) => item.id === frame) ?? CHART_FRAMES[0];
  const lastPrice = token.price > 0 ? token.price : (last?.close ?? 0);

  function setAxis(next: Axis) {
    setAxisState(next);
    try {
      localStorage.setItem(AXIS_KEY, next);
    } catch {
      /* the choice just won't stick */
    }
  }

  useEffect(() => {
    setAxisState(readAxis());
  }, []);

  // Paper take-profit / stop-loss become order lines, priced off the paper entry.
  const paperPos = positions.find((row) => row.source === "paper");
  const allOrders = useMemo(() => {
    const rows: ChartOrderLine[] = [...orders];
    if (paperPos && paper?.tp) rows.push({ id: "paper-tp", kind: "take-profit", price: paperPos.entry * (1 + paper.tp / 100), label: `Paper TP +${paper.tp}%` });
    if (paperPos && paper?.sl) rows.push({ id: "paper-sl", kind: "stop-loss", price: paperPos.entry * (1 - paper.sl / 100), label: `Paper SL −${paper.sl}%` });
    return rows.filter((row) => row.price > 0);
  }, [orders, paperPos, paper?.tp, paper?.sl]);

  // Candles: load on coin/frame change, then refresh quietly every 30s.
  useEffect(() => {
    let stop = false;
    setLoading(true);
    setHover(null);
    setCandles([]);
    const pull = (first: boolean) => {
      run({ data: { chain: token.chain, pair: token.pair, address: token.address, frame } })
        .then((result) => {
          if (stop) return;
          if (result.candles.length) {
            setCandles(mergeLive(result.candles, tokenRef.current.price, spec.bucket));
            setLive(result.live);
            setStale(false);
          } else if (first) {
            setCandles(estimateCandles(tokenRef.current.price, tokenRef.current.change.h24));
            setLive(false);
          }
        })
        .catch(() => {
          if (stop) return;
          if (first) {
            setCandles(estimateCandles(tokenRef.current.price, tokenRef.current.change.h24));
            setLive(false);
          } else setStale(true);
        })
        .finally(() => {
          if (!stop && first) setLoading(false);
        });
    };
    pull(true);
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") pull(false);
    }, REFRESH_MS);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, [run, token.id, token.chain, token.pair, token.address, frame, spec.bucket]);

  // Live price and market cap from DexScreener every few seconds.
  useEffect(() => {
    if (!token.pair) return;
    let stop = false;
    let misses = 0;
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      loadPairLive(token.chain, token.pair)
        .then((fresh) => {
          if (stop || !fresh || fresh.address !== tokenRef.current.address) return;
          misses = 0;
          setStale(false);
          onLiveRef.current?.({
            ...tokenRef.current,
            price: fresh.price,
            marketCap: fresh.marketCap || tokenRef.current.marketCap,
            liquidity: fresh.liquidity,
            volume: fresh.volume,
            change: fresh.change,
            buys24: fresh.buys24,
            sells24: fresh.sells24,
            buys5: fresh.buys5,
            sells5: fresh.sells5,
          });
        })
        .catch(() => {
          misses += 1;
          if (!stop && misses >= 3) setStale(true);
        });
    };
    const id = window.setInterval(tick, LIVE_MS);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, [token.chain, token.pair]);

  // Fold each live price into the last candle (or open a new one when the bucket rolls over).
  useEffect(() => {
    if (!(token.price > 0)) return;
    setCandles((rows) => (rows.length ? mergeLive(rows, token.price, spec.bucket) : rows));
  }, [token.price, spec.bucket]);

  const hasCandles = candles.length > 0;

  // Build the chart once per coin, frame and axis. Data, lines and markers update in place below.
  useEffect(() => {
    const node = host.current;
    if (!node || !hasCandles) return;
    let dead = false;
    let watcher: ResizeObserver | null = null;

    void import("lightweight-charts").then((lib) => {
      if (dead || !host.current) return;
      const bg = cssColor("--color-bg", "#0a0b0e");
      const fg = cssColor("--color-fg", "#f3f5f7");
      const light = luminance(bg) > 150;
      const palette: Palette = {
        up: cssColor("--color-up", "#3ee08f"),
        down: cssColor("--color-down", "#ff5470"),
        fg,
        faint: cssColor("--color-faint", "#858d9b"),
        hot: cssColor("--color-hot", "#c8f169"),
        pay: cssColor("--color-pay", "#7dd3a8"),
        chip: cssColor("--color-chip", "#1f232b"),
        well: chartWell(bg),
        grid: light ? "rgba(15, 23, 42, 0.07)" : "rgba(244, 245, 247, 0.06)",
      };
      paletteRef.current = palette;
      const instance = lib.createChart(host.current, {
        autoSize: true,
        layout: {
          background: { type: lib.ColorType.Solid, color: palette.well },
          textColor: palette.faint,
          fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
          fontSize: 11,
          attributionLogo: false,
        },
        grid: {
          vertLines: { color: palette.grid },
          horzLines: { color: palette.grid },
        },
        rightPriceScale: {
          borderVisible: false,
          minimumWidth: 84,
          scaleMargins: { top: 0.1, bottom: 0.2 },
        },
        timeScale: {
          borderVisible: false,
          timeVisible: frame !== "1D" && frame !== "3D" && frame !== "1W",
          secondsVisible: false,
          rightOffset: 8,
          barSpacing: 8,
          minBarSpacing: 2,
        },
        localization: {
          priceFormatter: (value: number) => (scaleRef.current > 0 ? compactUsd(value * scaleRef.current) : axisPrice(value)),
        },
        crosshair: {
          mode: lib.CrosshairMode.Normal,
          vertLine: { color: fade(palette.fg, 0.35), style: lib.LineStyle.Dashed, labelBackgroundColor: palette.chip, width: 1 },
          horzLine: { color: fade(palette.fg, 0.35), style: lib.LineStyle.Dashed, labelBackgroundColor: palette.chip, width: 1 },
        },
        // Touch: a vertical swipe over the chart scrolls the coin screen (to the ticket)
        // instead of being swallowed by the chart. Sideways drags still pan candles.
        handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
        handleScale: true,
      });
      if (dead) {
        instance.remove();
        return;
      }
      chartRef.current = instance;
      lib.createTextWatermark(instance.panes()[0], {
        horzAlign: "center",
        vertAlign: "center",
        lines: [{ text: tokenRef.current.symbol.slice(0, 12).toUpperCase(), color: fade(palette.fg, 0.05), fontSize: 64, fontStyle: "600" }],
      });
      const series = instance.addSeries(lib.CandlestickSeries, {
        upColor: palette.up,
        downColor: palette.down,
        wickUpColor: palette.up,
        wickDownColor: palette.down,
        borderVisible: false,
        priceLineVisible: false,
        lastValueVisible: false,
        priceFormat: {
          type: "custom",
          minMove: 0.000000000001,
          formatter: (value: number) => (scaleRef.current > 0 ? compactUsd(value * scaleRef.current) : axisPrice(value)),
        },
      });
      seriesRef.current = series;
      volRef.current = instance.addSeries(lib.HistogramSeries, {
        priceFormat: { type: "volume" },
        priceScaleId: "volume",
        lastValueVisible: false,
        priceLineVisible: false,
      });
      instance.priceScale("volume").applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
      const maLine = { lineWidth: 2 as const, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false };
      maFastRef.current = instance.addSeries(lib.LineSeries, { ...maLine, color: palette.hot });
      maSlowRef.current = instance.addSeries(lib.LineSeries, { ...maLine, color: fade(palette.fg, 0.55) });
      markersRef.current = lib.createSeriesMarkers(series, []);
      nowLineRef.current = series.createPriceLine({
        price: candlesRef.current[candlesRef.current.length - 1]?.close ?? 0,
        color: palette.fg,
        lineWidth: 1,
        lineStyle: lib.LineStyle.Dotted,
        axisLabelVisible: true,
        axisLabelColor: palette.up,
        axisLabelTextColor: "#0b0d10",
        title: "",
      });
      instance.timeScale().fitContent();
      plotRef.current = {
        timeToX: (time) => {
          const x = instance.timeScale().timeToCoordinate(time as UTCTimestamp);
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
      const bump = () => {
        if (!dead) setPlotRev((n) => n + 1);
      };
      instance.timeScale().subscribeVisibleLogicalRangeChange(bump);
      watcher = new ResizeObserver(bump);
      if (host.current) watcher.observe(host.current);
      instance.subscribeCrosshairMove((param) => {
        const stamp = typeof param.time === "number" ? param.time : 0;
        const bar = param.seriesData.get(series);
        if (!stamp || !bar || !("close" in bar) || typeof bar.close !== "number") {
          setHover(null);
          return;
        }
        const match = candlesRef.current.find((item) => item.time === stamp);
        setHover({
          time: stamp,
          open: "open" in bar && typeof bar.open === "number" ? bar.open : (match?.open ?? bar.close),
          high: "high" in bar && typeof bar.high === "number" ? bar.high : (match?.high ?? bar.close),
          low: "low" in bar && typeof bar.low === "number" ? bar.low : (match?.low ?? bar.close),
          close: bar.close,
          volume: match?.volume ?? 0,
        });
      });
      setReady((n) => n + 1);
    });

    return () => {
      dead = true;
      plotRef.current = null;
      watcher?.disconnect();
      chartRef.current?.remove();
      chartRef.current = null;
      seriesRef.current = null;
      volRef.current = null;
      maFastRef.current = null;
      maSlowRef.current = null;
      markersRef.current = null;
      nowLineRef.current = null;
      linesRef.current = [];
    };
  }, [hasCandles, token.id, frame, axis]);

  // Candle, volume and MA data.
  useEffect(() => {
    const series = seriesRef.current;
    const palette = paletteRef.current;
    if (!series || !palette || !candles.length) return;
    series.setData(
      candles.map((bar): CandlestickData<Time> => ({ time: bar.time as UTCTimestamp, open: bar.open, high: bar.high, low: bar.low, close: bar.close })),
    );
    volRef.current?.setData(
      showVol
        ? candles.map((bar): HistogramData<Time> => ({
            time: bar.time as UTCTimestamp,
            value: bar.volume,
            color: fade(bar.close >= bar.open ? palette.up : palette.down, 0.3),
          }))
        : [],
    );
    chartRef.current?.priceScale("right").applyOptions({ scaleMargins: { top: 0.1, bottom: showVol ? 0.2 : 0.06 } });
    maFastRef.current?.setData(showMa ? movingAverage(candles, 7) : []);
    maSlowRef.current?.setData(showMa ? movingAverage(candles, 21) : []);
    const close = candles[candles.length - 1];
    const rising = close.close >= (candles[candles.length - 2]?.close ?? close.open);
    nowLineRef.current?.applyOptions({
      price: close.close,
      axisLabelColor: rising ? palette.up : palette.down,
      color: fade(rising ? palette.up : palette.down, 0.8),
    });
    setPlotRev((n) => n + 1);
  }, [candles, showVol, showMa, ready]);

  // Your fills as markers on the bar they landed in.
  useEffect(() => {
    const plugin = markersRef.current;
    const palette = paletteRef.current;
    if (!plugin || !palette) return;
    plugin.setMarkers(showTrades ? tradeMarkers(trades, candles, spec.bucket, palette) : []);
  }, [trades, candles, spec.bucket, showTrades, ready]);

  // Entry and order lines.
  useEffect(() => {
    const series = seriesRef.current;
    const palette = paletteRef.current;
    if (!series || !palette) return;
    for (const line of linesRef.current) series.removePriceLine(line);
    linesRef.current = [];
    if (!showLines) return;
    for (const pos of positions) {
      if (!(pos.entry > 0)) continue;
      const color = pos.source === "paper" ? palette.hot : palette.pay;
      linesRef.current.push(
        series.createPriceLine({
          price: pos.entry,
          color,
          lineWidth: 2,
          lineStyle: 0,
          axisLabelVisible: true,
          axisLabelColor: color,
          axisLabelTextColor: "#0b0d10",
          title: pos.source === "paper" ? "Paper entry" : pos.approx ? "Wallet entry ≈" : "Wallet entry",
        }),
      );
    }
    for (const order of allOrders) {
      const color = order.kind === "stop-loss" ? palette.down : order.kind === "take-profit" ? palette.up : palette.fg;
      linesRef.current.push(
        series.createPriceLine({
          price: order.price,
          color: fade(color, 0.9),
          lineWidth: 1,
          lineStyle: 2,
          axisLabelVisible: true,
          axisLabelColor: color,
          axisLabelTextColor: "#0b0d10",
          title: order.label ?? orderTitle(order.kind),
        }),
      );
    }
  }, [positions, allOrders, showLines, ready]);

  const pnlRows = positions
    .filter((pos) => pos.entry > 0 && pos.qty > 0)
    .map((pos) => {
      const value = pos.qty * lastPrice;
      const pnl = value - pos.cost;
      return { ...pos, value, pnl, pnlPct: pos.cost > 0 ? (pnl / pos.cost) * 100 : 0 };
    });
  const toggles: { id: string; label: string; on: boolean; set: (on: boolean) => void; tone: string }[] = [
    { id: "trades", label: "My trades", on: showTrades, set: setShowTrades, tone: "border-fg bg-fg text-bg" },
    { id: "lines", label: "Lines", on: showLines, set: setShowLines, tone: "border-fg bg-fg text-bg" },
    { id: "ma", label: "MA", on: showMa, set: setShowMa, tone: "border-hot bg-hot text-bg" },
    { id: "vol", label: "Vol", on: showVol, set: setShowVol, tone: "border-fg bg-fg text-bg" },
  ];

  return (
    <div ref={screenRef} role="dialog" aria-modal="true" aria-label={`${token.symbol} chart and trade`} tabIndex={-1} className="pb-safe px-safe fixed inset-0 z-40 flex flex-col bg-bg text-fg outline-none">
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-3 py-2.5 sm:px-4">
        <button type="button" onClick={onClose} className="h-9 rounded-full border border-line px-3.5 text-sm font-medium text-muted hover:bg-raise hover:text-fg">
          Back
        </button>
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold tracking-tight">
            {token.symbol} <span className="ml-0.5 text-sm font-normal text-faint">{token.name}</span>
          </h2>
          <div className="flex items-center gap-1.5 text-xs text-faint">
            <ChainChip chain={token.chain} />
            <a
              href={explorerToken(token.chain, token.address)}
              target="_blank"
              rel="noreferrer"
              title={`Open on ${explorerName(token.chain)}`}
              className="font-mono underline-offset-2 hover:text-fg hover:underline"
            >
              {shortAddr(token.address)}
            </a>
            <SafetyBadge token={token} deep />
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="text-right" aria-live="off">
            <div className="text-lg font-semibold tracking-tight tabular-nums">{money(token.marketCap)} <span className="text-xs font-medium text-faint">MC</span></div>
            <div className="flex items-center justify-end gap-1.5 text-xs tabular-nums">
              <span className="text-faint">{price(token.price)}</span>
              <span className={cn("font-medium", token.change.h24 >= 0 ? "text-up" : "text-down")}>{pct(token.change.h24)} 24h</span>
            </div>
          </div>
          <div className="hidden text-right text-xs text-faint sm:block">
            <div className="tabular-nums">Liq {money(token.liquidity)}</div>
            <div className="tabular-nums">Vol {money(token.volume)}</div>
          </div>
          {watchlist ? (
            <>
              <button
                type="button"
                aria-label={watchlist.starred ? `Unstar ${token.symbol}` : `Star ${token.symbol}`}
                aria-pressed={watchlist.starred}
                title={watchlist.starred ? "On your watchlist" : "Add to watchlist"}
                onClick={watchlist.onStar}
                className={cn(
                  "grid size-9 place-items-center rounded-full border border-line text-muted hover:bg-raise hover:text-fg",
                  watchlist.starred && "border-hot/50 text-hot",
                )}
              >
                <Star className="size-4" fill={watchlist.starred ? "currentColor" : "none"} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={`Alerts for ${token.symbol}`}
                title="Price move and volume spike alerts for this coin"
                onClick={watchlist.onAlerts}
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3 text-sm font-medium text-muted hover:bg-raise hover:text-fg",
                  watchlist.alertOn && "border-hot/50 text-hot",
                )}
              >
                <BellRing className="size-4" aria-hidden="true" />
                <span className="hidden sm:inline">Alerts</span>
              </button>
            </>
          ) : null}
          <button
            type="button"
            aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
            onClick={onInbox}
            className="relative grid size-9 place-items-center rounded-full border border-line text-muted hover:bg-raise hover:text-fg"
          >
            <Bell className="size-4" aria-hidden="true" />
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
        <section aria-label="Chart" className="flex h-[min(68dvh,34rem)] min-w-0 shrink-0 flex-col lg:h-auto lg:min-h-0 lg:flex-1 lg:shrink">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-line px-2 py-2">
            <div role="radiogroup" aria-label="Candle interval" className="no-scrollbar flex min-w-0 basis-full items-center gap-0.5 overflow-x-auto sm:basis-0 sm:flex-1">
              {CHART_FRAMES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={frame === item.id}
                  onClick={() => setFrame(item.id)}
                  className={cn(
                    "h-7 shrink-0 rounded-full px-2.5 text-xs font-medium tabular-nums",
                    frame === item.id ? "bg-hot text-bg" : "text-faint hover:bg-raise hover:text-fg",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div role="radiogroup" aria-label="Right axis" className="flex shrink-0 items-center rounded-full border border-line p-0.5">
              {(["mc", "price"] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={axis === id}
                  disabled={id === "mc" && mcScale <= 0}
                  onClick={() => setAxis(id)}
                  className={cn(
                    "h-6 rounded-full px-2.5 text-xs font-medium disabled:opacity-40",
                    axis === id ? "bg-fg text-bg" : "text-muted hover:text-fg",
                  )}
                >
                  {id === "mc" ? "MC" : "Price"}
                </button>
              ))}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {toggles.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={item.on}
                  onClick={() => item.set(!item.on)}
                  className={cn("h-7 shrink-0 rounded-full border px-2.5 text-xs font-medium", item.on ? item.tone : "border-line text-muted hover:text-fg")}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          {shown ? (
            <div className="grid grid-cols-4 gap-px border-b border-line bg-line text-[0.6875rem] sm:grid-cols-8">
              <Stat label={hover ? (scale > 0 ? "MC" : "Close") : scale > 0 ? "MC now" : "Last"} value={fmt(shown.close)} tone={up ? "up" : "down"} />
              <Stat label="Open" value={fmt(shown.open)} />
              <Stat label="High" value={fmt(shown.high)} tone="up" />
              <Stat label="Low" value={fmt(shown.low)} tone="down" />
              <Stat label="Change" value={pct(((shown.close - shown.open) / shown.open) * 100)} tone={up ? "up" : "down"} />
              <Stat label="Vol" value={shown.volume > 0 ? money(shown.volume) : "—"} />
              <Stat label="5m buys" value={String(token.buys5 || 0)} tone="up" />
              <Stat label="5m sells" value={String(token.sells5 || 0)} tone="down" />
            </div>
          ) : null}
          <div className="flex min-h-52 flex-1 overflow-hidden lg:min-h-0">
            <ChartStudio tokenId={token.id} plot={plotRef} revision={plotRev}>
              {loading && candles.length === 0 ? (
                <div className="absolute inset-0 grid place-items-center text-sm text-muted">Loading chart…</div>
              ) : null}
              <div ref={host} className="absolute inset-0" />
              {pnlRows.length > 0 && showLines ? (
                <div className="pointer-events-none absolute left-2 top-12 z-10 flex max-w-[calc(100%-6rem)] flex-col gap-1 lg:top-2">
                  {pnlRows.map((row) => (
                    <div
                      key={row.source}
                      className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg border border-line/70 bg-bg/85 px-2 py-1 text-[0.6875rem] tabular-nums shadow-sm backdrop-blur"
                    >
                      <span className={cn("size-2 rounded-full", row.source === "paper" ? "bg-hot" : "bg-pay")} aria-hidden="true" />
                      <span className="font-semibold">{row.source === "paper" ? "Paper" : "Wallet"}</span>
                      <span className="text-faint">
                        in at {fmt(row.entry)}
                        {row.approx ? " ≈" : ""}
                      </span>
                      <span className="text-muted">{money(row.value)}</span>
                      <span className={cn("font-semibold", row.pnl >= 0 ? "text-up" : "text-down")}>
                        {row.pnl >= 0 ? "+" : "−"}
                        {money(Math.abs(row.pnl))} ({pct(row.pnlPct)})
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
              <p className="pointer-events-none absolute bottom-9 left-2 z-10 flex items-center gap-1.5 rounded-md bg-bg/60 px-1.5 py-0.5 text-[0.6875rem] text-faint backdrop-blur">
                <span
                  className={cn("size-1.5 rounded-full", stale ? "bg-down" : live ? "bg-up motion-safe:animate-pulse" : "bg-hot")}
                  aria-hidden="true"
                />
                {stale ? "Feed paused, retrying" : live ? "Live" : loading ? "Loading candles…" : "Estimated path, no pool candles yet"} · {token.symbol}/
                {scale > 0 ? "MC" : "USD"} · {frame}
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
            seedSol={seedSol}
            preferPaper={preferPaper}
            orders={orderTicket}
          />
          {ordersPanel}
          <div className="min-h-0 flex-1 overflow-y-auto">
          <SafetyCard token={token} rug={rug} loading={rugLoading} />
          <div className="grid grid-cols-3 gap-2 p-3 text-center">
            <Cell label="Mcap" value={money(token.marketCap)} />
            <Cell label="Liq" value={money(token.liquidity)} />
            <Cell
              label="Rug"
              value={hasSafety(token.chain) ? (rugLoading ? "…" : (rug?.label ?? "—")) : "n/a"}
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
            {rug?.tax ? (
              <Cell
                label="Tax B/S"
                value={`${rug.tax.buy == null ? "?" : rug.tax.buy.toFixed(rug.tax.buy >= 10 || rug.tax.buy === 0 ? 0 : 1)}/${rug.tax.sell == null ? "?" : rug.tax.sell.toFixed(rug.tax.sell >= 10 || rug.tax.sell === 0 ? 0 : 1)}%`}
                tone={rug.honeypot || (rug.tax.sell ?? 0) >= 10 || (rug.tax.buy ?? 0) >= 10 ? "down" : "up"}
              />
            ) : (
              <Cell label="Freeze" value={rug?.freezeOn == null ? "—" : rug.freezeOn ? "On" : "Off"} tone={rug?.freezeOn ? "down" : "up"} />
            )}
            <Cell label="LP" value={rug?.locked == null ? "—" : rug.locked >= 90 ? "Locked" : `${rug.locked.toFixed(0)}%`} />
            <Cell label="Vol" value={money(token.volume)} />
            <Cell label="5m" value={pct(token.change.m5)} tone={token.change.m5 >= 0 ? "up" : "down"} />
            <Cell label="1h" value={pct(token.change.h1)} tone={token.change.h1 >= 0 ? "up" : "down"} />
            {bond != null ? <Cell label="Bond est." value={`${bond.toFixed(0)}%`} tone="hot" /> : null}
          </div>
          {flags.length > 0 ? (
            <div className="flex flex-wrap gap-1 px-3">
              {flags.map((flag) => (
                <span key={flag} className="rounded-full bg-down/10 px-2 py-0.5 text-[0.6875rem] font-medium text-down ring-1 ring-inset ring-down/20">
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
  const rows: LineData<Time>[] = [];
  let sum = 0;
  for (let i = 0; i < candles.length; i += 1) {
    sum += candles[i].close;
    if (i >= length) sum -= candles[i - length].close;
    if (i >= length - 1) rows.push({ time: candles[i].time as UTCTimestamp, value: sum / length });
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
      <div className="text-[0.6875rem] text-faint">{label}</div>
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

/** The plot sits a touch darker than the page so candles read clearly, in the theme's own hue. */
function chartWell(bg: string) {
  if (luminance(bg) > 150) return mixHex(bg, "#ffffff", 0.5);
  return mixHex(bg, "#000000", 0.28);
}

/** Put a live price into the candle it belongs to, opening a new candle when the bucket rolls over. */
function mergeLive(rows: Candle[], live: number, bucket: number): Candle[] {
  if (!rows.length || !(live > 0) || !(bucket > 0)) return rows;
  const last = rows[rows.length - 1];
  const now = Math.floor(Date.now() / 1000 / bucket) * bucket;
  if (now < last.time) return rows;
  if (now === last.time) {
    if (last.close === live && last.high >= live && last.low <= live) return rows;
    const next = rows.slice();
    next[next.length - 1] = { ...last, close: live, high: Math.max(last.high, live), low: Math.min(last.low, live) };
    return next;
  }
  // Skip filling long gaps: a quiet pool shows its gap, and only the current bucket is opened.
  return [...rows, { time: now, open: last.close, high: Math.max(last.close, live), low: Math.min(last.close, live), close: live, volume: 0 }];
}

function orderTitle(kind: ChartOrderLine["kind"]) {
  if (kind === "take-profit") return "Take profit";
  if (kind === "stop-loss") return "Stop loss";
  if (kind === "limit-buy") return "Limit buy";
  return "Limit sell";
}

/** One marker per side per candle, sized by how much you traded there. */
function tradeMarkers(trades: ChartTrade[], candles: Candle[], bucket: number, palette: Palette): SeriesMarker<Time>[] {
  if (!trades.length || !candles.length) return [];
  const first = candles[0].time;
  const groups = new Map<string, { time: number; side: "buy" | "sell"; usd: number; count: number; wallet: boolean; paper: boolean }>();
  for (const trade of trades) {
    const seconds = Math.floor(trade.time / 1000);
    const time = Math.floor(seconds / bucket) * bucket;
    if (time < first) continue;
    const key = `${time}:${trade.side}`;
    const row = groups.get(key) ?? { time, side: trade.side, usd: 0, count: 0, wallet: false, paper: false };
    row.usd += trade.usd;
    row.count += 1;
    if (trade.source === "wallet") row.wallet = true;
    else row.paper = true;
    groups.set(key, row);
  }
  const times = new Set(candles.map((bar) => bar.time));
  return [...groups.values()]
    .filter((row) => times.has(row.time))
    .sort((a, b) => a.time - b.time)
    .map((row) => ({
      time: row.time as UTCTimestamp,
      position: row.side === "buy" ? ("belowBar" as const) : ("aboveBar" as const),
      shape: row.side === "buy" ? ("arrowUp" as const) : ("arrowDown" as const),
      color: row.side === "buy" ? palette.up : palette.down,
      size: row.usd >= 1000 ? 1.6 : 1.1,
      text: `${row.side === "buy" ? "B" : "S"} ${compactUsd(row.usd)}${row.wallet && !row.paper ? " · W" : ""}`,
    }));
}
