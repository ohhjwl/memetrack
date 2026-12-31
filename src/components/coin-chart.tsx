import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useModal } from "@/lib/a11y";
import { Bell, BellRing, ChevronDown, Pin, Star, GitCompareArrows } from "lucide-react";
import type {
  CandlestickData,
  HistogramData,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  ISeriesMarkersPluginApi,
  LineData,
  LogicalRange,
  SeriesDataItemTypeMap,
  SeriesMarker,
  SeriesType,
  Time,
  UTCTimestamp,
  WhitespaceData,
} from "lightweight-charts";
import { FRAME_KEY, fetchCandles, frameQuery, peekCandles, savedFrame } from "@/lib/candle-client";
import {
  CHART_FRAMES,
  DEFAULT_INDICATORS,
  DEFAULT_PINNED,
  FRAME_GROUPS,
  INDICATOR_INFO,
  candleIndexAt,
  computeIndicators,
  estimatePath,
  filterFills,
  frameSpec,
  groupFills,
  isFrameId,
  lowerPanes,
  mergeLive,
  mergeOlder,
  mergeRefresh,
  onlyTailChanged,
  readIndicators,
  retryDelay,
  summarizeFills,
  type Candle,
  type CandleFills,
  type FrameId,
  type IndicatorConfig,
  type IndicatorId,
  type Series,
  type TradeFilter,
} from "@/lib/chart-core";
import { Segmented, Switch } from "@/components/controls";
import { loadPairLive, type RugReport, type Token } from "@/lib/market";
import type { Safety } from "@/lib/paper";
import { cn, money, pct, price, shortAddr } from "@/lib/utils";
import { buyUrl, venueLabel, type VenueId } from "@/lib/venues";
import { bondingEstimate } from "@/lib/pulse";
import { ChartStudio, type PlotApi } from "@/components/chart-draw";
import { ChartWaiting } from "@/components/chart-waiting";
import { CalloutsMenu, CalloutsStrip, CoinCallChip } from "@/components/chart-callouts";
import { useCallouts } from "@/lib/callouts-store";
import { CALL_KINDS, type Call } from "@/lib/callouts-core";
import { TradeTicket, type TicketLive } from "@/components/trade-ticket";
import type { PaperOrderInput, WalletOrderInput } from "@/components/order-ticket";
import type { RecurringInput } from "@/components/recurring-buys";
import { SafetyBadge, SafetyCard } from "@/components/safety-badge";
import { ActivityCard, DepthCard, FactsCard } from "@/components/coin-detail";
import { marketFacts, type Fact } from "@/lib/coin-detail-core";
import { HoldersCard } from "@/components/holders-card";
import { ChainChip } from "@/components/chain-chip";
import { ShareCoinButton } from "@/components/share-coin";
import { PaperCoinCard, type MadeCoinActions } from "@/components/paper-coin-card";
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
const PINNED_KEY = "mt-chart-frames";
const IND_KEY = "mt-chart-ind";
const TRADES_KEY = "mt-chart-trades";
const CALLS_KEY = "mt-chart-callouts";
const LIVE_MS = 5_000;
/** Bars shown when a chart opens; scroll or pinch for more. */
const OPEN_BARS = 160;
/** Paging back stops after this many candles so a long-lived coin can't grow without end. */
const MAX_BARS = 6000;

/** Start fetching the chart engine with this file, not after the candles arrive. */
const chartEngine = () => import("lightweight-charts");
if (typeof window !== "undefined") void chartEngine().catch(() => undefined);

/**
 * Where the candles stand. "loading": first read under way. "retrying": it failed, asking again.
 * "live": real candles. "none": GeckoTerminal answered and this coin has no candles.
 */
type Feed = "loading" | "retrying" | "live" | "none";
export type CallPrefs = { marks: boolean; strip: boolean };
type TradePrefs = { show: boolean; filter: TradeFilter; lines: boolean };
type IndSeries = {
  maFast: ISeriesApi<"Line">;
  maSlow: ISeriesApi<"Line">;
  emaFast: ISeriesApi<"Line">;
  emaSlow: ISeriesApi<"Line">;
  bbUpper: ISeriesApi<"Line">;
  bbMid: ISeriesApi<"Line">;
  bbLower: ISeriesApi<"Line">;
  vwap: ISeriesApi<"Line">;
  rsi?: ISeriesApi<"Line">;
  macdHist?: ISeriesApi<"Histogram">;
  macdLine?: ISeriesApi<"Line">;
  macdSignal?: ISeriesApi<"Line">;
};

/** Indicator colours: the theme's lime and greens first, then two extra hues that read on Ink and on light themes. */
const SKY = "#6cc4ff";
const VIOLET = "#b49cff";
const AMBER = "#ffb547";

function stored<T>(key: string, read: (raw: string | null) => T): T {
  if (typeof window === "undefined") return read(null);
  try {
    return read(localStorage.getItem(key));
  } catch {
    return read(null);
  }
}

function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* the choice just won't stick */
  }
}

function parseJson(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

const readCallPrefs = () =>
  stored<CallPrefs>(CALLS_KEY, (raw) => {
    const v = parseJson(raw) as Partial<CallPrefs> | null;
    return { marks: v?.marks !== false, strip: v?.strip !== false };
  });
const readPinned = () =>
  stored<FrameId[]>(PINNED_KEY, (raw) => {
    const list = parseJson(raw);
    const ids = Array.isArray(list) ? list.filter(isFrameId) : [];
    return ids.length ? ids : DEFAULT_PINNED;
  });
const readInd = () => stored<IndicatorConfig>(IND_KEY, (raw) => readIndicators(parseJson(raw)));
const readTradePrefs = () =>
  stored<TradePrefs>(TRADES_KEY, (raw) => {
    const v = parseJson(raw) as Partial<TradePrefs> | null;
    const filter = v?.filter === "paper" || v?.filter === "wallet" ? v.filter : "all";
    return { show: v?.show !== false, filter, lines: v?.lines !== false };
  });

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
  madeCoin,
  ordersPanel,
  watchlist,
  onOpenWallet,
  onCompare,
}: {
  /** Put this coin in the Compare tab and open it. */
  onCompare?: () => void;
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
  /** Actions for coins made on MemeTrack (chain "paper"). */
  madeCoin?: MadeCoinActions;
  orderTicket?: {
    signedIn: boolean;
    onPaper: (input: PaperOrderInput) => Promise<{ ok: true } | { ok: false; reason: string }>;
    onWallet: (input: WalletOrderInput) => Promise<boolean>;
    onRecurring?: (input: RecurringInput) => Promise<{ ok: true } | { ok: false; reason: string }>;
  };
  ordersPanel?: ReactNode;
  /** Opens a Solana wallet in the wallet tracker (top holders, dev wallet). */
  onOpenWallet?: (address: string) => void;
}) {
  const screenRef = useRef<HTMLDivElement>(null);
  useModal(screenRef, true, onClose);
  const [frame, setFrameState] = useState<FrameId>(savedFrame);
  const [pinned, setPinnedState] = useState<FrameId[]>(readPinned);
  const [ind, setIndState] = useState<IndicatorConfig>(readInd);
  const [tradePrefs, setTradePrefsState] = useState<TradePrefs>(readTradePrefs);
  const [menu, setMenu] = useState<null | "frames" | "ind" | "trades" | "calls">(null);
  const [older, setOlder] = useState<"idle" | "loading" | "done">("idle");
  const [candles, setCandles] = useState<Candle[]>([]);
  const [feed, setFeed] = useState<Feed>("loading");
  const [attempt, setAttempt] = useState(0);
  const live = feed === "live";
  /** Drawing the rough price path because there are no candles to draw. */
  const estimated = feed === "none";
  const [callPrefs, setCallPrefsState] = useState<CallPrefs>(readCallPrefs);
  const { calls } = useCallouts();
  const [hover, setHover] = useState<Candle | null>(null);
  const [axis, setAxisState] = useState<Axis>("mc");
  const showTrades = tradePrefs.show;
  const showLines = tradePrefs.lines;
  const showVol = ind.vol.on && !estimated;
  const [stale, setStale] = useState(false);
  const [ready, setReady] = useState(0);
  const [plotRev, setPlotRev] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const plotRef = useRef<PlotApi | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const indRef = useRef<IndSeries | null>(null);
  const rangeRef = useRef<{ key: string; range: LogicalRange | null }>({ key: "", range: null });
  const olderRef = useRef<() => void>(() => {});
  const jumpRef = useRef(0);
  const olderBusy = useRef(false);
  const pendingViewRef = useRef<{ key: string; saved: LogicalRange | null } | null>(null);
  const frameRef = useRef(frame);
  frameRef.current = frame;
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const callMarksRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const pathRef = useRef<ISeriesApi<"Line"> | null>(null);
  const drawnRef = useRef<{ series: unknown; ind: IndicatorConfig; rows: Candle[] } | null>(null);
  const linesRef = useRef<IPriceLine[]>([]);
  const nowLineRef = useRef<IPriceLine | null>(null);
  const paletteRef = useRef<Palette | null>(null);
  const candlesRef = useRef<Candle[]>([]);
  const tokenRef = useRef(token);
  const onLiveRef = useRef(onLive);
  candlesRef.current = candles;
  tokenRef.current = token;
  onLiveRef.current = onLive;
  // Axiom, Pump and Fomo are Solana venues; other chains open the coin on DexScreener.
  const made = token.chain === "paper";
  const label = token.chain === "solana" ? venueLabel(venue) : "DexScreener";
  const href = buyUrl(venue, token);
  const [liqFloor, setLiqFloor] = useState("");
  const [noteDraft, setNoteDraft] = useState("");
  const bond = bondingEstimate(token);
  const topTen = rug && rug.holders.length > 0 ? rug.holders.slice(0, 10).reduce((sum, holder) => sum + holder.pct, 0) : null;
  const last = candles[candles.length - 1];
  const shown = hover ?? last;
  /** The candle in the stats row. The rough path has no real open, high or low, so it shows none. */
  const bar = estimated ? undefined : shown;
  const up = shown ? shown.close >= shown.open : token.change.h24 >= 0;
  // Supply is fixed for these coins, so market cap is price times one number.
  const mcScale = token.price > 0 && token.marketCap > 0 ? token.marketCap / token.price : 0;
  const scale = axis === "mc" ? mcScale : 0;
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  const fmt = (value: number) => (scale > 0 ? compactUsd(value * scale) : axisPrice(value));
  const spec = frameSpec(frame);
  const panes = lowerPanes(ind);
  const paneKey = panes.join(",");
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

  function setFrame(next: FrameId) {
    setFrameState(next);
    save(FRAME_KEY, next);
  }

  function togglePin(id: FrameId) {
    setPinnedState((list) => {
      const next = list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
      const keep = next.length ? next : [id];
      save(PINNED_KEY, JSON.stringify(keep));
      return keep;
    });
  }

  function setInd(next: IndicatorConfig) {
    setIndState(next);
    save(IND_KEY, JSON.stringify(next));
  }

  function setTradePrefs(patch: Partial<TradePrefs>) {
    setTradePrefsState((prev) => {
      const next = { ...prev, ...patch };
      save(TRADES_KEY, JSON.stringify(next));
      return next;
    });
  }

  // Paper take-profit / stop-loss become order lines, priced off the paper entry.
  const paperPos = positions.find((row) => row.source === "paper");
  const allOrders = useMemo(() => {
    const rows: ChartOrderLine[] = [...orders];
    if (paperPos && paper?.tp) rows.push({ id: "paper-tp", kind: "take-profit", price: paperPos.entry * (1 + paper.tp / 100), label: `Paper TP +${paper.tp}%` });
    if (paperPos && paper?.sl) rows.push({ id: "paper-sl", kind: "stop-loss", price: paperPos.entry * (1 - paper.sl / 100), label: `Paper SL −${paper.sl}%` });
    return rows.filter((row) => row.price > 0);
  }, [orders, paperPos, paper?.tp, paper?.sl]);

  function setCallPrefs(patch: Partial<CallPrefs>) {
    setCallPrefsState((prev) => {
      const next = { ...prev, ...patch };
      save(CALLS_KEY, JSON.stringify(next));
      return next;
    });
  }

  // Candles: show the last read of this chart at once if there is one, then keep reading. A failed
  // read is never drawn as anything: the chart says it's loading and asks again.
  useEffect(() => {
    let stop = false;
    let timer = 0;
    let misses = 0;
    const query = frameQuery({ chain: token.chain, pair: token.pair, address: token.address }, frame);
    const withLive = (rows: Candle[]) => mergeLive(rows, tokenRef.current.price, spec, Date.now() / 1000);
    const known = peekCandles(query);
    let real = known !== null;
    setHover(null);
    setStale(false);
    setCandles(known ? withLive(known) : []);
    setFeed(known ? "live" : "loading");
    setOlder(spec.source === "trades" ? "done" : "idle");
    const later = (ms: number) => {
      timer = window.setTimeout(pull, ms);
    };
    const pull = () => {
      if (document.visibilityState !== "visible") {
        later(2_000);
        return;
      }
      void fetchCandles(query).then((result) => {
        if (stop) return;
        if (result.status === "ok") {
          const wasReal = real;
          real = true;
          misses = 0;
          // Keep history paged in earlier (and seconds candles from earlier swaps) in front of the fresh read.
          setCandles((rows) => withLive(wasReal ? mergeRefresh(rows, result.candles) : result.candles));
          setFeed("live");
          setStale(false);
          later(spec.refreshMs);
        } else if (result.status === "none") {
          misses = 0;
          if (!real) setFeed("none");
          later(spec.refreshMs);
        } else {
          misses += 1;
          if (real) setStale(true);
          else setFeed((now) => (now === "none" ? now : "retrying"));
          later(retryDelay(misses));
        }
      });
    };
    pull();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [token.id, token.chain, token.pair, token.address, frame, spec, attempt]);

  // No candles exist for this coin: draw the rough path from its reported price changes, and keep it
  // current. Seconds charts have nothing to estimate, they just say there were no recent swaps.
  useEffect(() => {
    if (feed !== "none") return;
    setCandles(spec.source === "trades" ? [] : estimatePath(token.price, token.change, token.created, Math.floor(Date.now() / 1000)));
  }, [feed, spec, token.price, token.change, token.created]);

  // Scrolling to the left edge pages in older candles (GeckoTerminal before_timestamp).
  olderRef.current = () => {
    const rows = candlesRef.current;
    if (olderBusy.current || older !== "idle" || !live || !rows.length || spec.source !== "ohlcv") return;
    if (rows.length >= MAX_BARS) {
      setOlder("done");
      return;
    }
    const at = `${token.id}:${frame}`;
    setOlder("loading");
    olderBusy.current = true;
    void fetchCandles(frameQuery(token, frame, rows[0].time))
      .then((result) => {
        if (`${tokenRef.current.id}:${frameRef.current}` !== at) return;
        if (result.status === "down") {
          setOlder("idle");
          return;
        }
        const fresh = result.candles.filter((row) => row.time < rows[0].time + spec.bucket);
        if (!fresh.length) {
          setOlder("done");
          return;
        }
        setCandles((current) => (current.length && current[0].time === rows[0].time ? mergeOlder(fresh, current) : current));
        setOlder("idle");
      })
      .finally(() => {
        olderBusy.current = false;
      });
  };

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
            volumes: fresh.volumes,
            trades: fresh.trades,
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
    if (!live || !(token.price > 0)) return;
    setCandles((rows) => (rows.length ? mergeLive(rows, token.price, spec, Date.now() / 1000) : rows));
  }, [live, token.price, spec]);

  const hasCandles = candles.length > 0;

  // Build the chart once per coin, frame and axis. Data, lines and markers update in place below.
  useEffect(() => {
    const node = host.current;
    if (!node || !hasCandles) return;
    let dead = false;
    let watcher: ResizeObserver | null = null;

    void chartEngine().then((lib) => {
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
          timeVisible: spec.group !== "Days",
          secondsVisible: spec.group === "Seconds",
          rightOffset: 8,
          barSpacing: 8,
          minBarSpacing: 2,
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
        // The rough path is a dashed line, never candles: there is no open, high or low to show.
        upColor: estimated ? "transparent" : palette.up,
        downColor: estimated ? "transparent" : palette.down,
        wickUpColor: estimated ? "transparent" : palette.up,
        wickDownColor: estimated ? "transparent" : palette.down,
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
      const scaled = {
        type: "custom" as const,
        minMove: 0.000000000001,
        formatter: (value: number) => (scaleRef.current > 0 ? compactUsd(value * scaleRef.current) : axisPrice(value)),
      };
      const overlay = (color: string, extra: { lineWidth?: 1 | 2; lineStyle?: number } = {}) =>
        instance.addSeries(lib.LineSeries, {
          color,
          lineWidth: extra.lineWidth ?? 2,
          lineStyle: extra.lineStyle ?? lib.LineStyle.Solid,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
          priceFormat: scaled,
        });
      pathRef.current = estimated ? overlay(palette.faint, { lineStyle: lib.LineStyle.Dashed }) : null;
      const indicators: IndSeries = {
        maFast: overlay(palette.hot),
        maSlow: overlay(fade(palette.fg, 0.6)),
        emaFast: overlay(SKY),
        emaSlow: overlay(VIOLET),
        bbUpper: overlay(fade(palette.fg, 0.4), { lineWidth: 1 }),
        bbMid: overlay(fade(palette.fg, 0.3), { lineWidth: 1, lineStyle: lib.LineStyle.Dashed }),
        bbLower: overlay(fade(palette.fg, 0.4), { lineWidth: 1 }),
        vwap: overlay(AMBER),
      };
      // RSI and MACD each get their own pane under the price.
      const lower = paneKey ? paneKey.split(",") : [];
      lower.forEach((kind, i) => {
        const pane = i + 1;
        const base = { priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false };
        if (kind === "rsi") {
          const rsiSeries = instance.addSeries(
            lib.LineSeries,
            { ...base, color: palette.hot, lineWidth: 2, priceFormat: { type: "custom", minMove: 0.01, formatter: (v: number) => v.toFixed(0) } },
            pane,
          );
          for (const level of [70, 30]) {
            rsiSeries.createPriceLine({ price: level, color: fade(palette.fg, 0.3), lineWidth: 1, lineStyle: lib.LineStyle.Dotted, axisLabelVisible: false, title: "" });
          }
          rsiSeries.createPriceLine({ price: 50, color: fade(palette.fg, 0.12), lineWidth: 1, lineStyle: lib.LineStyle.Dotted, axisLabelVisible: false, title: "" });
          indicators.rsi = rsiSeries;
        } else {
          indicators.macdHist = instance.addSeries(lib.HistogramSeries, { ...base, lastValueVisible: false, priceFormat: scaled }, pane);
          indicators.macdLine = instance.addSeries(lib.LineSeries, { ...base, color: palette.fg, lineWidth: 1, priceFormat: scaled }, pane);
          indicators.macdSignal = instance.addSeries(lib.LineSeries, { ...base, color: palette.hot, lineWidth: 1, priceFormat: scaled }, pane);
        }
        instance.priceScale("right", pane).applyOptions({ borderVisible: false, minimumWidth: 84, scaleMargins: { top: 0.12, bottom: 0.08 } });
      });
      const allPanes = instance.panes();
      allPanes[0]?.setStretchFactor(lower.length ? 3 : 1);
      for (let i = 1; i < allPanes.length; i += 1) allPanes[i].setStretchFactor(1);
      indRef.current = indicators;
      markersRef.current = lib.createSeriesMarkers(series, []);
      callMarksRef.current = lib.createSeriesMarkers(series, []);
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
      // Same coin and frame (axis or panes changed): keep the view. Otherwise open on the latest candles.
      const viewKey = `${tokenRef.current.id}:${frame}`;
      // The view is set once the first data lands (see the data effect); a range on an empty series is lost.
      pendingViewRef.current = { key: viewKey, saved: rangeRef.current.key === viewKey ? rangeRef.current.range : null };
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
      instance.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        bump();
        rangeRef.current = { key: viewKey, range };
        if (range && range.from < 12) olderRef.current();
      });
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
      indRef.current = null;
      markersRef.current = null;
      callMarksRef.current = null;
      pathRef.current = null;
      nowLineRef.current = null;
      linesRef.current = [];
    };
  }, [hasCandles, token.id, frame, spec.group, axis, paneKey, estimated]);

  const studies = useMemo(() => computeIndicators(candles, ind, spec), [candles, ind, spec]);

  // Candle, volume and indicator data.
  useEffect(() => {
    const series = seriesRef.current;
    const palette = paletteRef.current;
    if (!series || !palette || !candles.length) return;
    // A live price only touches the last candle: update that bar instead of redrawing thousands.
    const drawn = drawnRef.current;
    const tail = drawn !== null && drawn.series === series && drawn.ind === ind && onlyTailChanged(drawn.rows, candles);
    drawnRef.current = { series, ind, rows: candles };
    const from = tail ? candles.length - 1 : 0;
    const bars = from ? candles.slice(from) : candles;
    const put = <T extends SeriesType>(target: ISeriesApi<T> | null | undefined, rows: SeriesDataItemTypeMap<Time>[T][]) => {
      if (!target) return;
      if (!tail) target.setData(rows);
      else for (const row of rows) target.update(row);
    };
    const line = (values: Series) => toLine(bars, from ? values.slice(from) : values);
    put(series, bars.map((bar): CandlestickData<Time> => ({ time: bar.time as UTCTimestamp, open: bar.open, high: bar.high, low: bar.low, close: bar.close })));
    put(
      volRef.current,
      showVol
        ? bars.map((bar): HistogramData<Time> => ({
            time: bar.time as UTCTimestamp,
            value: bar.volume,
            color: fade(bar.close >= bar.open ? palette.up : palette.down, 0.3),
          }))
        : [],
    );
    put(pathRef.current, bars.map((bar): LineData<Time> => ({ time: bar.time as UTCTimestamp, value: bar.close })));
    if (!tail) chartRef.current?.priceScale("right").applyOptions({ scaleMargins: { top: 0.1, bottom: showVol ? 0.2 : 0.06 } });
    const lines = indRef.current;
    if (lines) {
      put(lines.maFast, line(studies.maFast));
      put(lines.maSlow, line(studies.maSlow));
      put(lines.emaFast, line(studies.emaFast));
      put(lines.emaSlow, line(studies.emaSlow));
      put(lines.bbUpper, line(studies.bb?.upper ?? []));
      put(lines.bbMid, line(studies.bb?.mid ?? []));
      put(lines.bbLower, line(studies.bb?.lower ?? []));
      put(lines.vwap, line(studies.vwap));
      put(lines.rsi, line(studies.rsi));
      put(lines.macdLine, line(studies.macd?.line ?? []));
      put(lines.macdSignal, line(studies.macd?.signal ?? []));
      put(
        lines.macdHist,
        bars.map((bar, i): HistogramData<Time> | WhitespaceData<Time> => {
          const value = studies.macd?.hist[from + i];
          const time = bar.time as UTCTimestamp;
          if (value == null) return { time };
          return { time, value, color: fade(value >= 0 ? palette.up : palette.down, 0.55) };
        }),
      );
    }
    const pending = pendingViewRef.current;
    const chart = chartRef.current;
    if (pending && chart) {
      pendingViewRef.current = null;
      const width = host.current?.clientWidth ?? 800;
      const bars = Math.max(40, Math.min(OPEN_BARS, Math.floor(width / 7)));
      if (pending.saved) chart.timeScale().setVisibleLogicalRange(pending.saved);
      else if (candles.length > bars) chart.timeScale().setVisibleLogicalRange({ from: candles.length - bars, to: candles.length + 6 });
      else chart.timeScale().fitContent();
    }
    const close = candles[candles.length - 1];
    const rising = close.close >= (candles[candles.length - 2]?.close ?? close.open);
    nowLineRef.current?.applyOptions({
      price: close.close,
      axisLabelColor: rising ? palette.up : palette.down,
      color: fade(rising ? palette.up : palette.down, 0.8),
    });
    setPlotRev((n) => n + 1);
  }, [candles, showVol, studies, ind, ready]);

  // Your fills, grouped per candle and side.
  const myFills = useMemo(() => filterFills(trades, tradePrefs.filter), [trades, tradePrefs.filter]);
  const fillGroups = useMemo(() => groupFills(myFills, candles, spec), [myFills, candles, spec]);
  const fillSummary = useMemo(() => summarizeFills(myFills), [myFills]);

  // "Jump to first trade": page back until the first fill is on the chart, then scroll to it.
  useEffect(() => {
    const target = jumpRef.current;
    const chart = chartRef.current;
    if (!target || !chart || !candles.length) return;
    const seconds = Math.floor(target / 1000);
    if (seconds < candles[0].time && older === "idle" && spec.source === "ohlcv") {
      olderRef.current();
      return;
    }
    if (older === "loading") return;
    jumpRef.current = 0;
    const index = Math.max(0, candleIndexAt(candles, seconds));
    chart.timeScale().setVisibleLogicalRange({ from: index - 30, to: index + 60 });
  }, [candles, older, spec.source]);

  function jumpToFirst() {
    if (!fillSummary.first) return;
    jumpRef.current = fillSummary.first;
    setMenu(null);
    // Nudge the effect even if nothing else changed.
    setCandles((rows) => rows.slice());
  }

  // Your fills as markers on the bar they landed in.
  useEffect(() => {
    const plugin = markersRef.current;
    const palette = paletteRef.current;
    if (!plugin || !palette) return;
    plugin.setMarkers(showTrades ? tradeMarkers(fillGroups, palette) : []);
  }, [fillGroups, showTrades, ready]);

  // Callouts on this coin, on the candle they were made in.
  const coinCalls = useMemo(() => calls.filter((call) => call.id === token.id), [calls, token.id]);
  const showCalls = callPrefs.marks;
  useEffect(() => {
    const plugin = callMarksRef.current;
    const palette = paletteRef.current;
    if (!plugin || !palette) return;
    plugin.setMarkers(showCalls && live ? callMarkers(coinCalls, candles, palette) : []);
  }, [coinCalls, candles, showCalls, live, ready]);

  function jumpToCall(call: Call) {
    const chart = chartRef.current;
    const index = candleIndexAt(candles, Math.floor(call.at / 1000));
    setMenu(null);
    if (chart && index >= 0) chart.timeScale().setVisibleLogicalRange({ from: index - 50, to: index + 50 });
  }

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
  const frameRow = CHART_FRAMES.filter((item) => pinned.includes(item.id) || item.id === frame);
  const activeInd = INDICATOR_INFO.filter((info) => ind[info.id].on && info.id !== "vol");
  // Indicator values on the hovered candle (or the latest one).
  const at = shown ? candleIndexAt(candles, shown.time) : -1;
  const pick = (list: Series | undefined) => (at >= 0 && list ? (list[at] ?? null) : null);
  const legend: { key: string; label: string; color: string; values: (number | null)[]; plain?: boolean }[] = [];
  if (ind.ma.on) {
    legend.push({ key: "maf", label: `MA ${ind.ma.fast}`, color: "var(--color-hot)", values: [pick(studies.maFast)] });
    legend.push({ key: "mas", label: `MA ${ind.ma.slow}`, color: "color-mix(in oklab, var(--color-fg) 60%, transparent)", values: [pick(studies.maSlow)] });
  }
  if (ind.ema.on) {
    legend.push({ key: "emaf", label: `EMA ${ind.ema.fast}`, color: SKY, values: [pick(studies.emaFast)] });
    legend.push({ key: "emas", label: `EMA ${ind.ema.slow}`, color: VIOLET, values: [pick(studies.emaSlow)] });
  }
  if (ind.bb.on) legend.push({ key: "bb", label: `BB ${ind.bb.length} ${ind.bb.mult}`, color: "var(--color-muted)", values: [pick(studies.bb?.upper), pick(studies.bb?.lower)] });
  if (ind.vwap.on) legend.push({ key: "vwap", label: "VWAP", color: AMBER, values: [pick(studies.vwap)] });
  if (ind.rsi.on) legend.push({ key: "rsi", label: `RSI ${ind.rsi.length}`, color: "var(--color-hot)", values: [pick(studies.rsi)], plain: true });
  if (ind.macd.on)
    legend.push({
      key: "macd",
      label: `MACD ${ind.macd.fast} ${ind.macd.slow} ${ind.macd.signal}`,
      color: "var(--color-fg)",
      values: [pick(studies.macd?.line), pick(studies.macd?.signal)],
    });
  const hoverFills: CandleFills[] = hover && showTrades ? fillGroups.filter((group) => group.time === hover.time) : [];
  const fillCount = fillSummary.buys + fillSummary.sells;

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
            {made ? (
              <span>Made on MemeTrack</span>
            ) : (
              <>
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
              </>
            )}
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <ShareCoinButton chain={token.chain} address={token.address} symbol={token.symbol} />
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
              {made ? null : (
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
              )}
              {onCompare && !made ? (
                <button
                  type="button"
                  aria-label={`Compare ${token.symbol} with other coins`}
                  title="Compare with other coins"
                  onClick={onCompare}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3 text-sm font-medium text-muted hover:bg-raise hover:text-fg"
                >
                  <GitCompareArrows className="size-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Compare</span>
                </button>
              ) : null}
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
          {made ? null : (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="grid h-9 place-items-center rounded-full bg-fg px-4 text-sm font-semibold text-bg hover:opacity-90"
            >
              Open {label}
            </a>
          )}
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        <section aria-label="Chart" className="flex h-[min(74dvh,37rem)] min-w-0 shrink-0 flex-col lg:h-auto lg:min-h-0 lg:flex-1 lg:shrink">
          <div className="relative flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-line px-2 py-2">
            <div className="flex min-w-0 basis-full items-center gap-0.5 sm:basis-0 sm:flex-1">
              <div role="radiogroup" aria-label="Candle interval" className="no-scrollbar flex min-w-0 items-center gap-0.5 overflow-x-auto">
                {frameRow.map((item) => (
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
              <button
                type="button"
                data-menu-trigger
                aria-expanded={menu === "frames"}
                aria-label="All intervals"
                title="All intervals"
                onClick={() => setMenu(menu === "frames" ? null : "frames")}
                className={cn(
                  "grid h-7 w-7 shrink-0 place-items-center rounded-full text-faint hover:bg-raise hover:text-fg",
                  menu === "frames" && "bg-raise text-fg",
                )}
              >
                <ChevronDown className="size-4" aria-hidden="true" />
              </button>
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
                    "h-6 rounded-full px-2 text-xs font-medium disabled:opacity-40 sm:px-2.5",
                    axis === id ? "bg-fg text-bg" : "text-muted hover:text-fg",
                  )}
                >
                  {id === "mc" ? "MC" : "Price"}
                </button>
              ))}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                data-menu-trigger
                aria-expanded={menu === "ind"}
                onClick={() => setMenu(menu === "ind" ? null : "ind")}
                className={cn(
                  "inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2 text-xs font-medium sm:px-2.5",
                  activeInd.length ? "border-hot bg-hot text-bg" : "border-line text-muted hover:text-fg",
                )}
              >
                Indicators
                {activeInd.length ? <span className="tabular-nums">{activeInd.length}</span> : null}
                <ChevronDown className="size-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                data-menu-trigger
                aria-expanded={menu === "trades"}
                onClick={() => setMenu(menu === "trades" ? null : "trades")}
                className={cn(
                  "inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2 text-xs font-medium sm:px-2.5",
                  showTrades ? "border-fg bg-fg text-bg" : "border-line text-muted hover:text-fg",
                )}
              >
                <span className="hidden sm:inline">My trades</span>
                <span className="sm:hidden">Trades</span>
                {showTrades && fillCount ? <span className="tabular-nums">{fillCount}</span> : null}
                <ChevronDown className="size-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                data-menu-trigger
                aria-expanded={menu === "calls"}
                onClick={() => setMenu(menu === "calls" ? null : "calls")}
                className={cn(
                  "inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2 text-xs font-medium sm:px-2.5",
                  showCalls && coinCalls.length ? "border-fg bg-fg text-bg" : "border-line text-muted hover:text-fg",
                )}
              >
                Callouts
                {coinCalls.length ? <span className="tabular-nums">{coinCalls.length}</span> : null}
                <ChevronDown className="size-3.5" aria-hidden="true" />
              </button>
            </div>
            {menu === "calls" ? (
              <ChartMenu label="Callouts" onClose={() => setMenu(null)} side="right">
                <CalloutsMenu token={token} coinCalls={coinCalls} prefs={callPrefs} onPrefs={setCallPrefs} onJump={live ? jumpToCall : undefined} />
              </ChartMenu>
            ) : null}
            {menu === "frames" ? (
              <ChartMenu label="Candle intervals" onClose={() => setMenu(null)} side="left">
                <p className="text-xs text-faint">Pick an interval. Pin the ones you use to keep them on the bar.</p>
                <div className="mt-2 space-y-2.5">
                  {FRAME_GROUPS.map((group) => (
                    <div key={group}>
                      <p className="eyebrow">{group}</p>
                      <div className="mt-1 grid grid-cols-4 gap-1">
                        {CHART_FRAMES.filter((item) => item.group === group).map((item) => {
                          const isPinned = pinned.includes(item.id);
                          return (
                            <div key={item.id} className={cn("flex items-center rounded-full border", frame === item.id ? "border-hot bg-hot text-bg" : "border-line")}>
                              <button
                                type="button"
                                onClick={() => {
                                  setFrame(item.id);
                                  setMenu(null);
                                }}
                                aria-pressed={frame === item.id}
                                className="h-8 min-w-0 flex-1 pl-2.5 text-left text-xs font-semibold tabular-nums"
                              >
                                {item.label}
                              </button>
                              <button
                                type="button"
                                aria-pressed={isPinned}
                                aria-label={isPinned ? `Unpin ${item.label}` : `Pin ${item.label} to the bar`}
                                title={isPinned ? "Pinned to the bar" : "Pin to the bar"}
                                onClick={() => togglePin(item.id)}
                                className={cn(
                                  "grid size-8 shrink-0 place-items-center rounded-full",
                                  frame === item.id ? "text-bg" : isPinned ? "text-hot" : "text-faint hover:text-fg",
                                )}
                              >
                                <Pin className="size-3.5" fill={isPinned ? "currentColor" : "none"} aria-hidden="true" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
                <p className="mt-2.5 text-[0.6875rem] leading-snug text-faint">
                  Seconds candles are built from the pool&apos;s latest swaps (up to 300), so they cover minutes on a busy coin. Scroll left on other intervals to load older candles.
                </p>
              </ChartMenu>
            ) : null}
            {menu === "ind" ? (
              <ChartMenu label="Indicators" onClose={() => setMenu(null)} side="right">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold">Indicators</p>
                  <button type="button" onClick={() => setInd(DEFAULT_INDICATORS)} className="h-7 rounded-full px-2.5 text-xs font-medium text-muted hover:bg-raise hover:text-fg">
                    Reset
                  </button>
                </div>
                <ul className="mt-1 divide-y divide-line">
                  {INDICATOR_INFO.map((info) => (
                    <IndicatorRow key={info.id} id={info.id} label={info.label} note={info.note} config={ind} onChange={setInd} swatch={swatchFor(info.id)} />
                  ))}
                </ul>
                <p className="mt-2 text-[0.6875rem] leading-snug text-faint">Saved on this device. Indicators describe what already happened; they don&apos;t predict a coin.</p>
              </ChartMenu>
            ) : null}
            {menu === "trades" ? (
              <ChartMenu label="My trades" onClose={() => setMenu(null)} side="right">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p id="mt-chart-show-trades" className="text-sm font-semibold">Show my trades</p>
                    <p className="text-xs text-faint">B and S markers at the price you filled</p>
                  </div>
                  <Switch on={showTrades} onChange={(on) => setTradePrefs({ show: on })} labelledBy="mt-chart-show-trades" />
                </div>
                <div className="mt-3">
                  <Segmented<TradeFilter>
                    label="Which trades"
                    value={tradePrefs.filter}
                    onChange={(filter) => setTradePrefs({ filter })}
                    options={[
                      { id: "all", label: "All" },
                      { id: "paper", label: "Paper" },
                      { id: "wallet", label: "Wallet" },
                    ]}
                  />
                </div>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <div>
                    <p id="mt-chart-show-lines" className="text-sm font-semibold">Entry and order lines</p>
                    <p className="text-xs text-faint">Your average entry, take profit, stop loss and limits</p>
                  </div>
                  <Switch on={showLines} onChange={(on) => setTradePrefs({ lines: on })} labelledBy="mt-chart-show-lines" />
                </div>
                <div className="mt-3 rounded-xl border border-line bg-raise p-2.5 text-xs tabular-nums">
                  {fillCount ? (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-up">
                          {fillSummary.buys} buy{fillSummary.buys === 1 ? "" : "s"} · {money(fillSummary.buyUsd)}
                        </span>
                        <span className="text-faint">{fillSummary.avgBuy > 0 ? `avg ${fmt(fillSummary.avgBuy)}` : ""}</span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <span className="font-semibold text-down">
                          {fillSummary.sells} sell{fillSummary.sells === 1 ? "" : "s"} · {money(fillSummary.sellUsd)}
                        </span>
                        <span className="text-faint">{fillSummary.avgSell > 0 ? `avg ${fmt(fillSummary.avgSell)}` : ""}</span>
                      </div>
                      <button
                        type="button"
                        onClick={jumpToFirst}
                        className="mt-2 h-8 w-full rounded-full bg-chip text-xs font-medium hover:bg-line"
                      >
                        Jump to first trade
                      </button>
                    </>
                  ) : (
                    <p className="text-faint">
                      No {tradePrefs.filter === "all" ? "" : `${tradePrefs.filter} `}trades on {token.symbol} yet. Your paper fills and wallet swaps show here.
                    </p>
                  )}
                </div>
              </ChartMenu>
            ) : null}
          </div>
          {callPrefs.strip ? <CalloutsStrip calls={calls} currentId={token.id} onPick={onPick} /> : null}
          <div className="grid grid-cols-4 gap-px border-b border-line bg-line text-[0.6875rem] sm:grid-cols-8">
            <Stat label={hover ? (scale > 0 ? "MC" : "Close") : scale > 0 ? "MC now" : "Last"} value={shown ? fmt(shown.close) : lastPrice > 0 ? fmt(lastPrice) : "—"} tone={shown ? (up ? "up" : "down") : undefined} />
            <Stat label="Open" value={bar ? fmt(bar.open) : "—"} />
            <Stat label="High" value={bar ? fmt(bar.high) : "—"} tone={bar ? "up" : undefined} />
            <Stat label="Low" value={bar ? fmt(bar.low) : "—"} tone={bar ? "down" : undefined} />
            <Stat label="Change" value={bar ? pct(((bar.close - bar.open) / bar.open) * 100) : "—"} tone={bar ? (up ? "up" : "down") : undefined} />
            <Stat label="Vol" value={bar && bar.volume > 0 ? money(bar.volume) : "—"} />
            <Stat label="5m buys" value={String(token.buys5 || 0)} tone="up" />
            <Stat label="5m sells" value={String(token.sells5 || 0)} tone="down" />
          </div>
          <div className="flex min-h-52 flex-1 overflow-hidden lg:min-h-0">
            <ChartStudio tokenId={token.id} plot={plotRef} revision={plotRev}>
              <div ref={host} className="absolute inset-0" />
              {candles.length === 0 || estimated ? (
                <ChartWaiting
                  state={estimated ? (candles.length ? "estimated" : "empty") : feed === "retrying" ? "retrying" : "loading"}
                  symbol={token.symbol}
                  frame={spec.label}
                  seconds={spec.source === "trades"}
                  onRetry={() => setAttempt((n) => n + 1)}
                  onMinutes={() => setFrame("1m")}
                />
              ) : null}
              {showCalls && live && coinCalls[0] ? <CoinCallChip call={coinCalls[0]} mc={token.marketCap} onOpen={() => setMenu("calls")} /> : null}
              {legend.length > 0 || (pnlRows.length > 0 && showLines) ? (
                <div className="pointer-events-none absolute left-2 top-12 z-10 flex max-w-[calc(100%-6rem)] flex-col items-start gap-1 lg:top-2">
                  {legend.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-lg bg-bg/70 px-2 py-1 text-[0.6875rem] tabular-nums backdrop-blur">
                      {legend.map((item) => (
                        <span key={item.key} className="inline-flex items-center gap-1">
                          <span className="h-0.5 w-2.5 rounded-full" style={{ background: item.color }} aria-hidden="true" />
                          <span className="text-faint">{item.label}</span>
                          <span className="font-medium text-fg">
                            {item.values.map((value) => (value == null ? "—" : item.plain ? value.toFixed(1) : fmt(value))).join(" / ")}
                          </span>
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {(showLines ? pnlRows : []).map((row) => (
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
              {hoverFills.length > 0 ? (
                <div className="pointer-events-none absolute right-24 top-2 z-10 w-56 rounded-xl border border-line bg-bg/90 p-2 text-[0.6875rem] tabular-nums shadow-lg backdrop-blur">
                  <p className="font-semibold">Your fills on this candle</p>
                  <ul className="mt-1 space-y-0.5">
                    {hoverFills
                      .flatMap((group) => group.fills)
                      .slice(0, 6)
                      .map((fill) => (
                        <li key={fill.id} className="flex items-center justify-between gap-2">
                          <span className={cn("font-semibold", fill.side === "buy" ? "text-up" : "text-down")}>
                            {fill.side === "buy" ? "Buy" : "Sell"} {money(fill.usd)}
                          </span>
                          <span className="text-faint">
                            at {fmt(fill.price)} · {fill.source === "wallet" ? "W" : "P"} · {clock(fill.time)}
                          </span>
                        </li>
                      ))}
                  </ul>
                </div>
              ) : null}
              {older === "loading" ? (
                <p className="pointer-events-none absolute bottom-9 left-1/2 z-10 -translate-x-1/2 rounded-full bg-bg/80 px-2.5 py-0.5 text-[0.6875rem] text-faint backdrop-blur">
                  Loading older candles…
                </p>
              ) : null}
              {candles.length ? (
              <p className="pointer-events-none absolute bottom-9 left-2 z-10 flex items-center gap-1.5 rounded-md bg-bg/60 px-1.5 py-0.5 text-[0.6875rem] text-faint backdrop-blur">
                <span
                  className={cn("size-1.5 rounded-full", stale ? "bg-down" : live ? "bg-up motion-safe:animate-pulse" : "bg-hot")}
                  aria-hidden="true"
                />
                {stale ? "Feed paused, retrying" : live ? "Live" : "Estimate, not real candles"} · {token.symbol}/
                {scale > 0 ? "MC" : "USD"}
                {live ? ` · ${frame}` : ""}
              </p>
              ) : null}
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
            orders={made ? undefined : orderTicket}
          />
          {made ? null : ordersPanel}
          <div className="min-h-0 flex-1 overflow-y-auto">
          {made ? (
            <PaperCoinCard token={token} actions={madeCoin} />
          ) : (
            <>
              <SafetyCard token={token} rug={rug} loading={rugLoading} />
              <HoldersCard token={token} onOpenWallet={onOpenWallet} />
            </>
          )}
          <div className="flex flex-col gap-3 p-3">
            <ActivityCard coin={token} />
            {made ? null : <DepthCard coin={token} />}
            <FactsCard title="Market" aside={token.created && !made ? `pool ${ago(token.created)} old` : undefined} facts={marketFacts(token)} />
            {made ? null : <FactsCard title="Contract and holders" facts={contractFacts(token, rug, rugLoading, topTen, bond)} />}
            {token.description && !made ? (
              <section className="rounded-xl border border-line/70 bg-raise/50 p-3">
                <h2 className="text-sm font-semibold tracking-tight">About {token.symbol}</h2>
                <p className="mt-1.5 whitespace-pre-line break-words text-xs leading-relaxed text-muted">{token.description.slice(0, 600)}</p>
                <p className="mt-1.5 text-[0.6875rem] text-faint">Written by the coin&apos;s team on DexScreener, not checked by MemeTrack.</p>
              </section>
            ) : null}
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
          {onLiq && !made ? (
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
          {made ? null : (
            <div className="flex gap-2 px-3 pt-3">
              <a href={token.url} target="_blank" rel="noreferrer" className="grid h-10 flex-1 place-items-center rounded-full border border-line text-sm font-medium hover:bg-raise">
                DexScreener
              </a>
              <a href={explorerToken(token.chain, token.address)} target="_blank" rel="noreferrer" className="grid h-10 flex-1 place-items-center rounded-full border border-line text-sm font-medium hover:bg-raise">
                {explorerName(token.chain)}
              </a>
            </div>
          )}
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
          <div className="px-3 pb-4">{made ? null : children}</div>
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

/** What the contract allows and who holds the coin, from the safety report. */
function contractFacts(token: Token, rug: RugReport | null, loading: boolean, topTen: number | null, bond: number | null): Fact[] {
  if (!hasSafety(token.chain)) return [{ label: "Safety report", value: "Not on this chain" }];
  const wait = loading ? "…" : "—";
  const taxText = (value: number | null) => (value == null ? "?" : `${value.toFixed(value >= 10 || value === 0 ? 0 : 1)}%`);
  const onOff = (on: boolean | null | undefined, hint: string): Pick<Fact, "value" | "tone" | "hint"> => ({ value: on == null ? wait : on ? "On" : "Off", tone: on == null ? undefined : on ? "down" : "up", hint });
  const rows: (Fact | null)[] = [
    {
      label: token.chain === "solana" ? "RugCheck verdict" : "GoPlus verdict",
      value: rug?.label ?? wait,
      tone: rug?.label === "Good" ? "up" : rug?.label === "Bad" || rug?.label === "Risky" ? "down" : undefined,
    },
    { label: "Holders", value: rug?.totalHolders != null ? rug.totalHolders.toLocaleString() : wait },
    { label: "Top 10 hold", value: topTen != null ? `${topTen.toFixed(0)}%` : wait, tone: topTen != null && topTen >= 50 ? "down" : undefined, hint: "Pools included" },
    { label: "Can mint more", ...onOff(rug?.mintOn, "On means more coins can be created") },
    rug?.tax
      ? {
          label: "Tax, buy / sell",
          value: `${taxText(rug.tax.buy)} / ${taxText(rug.tax.sell)}`,
          tone: rug.honeypot || (rug.tax.sell ?? 0) >= 10 || (rug.tax.buy ?? 0) >= 10 ? "down" : rug.tax.buy == null && rug.tax.sell == null ? undefined : "up",
        }
      : { label: "Can freeze wallets", ...onOff(rug?.freezeOn, "On means holders can be stopped from selling") },
    {
      label: "Liquidity locked",
      value: rug?.locked == null ? wait : `${rug.locked.toFixed(0)}%`,
      tone: rug?.locked == null ? undefined : rug.locked >= 90 ? "up" : rug.locked < 50 ? "down" : undefined,
      hint: "Locked or burned, so the team can't pull it",
    },
    bond != null ? { label: "To graduation (est.)", value: `${bond.toFixed(0)}%`, tone: "hot" } : null,
  ];
  return rows.filter((row) => row !== null);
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
  // Small coins need the decimal, or every label on the scale reads the same.
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(abs < 1e5 ? 1 : 0)}K`;
  if (abs >= 1) return `${sign}$${abs.toFixed(0)}`;
  // Axis ticks near zero (indicator panes, far-zoomed scales) read as $0, not "$5.4e-11".
  if (abs < 0.01) return "$0";
  return `${sign}$${abs.toFixed(2)}`;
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

function orderTitle(kind: ChartOrderLine["kind"]) {
  if (kind === "take-profit") return "Take profit";
  if (kind === "stop-loss") return "Stop loss";
  if (kind === "limit-buy") return "Limit buy";
  return "Limit sell";
}

/** Indicator values as line points; empty slots are left out so the line starts where it has data. */
function toLine(candles: Candle[], values: Series): LineData<Time>[] {
  const rows: LineData<Time>[] = [];
  for (let i = 0; i < values.length && i < candles.length; i += 1) {
    const value = values[i];
    if (value != null && Number.isFinite(value)) rows.push({ time: candles[i].time as UTCTimestamp, value });
  }
  return rows;
}

/** One marker per side per candle, placed at your average fill price and sized by how much you traded. */
function tradeMarkers(groups: CandleFills[], palette: Palette): SeriesMarker<Time>[] {
  return groups.map((row) => ({
    time: row.time as UTCTimestamp,
    position: row.side === "buy" ? ("atPriceTop" as const) : ("atPriceBottom" as const),
    price: row.price,
    shape: row.side === "buy" ? ("arrowUp" as const) : ("arrowDown" as const),
    color: row.side === "buy" ? palette.up : palette.down,
    size: row.usd >= 1000 ? 1.6 : 1.1,
    text: `${row.side === "buy" ? "B" : "S"}${row.count > 1 ? `×${row.count}` : ""} ${compactUsd(row.usd)}${row.wallet && !row.paper ? " · W" : ""}`,
  }));
}

/** A flag over the candle each callout was made in. Callouts from before the first candle are left out. */
function callMarkers(calls: Call[], candles: Candle[], palette: Palette): SeriesMarker<Time>[] {
  const rows: SeriesMarker<Time>[] = [];
  for (const call of calls) {
    const seconds = Math.floor(call.at / 1000);
    const index = candles.length && seconds >= candles[0].time ? candleIndexAt(candles, seconds) : -1;
    if (index < 0) continue;
    const { up } = CALL_KINDS[call.kind];
    rows.push({
      time: candles[index].time as UTCTimestamp,
      position: "aboveBar",
      shape: "circle",
      color: up ? palette.hot : palette.down,
      size: 1.2,
      text: `Called ${compactUsd(call.mcAt)}`,
    });
  }
  return rows.sort((a, b) => Number(a.time) - Number(b.time));
}

function clock(ms: number) {
  const date = new Date(ms);
  const sameDay = new Date().toDateString() === date.toDateString();
  return sameDay
    ? date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function swatchFor(id: IndicatorId): string[] {
  if (id === "ma") return ["var(--color-hot)", "color-mix(in oklab, var(--color-fg) 60%, transparent)"];
  if (id === "ema") return [SKY, VIOLET];
  if (id === "bb") return ["var(--color-muted)"];
  if (id === "vwap") return [AMBER];
  if (id === "rsi") return ["var(--color-hot)"];
  if (id === "macd") return ["var(--color-fg)", "var(--color-hot)"];
  return ["var(--color-up)", "var(--color-down)"];
}

/** A small menu panel under the chart toolbar. Escape and a click outside close it; focus returns to its button. */
function ChartMenu({ label, onClose, side, children }: { label: string; onClose: () => void; side: "left" | "right"; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useModal(ref, true, onClose);
  useEffect(() => {
    const down = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!ref.current || !target || ref.current.contains(target) || target.closest("[data-menu-trigger]")) return;
      closeRef.current();
    };
    document.addEventListener("pointerdown", down);
    return () => document.removeEventListener("pointerdown", down);
  }, []);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      className={cn(
        "absolute left-2 right-2 top-full z-30 mt-1 max-h-[min(70dvh,32rem)] overflow-y-auto rounded-2xl border border-line bg-panel p-3 shadow-2xl outline-none sm:w-[22rem]",
        side === "left" ? "sm:right-auto" : "sm:left-auto",
      )}
    >
      {children}
    </div>
  );
}

const PARAMS: Record<IndicatorId, { key: string; label: string; step?: number }[]> = {
  ma: [
    { key: "fast", label: "Fast" },
    { key: "slow", label: "Slow" },
  ],
  ema: [
    { key: "fast", label: "Fast" },
    { key: "slow", label: "Slow" },
  ],
  bb: [
    { key: "length", label: "Length" },
    { key: "mult", label: "StdDev", step: 0.5 },
  ],
  vwap: [],
  vol: [],
  rsi: [{ key: "length", label: "Length" }],
  macd: [
    { key: "fast", label: "Fast" },
    { key: "slow", label: "Slow" },
    { key: "signal", label: "Signal" },
  ],
};

function IndicatorRow({
  id,
  label,
  note,
  config,
  onChange,
  swatch,
}: {
  id: IndicatorId;
  label: string;
  note: string;
  config: IndicatorConfig;
  onChange: (next: IndicatorConfig) => void;
  swatch: string[];
}) {
  const own = config[id] as Record<string, number | boolean>;
  const labelId = `mt-ind-${id}`;
  const update = (patch: Record<string, number | boolean>) => onChange(readIndicators({ ...config, [id]: { ...own, ...patch } }));
  return (
    <li className="py-2.5">
      <div className="flex items-center gap-3">
        <span className="flex w-5 shrink-0 flex-col gap-0.5" aria-hidden="true">
          {swatch.map((color) => (
            <span key={color} className="h-0.5 w-full rounded-full" style={{ background: color }} />
          ))}
        </span>
        <div className="min-w-0 flex-1">
          <p id={labelId} className="text-sm font-medium">
            {label}
          </p>
          <p className="text-[0.6875rem] leading-snug text-faint">{note}</p>
        </div>
        <Switch on={Boolean(own.on)} onChange={(on) => update({ on })} labelledBy={labelId} />
      </div>
      {own.on && PARAMS[id].length ? (
        <div className="mt-2 flex flex-wrap gap-2 pl-8">
          {PARAMS[id].map((param) => (
            <NumField
              key={param.key}
              label={param.label}
              value={Number(own[param.key])}
              step={param.step ?? 1}
              onCommit={(value) => update({ [param.key]: value })}
            />
          ))}
        </div>
      ) : null}
    </li>
  );
}

/** A number box that only applies on blur or Enter, so typing "50" doesn't flash through "5". */
function NumField({ label, value, step, onCommit }: { label: string; value: number; step: number; onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const n = Number(draft);
    if (Number.isFinite(n) && n > 0) onCommit(n);
    else setDraft(String(value));
  };
  return (
    <label className="flex items-center gap-1.5 text-[0.6875rem] text-faint">
      {label}
      <input
        value={draft}
        inputMode="decimal"
        step={step}
        onChange={(event) => setDraft(event.target.value.replace(/[^0-9.]/g, "").slice(0, 5))}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          }
        }}
        className="h-8 w-14 rounded-lg border border-line bg-raise px-2 text-xs font-medium tabular-nums text-fg outline-none focus:border-hot"
      />
    </label>
  );
}
