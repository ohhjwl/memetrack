import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { IChartApi, IPriceLine, ISeriesApi, ISeriesMarkersPluginApi, Logical, LogicalRange, SeriesDataItemTypeMap, SeriesMarker, SeriesType, Time, UTCTimestamp } from "lightweight-charts";
import { ChevronDown, FoldHorizontal, FoldVertical, Pencil, RefreshCw, Scan, UnfoldHorizontal, UnfoldVertical, type LucideIcon } from "lucide-react";
import type { PlotApi } from "@/components/chart-draw";
import type { ChartPosition, ChartTrade } from "@/components/coin-chart";
import { ChartTypeIcon } from "@/components/pro/chart-type-icon";
import { CanvasSeries, ProfileLayer, type CanvasBar, type Paint } from "@/components/pro/pro-chart-series";
import { FrameMenu } from "@/components/pro/frame-menu";
import { DrawBar, DrawLayer } from "@/components/pro/pro-draw";
import { Menu, MenuItem, MenuTitle } from "@/components/pro/pro-parts";
import { fetchCandles, frameQuery, peekCandles } from "@/lib/candle-client";
import { bollinger, candleIndexAt, ema, frameSpec, macd, mergeLive, mergeOlder, mergeRefresh, retryDelay, rsi, vwap, type AnyFrame, type Candle, type Series } from "@/lib/chart-core";
import { autoBox, BOX_CHOICES, CHART_TYPES, footprint, isPriceOnly, ontoBars, sameButLast, shapeBars, usesBoxes, type ChartType, type ChartTypeGroup, type ShapedBar } from "@/lib/chart-types-core";
import { LOWER_PANES, type LowerPane, type Overlay } from "@/lib/desk-mode-core";
import { indexToTime, timeToIndex, zoomRange } from "@/lib/draw-core";
import { useDrawings } from "@/lib/use-drawings";
import type { Token } from "@/lib/market";
import type { DeltaBar, TapeRow } from "@/lib/pro-tape-core";
import { cn, money, pct, price } from "@/lib/utils";

/** Bars kept when scrolling back through history. */
const MAX_BARS = 6_000;
/** How much one press of a zoom button changes the view. */
const ZOOM = 0.75;

/** Things that happened to the coin, drawn on its candles. Times in ms. */
export type ProMark = { id: string; at: number; kind: "dev-sell" | "sniper"; text: string };

type Lib = typeof import("lightweight-charts");
type AnySeries = ISeriesApi<SeriesType>;
type LineRow = SeriesDataItemTypeMap["Line"];
type Drawn = {
  chart: IChartApi;
  main: AnySeries;
  volume: ISeriesApi<"Histogram">;
  profile: ProfileLayer | null;
  /** Back to the opening view, with the price scale fitting itself again. */
  fit: () => void;
  marks: ISeriesMarkersPluginApi<Time>;
  now: IPriceLine;
  lines: IPriceLine[];
  /** Overlays and lower panes by name. */
  extra: Partial<Record<"emaFast" | "emaSlow" | "bbTop" | "bbMid" | "bbLow" | "vwap" | "rsi" | "macdLine" | "macdSignal" | "cvd", ISeriesApi<"Line">>> & Partial<Record<"delta" | "macdHist", ISeriesApi<"Histogram">>>;
};
export type FeedStatus = "loading" | "ok" | "none" | "down";

/** Types drawn on our own canvas layer because the library has no series for them. */
const OWN: ChartType[] = ["volcandles", "hilo", "hlc", "kagi", "pnf", "footprint"];
const GROUPS: ChartTypeGroup[] = ["Candles", "Lines", "Price only", "Order flow"];
const EMA_FAST = "#5aa9ff";
const EMA_SLOW = "#b58cff";
const VWAP = "#f0b429";
/** The same colour as words: pulled toward the theme's text colour, so it reads on light themes too. */
const words = (colour: string) => ({ color: `color-mix(in srgb, ${colour} 65%, var(--color-fg))` });

function paintOf(node: Element): Paint {
  // Pro's colours are set on the terminal, not on the page, so read them here.
  const css = getComputedStyle(node);
  const colour = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return { font: css.fontFamily, hot: colour("--color-hot", "#c8f169"), up: colour("--color-up", "#00E676"), down: colour("--color-down", "#FF3B30"), line: colour("--color-grid", "#171c22"), fg: colour("--color-fg", "#f2f5f8"), faint: colour("--color-faint", "#8993a1"), panel: colour("--color-panel", "#111418") };
}

/** Candles for one coin and interval, refreshed on the interval's own clock and ticked by the live price. */
function useCandles(token: Token, frame: AnyFrame) {
  const key = `${token.id}:${token.pair}:${frame}`;
  const [state, setState] = useState<{ key: string; candles: Candle[]; status: FeedStatus }>({ key: "", candles: [], status: "loading" });
  const { chain, pair, address } = token;
  const [asked, setAsked] = useState(0);
  const [reading, setReading] = useState(false);
  const back = useRef({ key: "", busy: false, done: false });
  useEffect(() => {
    const query = frameQuery({ chain, pair, address }, frame);
    const seed = peekCandles(query);
    // A refresh keeps what's on screen until the new read is in.
    setState((cur) => (cur.key === key && cur.candles.length ? cur : { key, candles: seed ?? [], status: seed ? "ok" : "loading" }));
    let stop = false;
    let timer = 0;
    let misses = 0;
    let again = asked > 0;
    const load = async () => {
      if (document.visibilityState !== "hidden") {
        const result = await fetchCandles(query, again);
        if (stop) return;
        again = false;
        setReading(false);
        misses = result.status === "down" ? misses + 1 : 0;
        setState((cur) => (cur.key !== key ? cur : result.status === "ok" ? { key, candles: mergeRefresh(cur.candles, result.candles), status: "ok" } : cur.candles.length ? cur : { ...cur, status: result.status }));
      }
      if (!stop) timer = window.setTimeout(() => void load(), misses ? retryDelay(misses) : frameSpec(frame).refreshMs);
    };
    void load();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [key, chain, pair, address, frame, asked]);
  useEffect(() => {
    setState((cur) => {
      if (cur.key !== key || !cur.candles.length) return cur;
      const candles = mergeLive(cur.candles, token.price, frameSpec(frame), Date.now() / 1000);
      return candles === cur.candles ? cur : { ...cur, candles };
    });
  }, [token.price, key, frame]);
  const refresh = () => {
    setReading(true);
    setAsked((n) => n + 1);
  };
  /** One more page of history, for a chart that was scrolled or zoomed out past its oldest candle. */
  const older = () => {
    const first = state.key === key ? state.candles[0] : undefined;
    const spec = frameSpec(frame);
    if (back.current.key !== key) back.current = { key, busy: false, done: false };
    const job = back.current;
    if (!first || job.busy || job.done || spec.source !== "ohlcv" || state.candles.length >= MAX_BARS) return;
    job.busy = true;
    void fetchCandles(frameQuery({ chain, pair, address }, frame, first.time)).then((result) => {
      job.busy = false;
      if (result.status === "down") return;
      const rows = result.candles.filter((row) => row.time < first.time);
      if (!rows.length) job.done = true;
      else setState((cur) => (cur.key === key && cur.candles[0]?.time === first.time ? { ...cur, candles: mergeOlder(rows, cur.candles) } : cur));
    });
  };
  const own = state.key === key ? state : { key, candles: [] as Candle[], status: "loading" as const };
  return { ...own, refresh, older, reading };
}

export type ChartLook = {
  type: ChartType;
  onType: (type: ChartType) => void;
  /** Box size in percent for price-only types, 0 for automatic. */
  box: number;
  onBox: (box: number) => void;
  overlays?: Overlay[];
  lower?: LowerPane[];
};

/** A level drawn across the chart. Without a tone, stops read red and the rest green. */
export type ProLine = { id: string; price: number; label?: string; tone?: "up" | "down" | "entry" };

type Shared = ChartLook & {
  frame: AnyFrame;
  onFrame: (frame: AnyFrame) => void;
  main: boolean;
  trades?: ChartTrade[];
  positions?: ChartPosition[];
  orders?: ProLine[];
  marks?: ProMark[];
  delta?: DeltaBar[];
  /** The coin's latest swaps. Without them the footprint type isn't offered. */
  tape?: TapeRow[];
};

/** A coin's chart: reads its candles and draws them. */
export function ProChart({ token, onOpen, ...rest }: Shared & { token: Token; /** Side charts: make this the open coin. */ onOpen?: () => void }) {
  const { candles, status, refresh, older, reading } = useCandles(token, rest.frame);
  const change = token.change.h1;
  return (
    <ProChartView
      {...rest}
      name={token.symbol}
      chartKey={token.id}
      candles={candles}
      status={status}
      onRefresh={refresh}
      refreshing={reading}
      onOlder={older}
      price={token.price}
      supply={token.price > 0 && token.marketCap > 0 ? token.marketCap / token.price : 0}
      header={
        <>
          {onOpen ? (
            <button type="button" onClick={onOpen} title={`Trade ${token.symbol}`} className="max-w-24 shrink-0 truncate font-semibold hover:underline">
              {token.symbol}
            </button>
          ) : (
            <span className="max-w-24 shrink-0 truncate font-semibold">{token.symbol}</span>
          )}
          <span className={cn("tabular-nums text-muted", rest.main && "hidden @2xl:inline")}>{money(token.marketCap)}</span>
          <span className={cn("hidden whitespace-nowrap tabular-nums @2xl:inline", change >= 0 ? "text-up" : "text-down")}>
            {change >= 0 ? "+" : ""}
            {change.toFixed(1)}% 1h
          </span>
        </>
      }
    />
  );
}

/** The chart itself, for any candles: spot coins read theirs above, perps can pass their own. */
export function ProChartView({
  name,
  chartKey,
  candles,
  status,
  onRefresh,
  refreshing = false,
  onOlder,
  price: live,
  supply = 0,
  header,
  frames,
  format,
  frame,
  onFrame,
  main,
  type,
  onType,
  box,
  onBox,
  overlays = [],
  lower = [],
  trades = [],
  positions = [],
  orders = [],
  marks = [],
  delta = [],
  tape,
}: Shared & {
  name: string;
  /** Changes when the chart shows something else, so the view starts fresh. */
  chartKey: string;
  candles: Candle[];
  status: FeedStatus;
  /** Read the candles again now. Without it there's no refresh button. */
  onRefresh?: () => void;
  refreshing?: boolean;
  /** The view went past the oldest candle. */
  onOlder?: () => void;
  /** Live price, drawn as the dotted line whatever the bars do. */
  price: number;
  /** Above 0, the scale reads as market cap. */
  supply?: number;
  header?: ReactNode;
  /** Only these intervals, for a market that has no others. Left out, every interval and a custom one. */
  frames?: AnyFrame[];
  /** How prices read on the scale. Defaults to market cap or price. */
  format?: (price: number) => string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const drawn = useRef<Drawn | null>(null);
  const shown = useRef<ShapedBar[]>([]);
  const view = useRef<{ key: string; range: LogicalRange | null }>({ key: "", range: null });
  const [lib, setLib] = useState<Lib | null>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const plain = format ?? ((n: number) => (supply > 0 ? money(n * supply) : price(n)));
  // Zoomed far out, the scale runs below zero, where there's no price to name.
  const cap = (n: number) => (n < 0 ? "" : plain(n));
  const capRef = useRef(cap);
  capRef.current = cap;
  const priceOnly = isPriceOnly(type);
  const foot = type === "footprint" && tape ? tape : null;
  const panes = main ? lower.filter((id) => id !== "depth") : [];
  const paneKey = panes.join();
  const overlayKey = overlays.join();
  const viewKey = `${chartKey}:${frame}:${priceOnly ? `${type}:${box}` : type === "footprint" ? type : "time"}`;

  const bars = useMemo(() => shapeBars(type, candles, box), [type, candles, box]);
  const barsRef = useRef(bars);
  barsRef.current = bars;
  const draw = useDrawings(chartKey);
  const plot = useRef<PlotApi | null>(null);
  const [area, setArea] = useState({ w: 0, h: 0, view: "" });
  const olderRef = useRef(onOlder);
  olderRef.current = onOlder;
  /** The person moved the view, so running out of candles means they want more. */
  const touched = useRef(false);
  const cells = useMemo(() => (foot ? footprint(candles, foot, frameSpec(frame).bucket) : null), [foot, candles, frame]);

  useEffect(() => {
    let dead = false;
    import("lightweight-charts").then(
      (mod) => !dead && setLib(mod),
      () => !dead && setFailed(true),
    );
    return () => {
      dead = true;
    };
  }, []);

  useEffect(() => {
    const node = host.current;
    if (!lib || !node) return;
    const paint = paintOf(node);
    const wantPanes = paneKey ? (paneKey.split(",") as LowerPane[]) : [];
    const wantOver = overlayKey ? (overlayKey.split(",") as Overlay[]) : [];
    const priceFormat = { type: "custom" as const, minMove: 0.000000000001, formatter: (n: number) => capRef.current(n) };
    const dollars = { type: "custom" as const, minMove: 1, formatter: (n: number) => money(n) };
    const cross = { color: `${paint.faint}99`, width: 1 as const, style: lib.LineStyle.Dashed, labelBackgroundColor: "#2b323c" };
    const chart = lib.createChart(node, {
      autoSize: true,
      layout: { background: { type: lib.ColorType.Solid, color: "transparent" }, textColor: paint.faint, fontFamily: paint.font, fontSize: 10, attributionLogo: false, panes: { separatorColor: paint.line, separatorHoverColor: `${paint.faint}33`, enableResize: true } },
      grid: { vertLines: { color: paint.line }, horzLines: { color: paint.line } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.13, bottom: 0.16 } },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: frameSpec(frame).bucket < 60, rightOffset: 4, minBarSpacing: 0.5 },
      crosshair: { mode: lib.CrosshairMode.Normal, vertLine: cross, horzLine: cross },
    });
    const quiet = { priceFormat, priceLineVisible: false, lastValueVisible: false };
    const candle = { ...quiet, upColor: paint.up, downColor: paint.down, wickUpColor: paint.up, wickDownColor: paint.down, borderVisible: false };
    const series = (
      OWN.includes(type)
        ? chart.addCustomSeries(new CanvasSeries(type, paint, { ...lib.customSeriesDefaultOptions, ...quiet, color: paint.fg }))
        : type === "bars"
          ? chart.addSeries(lib.BarSeries, { ...quiet, upColor: paint.up, downColor: paint.down, thinBars: false })
          : type === "line" || type === "markers" || type === "step"
            ? chart.addSeries(lib.LineSeries, { ...quiet, color: paint.fg, lineWidth: 2, lineType: type === "step" ? lib.LineType.WithSteps : lib.LineType.Simple, pointMarkersVisible: type === "markers", pointMarkersRadius: 2.5 })
            : type === "area"
              ? chart.addSeries(lib.AreaSeries, { ...quiet, lineColor: paint.fg, lineWidth: 2, topColor: `${paint.fg}2e`, bottomColor: `${paint.fg}00` })
              : type === "baseline"
                ? chart.addSeries(lib.BaselineSeries, { ...quiet, lineWidth: 2, topLineColor: paint.up, topFillColor1: `${paint.up}38`, topFillColor2: `${paint.up}08`, bottomLineColor: paint.down, bottomFillColor1: `${paint.down}08`, bottomFillColor2: `${paint.down}38` })
                : type === "columns"
                  ? chart.addSeries(lib.HistogramSeries, quiet)
                  : chart.addSeries(lib.CandlestickSeries, type === "hollow" ? { ...candle, borderVisible: true } : candle)
    ) as AnySeries;
    const volume = chart.addSeries(lib.HistogramSeries, { priceFormat: { type: "volume" }, priceScaleId: "volume", lastValueVisible: false, priceLineVisible: false });
    chart.priceScale("volume").applyOptions({ scaleMargins: { top: 0.87, bottom: 0 } });

    const extra: Drawn["extra"] = {};
    // Overlays never set the scale, or a far-off average would squash the price.
    const over = (color: string, dashed = false) => chart.addSeries(lib.LineSeries, { ...quiet, autoscaleInfoProvider: () => null, color, lineWidth: 1, lineStyle: dashed ? lib.LineStyle.Dashed : lib.LineStyle.Solid, crosshairMarkerVisible: false });
    if (wantOver.includes("ema")) Object.assign(extra, { emaFast: over(EMA_FAST), emaSlow: over(EMA_SLOW) });
    if (wantOver.includes("bb")) Object.assign(extra, { bbTop: over(`${paint.faint}cc`), bbMid: over(`${paint.faint}80`, true), bbLow: over(`${paint.faint}cc`) });
    if (wantOver.includes("vwap")) extra.vwap = over(VWAP);
    const profile = wantOver.includes("profile") ? new ProfileLayer(paint) : null;
    if (profile) series.attachPrimitive(profile);
    wantPanes.forEach((id, i) => {
      const pane = i + 1;
      const base = { priceLineVisible: false, crosshairMarkerVisible: false, lineWidth: 1 as const };
      if (id === "delta") extra.delta = chart.addSeries(lib.HistogramSeries, { priceFormat: dollars, priceLineVisible: false, lastValueVisible: false }, pane);
      if (id === "cvd") extra.cvd = chart.addSeries(lib.LineSeries, { ...base, color: paint.fg, priceFormat: dollars }, pane);
      if (id === "rsi") {
        extra.rsi = chart.addSeries(lib.LineSeries, { ...base, color: EMA_SLOW, priceFormat: { type: "custom", minMove: 0.1, formatter: (n: number) => n.toFixed(0) } }, pane);
        for (const level of [70, 30]) extra.rsi.createPriceLine({ price: level, color: `${paint.faint}66`, lineWidth: 1, lineStyle: lib.LineStyle.Dashed, axisLabelVisible: false, title: "" });
      }
      if (id === "macd") {
        extra.macdHist = chart.addSeries(lib.HistogramSeries, { priceFormat, priceLineVisible: false, lastValueVisible: false }, pane);
        extra.macdLine = chart.addSeries(lib.LineSeries, { ...base, lastValueVisible: false, color: EMA_FAST, priceFormat }, pane);
        extra.macdSignal = chart.addSeries(lib.LineSeries, { ...base, lastValueVisible: false, color: VWAP, priceFormat }, pane);
      }
    });
    chart.panes().forEach((item, i) => {
      item.setStretchFactor(i === 0 ? 4 : 1);
      const label = i ? LOWER_PANES.find((row) => row.id === wantPanes[i - 1])?.label : null;
      if (label) lib.createTextWatermark(item, { horzAlign: "left", vertAlign: "top", lines: [{ text: label, color: paint.faint, fontSize: 10, fontFamily: paint.font }] });
    });
    const now = series.createPriceLine({ price: 0, color: paint.faint, lineWidth: 1, lineStyle: lib.LineStyle.Dotted, axisLabelVisible: true, axisLabelTextColor: paint.panel, title: "" });
    // Footprints need room for their numbers; few, fat Kagi and P&F columns stay a sensible width.
    const fit = () => {
      const bars = barsRef.current.length;
      const width = node.clientWidth;
      const wide = type === "kagi" || type === "pnf";
      const many = type === "footprint" ? Math.max(3, Math.floor((width - 60) / 92)) : wide ? Math.floor(width / 26) : Math.min(main ? 120 : 60, Math.max(20, Math.floor(width / 7)));
      // A handful of candles keeps a normal width instead of filling the screen.
      const from = wide || bars < 8 ? bars - Math.min(many, 40) : Math.max(type === "footprint" ? -1 : 0, bars - many);
      chart.priceScale("right").setAutoScale(true);
      chart.timeScale().setVisibleLogicalRange({ from, to: bars + (type === "footprint" ? 0 : 4) });
    };
    // Positions are worked out from the bar spacing, so a drawing can sit between bars or past the last one.
    const step = frameSpec(frame).bucket;
    const times = () => barsRef.current.map((row) => row.time);
    const scale = () => {
      const a = chart.timeScale().logicalToCoordinate(0 as Logical);
      const b = chart.timeScale().logicalToCoordinate(1 as Logical);
      return a == null || b == null || a === b || !barsRef.current.length ? null : { a: a as number, gap: b - a };
    };
    plot.current = {
      timeToX: (time) => {
        const s = scale();
        return s ? s.a + timeToIndex(times(), time, step) * s.gap : null;
      },
      xToTime: (x) => {
        const s = scale();
        return s ? indexToTime(times(), (x - s.a) / s.gap, step) : null;
      },
      priceToY: (at) => series.priceToCoordinate(at),
      yToPrice: (y) => series.coordinateToPrice(y),
    };
    // Every repaint of the price pane passes here, so drawings follow scrolling, zooming and the price scale.
    let queued = 0;
    const follow = () => {
      queued = 0;
      const s = scale();
      const next = { w: chart.timeScale().width(), h: chart.panes()[0]?.getHeight() ?? 0, view: `${s?.a.toFixed(1)}:${s?.gap.toFixed(3)}:${series.coordinateToPrice(0)}:${series.coordinateToPrice(100)}` };
      setArea((cur) => (cur.w === next.w && cur.h === next.h && cur.view === next.view ? cur : next));
    };
    series.attachPrimitive({
      paneViews: () => [
        {
          zOrder: () => "bottom",
          renderer: () => ({
            draw: () => {
              if (!queued) queued = requestAnimationFrame(follow);
            },
          }),
        },
      ],
    });
    drawn.current = { chart, main: series, volume, profile, extra, now, fit, marks: lib.createSeriesMarkers(series, []), lines: [] };
    shown.current = [];
    chart.subscribeCrosshairMove((param) => setHover(param.point && param.logical != null ? Math.round(param.logical) : null));
    chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      if (shown.current.length) view.current = { key: viewKey, range };
      if (touched.current && range && range.from < 5) olderRef.current?.();
      const first = range && barsRef.current[Math.max(0, Math.ceil(range.from))];
      // Baseline: above or below where the screen starts.
      if (type === "columns" && range && first) {
        // Columns from zero would all look the same height, so they stand a little under the lowest on screen.
        const seen = barsRef.current.slice(Math.max(0, Math.ceil(range.from)), Math.ceil(range.to) + 1).map((row) => row.close);
        const low = Math.min(...seen);
        (series as unknown as ISeriesApi<"Histogram">).applyOptions({ base: low - (Math.max(...seen) - low) * 0.25 });
      }
      if (type === "baseline" && first) (series as unknown as ISeriesApi<"Baseline">).applyOptions({ baseValue: { type: "price", price: first.close } });
    });
    setReady((n) => n + 1);
    return () => {
      drawn.current = null;
      plot.current = null;
      cancelAnimationFrame(queued);
      setHover(null);
      chart.remove();
    };
  }, [lib, paneKey, overlayKey, frame, type, viewKey, main]);

  const tone = (up: boolean, alpha = "") => (host.current ? `${paintOf(host.current)[up ? "up" : "down"]}${alpha}` : "#888888");

  // `ready` counts rebuilt charts: a new one starts empty and needs everything again.
  useEffect(() => {
    const d = drawn.current;
    if (!d || !host.current) return;
    const { up, down } = paintOf(host.current);
    const shade = (on: boolean, alpha = "") => `${on ? up : down}${alpha}`;
    const at = (row: Candle) => row.time as UTCTimestamp;
    const point = (row: ShapedBar): SeriesDataItemTypeMap[SeriesType] => {
      if (OWN.includes(type)) return { time: at(row), bar: row, cells: cells?.get(row.time) } as CanvasBar;
      if (type === "columns") return { time: at(row), value: row.close, color: shade(row.up, "b3") };
      if (type === "line" || type === "markers" || type === "step" || type === "area" || type === "baseline") return { time: at(row), value: row.close };
      const ohlc = { time: at(row), open: row.open, high: row.high, low: row.low, close: row.close };
      if (type !== "hollow") return ohlc;
      const colour = shade(row.up);
      return { ...ohlc, color: row.close >= row.open ? "transparent" : colour, borderColor: colour, wickColor: colour };
    };
    const vol = (row: ShapedBar) => ({ time: at(row), value: row.volume, color: shade(row.up, "38") });
    if (!cells && !priceOnly && type !== "volcandles" && sameButLast(shown.current, bars)) {
      const last = bars[bars.length - 1];
      d.main.update(point(last));
      d.volume.update(vol(last));
    } else {
      const first = shown.current.length === 0;
      d.main.setData(bars.map(point));
      d.volume.setData(bars.map(vol));
      if (first && bars.length) {
        const saved = view.current.key === viewKey ? view.current.range : null;
        if (saved) d.chart.timeScale().setVisibleLogicalRange(saved);
        else {
          touched.current = false;
          d.fit();
        }
      }
    }
    shown.current = bars;
    d.profile?.show(bars);

    // Averages read the real candles, except on price-only charts, where the bricks are the bars.
    const base: Candle[] = priceOnly ? bars : candles;
    const closes = base.map((row) => row.close);
    const line = (series: ISeriesApi<"Line"> | undefined, values: Series) => series?.setData(base.map((row, i): LineRow => (values[i] == null ? { time: at(row) } : { time: at(row), value: values[i] as number })));
    const x = d.extra;
    if (x.emaFast) line(x.emaFast, ema(closes, 9));
    if (x.emaSlow) line(x.emaSlow, ema(closes, 21));
    if (x.bbTop) {
      const band = bollinger(closes, 20, 2);
      line(x.bbTop, band.upper);
      line(x.bbMid, band.mid);
      line(x.bbLow, band.lower);
    }
    if (x.vwap) line(x.vwap, vwap(base, frameSpec(frame).bucket < 86_400));
    if (x.rsi) line(x.rsi, rsi(closes, 14));
    if (x.macdLine) {
      const got = macd(closes, 12, 26, 9);
      line(x.macdLine, got.line);
      line(x.macdSignal, got.signal);
      x.macdHist?.setData(base.map((row, i) => (got.hist[i] == null ? { time: at(row) } : { time: at(row), value: got.hist[i] as number, color: shade((got.hist[i] as number) >= 0, "99") })));
    }
  }, [bars, candles, cells, ready, main, type, priceOnly, frame, viewKey]);

  // Swap flow sits on bars that exist, or the panes' time axes would drift apart.
  useEffect(() => {
    const d = drawn.current;
    if (!d || (!d.extra.delta && !d.extra.cvd)) return;
    const by = ontoBars(bars, delta);
    d.extra.delta?.setData(bars.map((row, i) => (by.has(i) ? { time: row.time as UTCTimestamp, value: by.get(i)!, color: tone(by.get(i)! >= 0, "cc") } : { time: row.time as UTCTimestamp })));
    const start = by.size ? Math.min(...by.keys()) : Infinity;
    let sum = 0;
    d.extra.cvd?.setData(bars.map((row, i): LineRow => (i < start ? { time: row.time as UTCTimestamp } : { time: row.time as UTCTimestamp, value: (sum += by.get(i) ?? 0) })));
  }, [delta, bars, ready]);

  const lastUp = candles.length ? candles[candles.length - 1].close >= candles[candles.length - 1].open : true;
  useEffect(() => {
    if (live > 0) drawn.current?.now.applyOptions({ price: live, color: tone(lastUp), axisLabelColor: tone(lastUp) });
  }, [live, lastUp, ready]);

  const firstTime = bars[0]?.time ?? 0;
  const lastTime = bars[bars.length - 1]?.time ?? 0;
  useEffect(() => {
    const d = drawn.current;
    if (!d) return;
    const rows = barsRef.current;
    const all: SeriesMarker<Time>[] = [];
    const place = (ms: number, mark: Omit<SeriesMarker<Time>, "time">) => {
      const i = candleIndexAt(rows, ms / 1000);
      if (i >= 0) all.push({ ...mark, time: rows[i].time as UTCTimestamp } as SeriesMarker<Time>);
    };
    for (const row of trades) place(row.time, { position: row.side === "buy" ? "belowBar" : "aboveBar", shape: row.side === "buy" ? "arrowUp" : "arrowDown", color: tone(row.side === "buy"), text: row.side === "buy" ? "You bought" : "You sold" });
    for (const row of marks) place(row.at, { position: "aboveBar", shape: row.kind === "sniper" ? "circle" : "square", color: row.kind === "sniper" ? "#f0b429" : tone(false), text: row.text });
    all.sort((a, b) => Number(a.time) - Number(b.time));
    d.marks.setMarkers(all);
  }, [trades, marks, firstTime, lastTime, ready]);

  const lineKey = JSON.stringify([orders.map((row) => [row.id, row.price, row.label ?? "", row.tone ?? (/SL|stop/i.test(row.label ?? "") ? "down" : "up")]), positions.map((row) => [row.source, row.entry])]);
  useEffect(() => {
    const d = drawn.current;
    if (!d || !lib) return;
    const [orderRows, entryRows] = JSON.parse(lineKey) as [[string, number, string, "up" | "down" | "entry"][], [string, number][]];
    const hot = host.current ? paintOf(host.current).hot : "#c8f169";
    d.lines.forEach((row) => d.main.removePriceLine(row));
    d.lines = [
      ...entryRows.map(([source, entry]) => d.main.createPriceLine({ price: entry, color: hot, lineWidth: 1, lineStyle: lib.LineStyle.Solid, axisLabelVisible: true, title: `${source === "paper" ? "Paper" : "Wallet"} entry` })),
      ...orderRows.map(([, at, label, kind]) => d.main.createPriceLine({ price: at, color: kind === "entry" ? hot : tone(kind === "up"), lineWidth: 1, lineStyle: kind === "entry" ? lib.LineStyle.Solid : lib.LineStyle.Dashed, axisLabelVisible: true, title: label })),
    ];
  }, [lineKey, lib, ready]);

  /** Under 1 zooms in. Sideways keeps the newest candle in place while it's on screen. */
  function zoomTime(factor: number) {
    const time = drawn.current?.chart.timeScale();
    const range = time?.getVisibleLogicalRange();
    if (!time || !range) return;
    touched.current = true;
    const end = bars.length - 1;
    const anchor = range.to >= end && range.from < end ? (end - range.from) / (range.to - range.from) : 0.5;
    time.setVisibleLogicalRange(zoomRange(range, factor, anchor, 5, MAX_BARS * 1.5));
  }
  function zoomPrice(factor: number) {
    const scale = drawn.current?.chart.priceScale("right");
    const range = scale?.getVisibleRange();
    if (!scale || !range || !bars.length) return;
    const all = bars.reduce((sum, row) => ({ low: Math.min(sum.low, row.low), high: Math.max(sum.high, row.high) }), { low: Infinity, high: 0 });
    const next = zoomRange(range, factor, 0.5, all.high / 2_000, all.high * 20);
    scale.setAutoScale(false);
    scale.setVisibleRange(next);
  }
  const zoomPriceRef = useRef(zoomPrice);
  zoomPriceRef.current = zoomPrice;
  // The wheel zooms sideways by itself; with Shift, Ctrl or Command it stretches the price instead.
  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const touch = () => {
      touched.current = true;
    };
    const wheel = (event: WheelEvent) => {
      touch();
      if (!event.shiftKey && !event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      event.stopPropagation();
      const by = event.deltaY || event.deltaX;
      if (by) zoomPriceRef.current(Math.exp(Math.max(-60, Math.min(60, by)) / 300));
    };
    node.addEventListener("wheel", wheel, { capture: true, passive: false });
    node.addEventListener("pointerdown", touch, true);
    return () => {
      node.removeEventListener("wheel", wheel, true);
      node.removeEventListener("pointerdown", touch, true);
    };
  }, []);
  const zooms: { label: string; icon: LucideIcon; run: () => void }[] = [
    { label: "Zoom in, up and down: taller candles", icon: UnfoldVertical, run: () => zoomPrice(ZOOM) },
    { label: "Zoom out, up and down: shorter candles", icon: FoldVertical, run: () => zoomPrice(1 / ZOOM) },
    { label: "Zoom in sideways: fewer, wider candles", icon: UnfoldHorizontal, run: () => zoomTime(ZOOM) },
    { label: "Zoom out sideways: more candles", icon: FoldHorizontal, run: () => zoomTime(1 / ZOOM) },
  ];
  const tool = "grid size-7 shrink-0 place-items-center rounded text-muted hover:bg-raise hover:text-fg";

  const picked = hover != null && bars[hover] ? bars[hover] : bars[bars.length - 1];
  const names = CHART_TYPES.filter((row) => row.id !== "footprint" || tape);
  const kind = CHART_TYPES.find((row) => row.id === type)!;
  return (
    <section aria-label={`${name} chart`} className="@container relative flex min-h-0 min-w-0 flex-1 flex-col bg-panel">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line pl-3 pr-1 text-xs">
        {header}
        <div className="ml-auto flex min-w-0 items-center">
          {main ? (
            <button type="button" aria-label="Drawing tools" title="Drawing tools" aria-pressed={draw.open} onClick={() => draw.setOpen(!draw.open)} className={cn(tool, "lg:hidden", draw.open && "bg-chip text-fg")}>
              <Pencil aria-hidden className="size-3.5" />
            </button>
          ) : null}
          <FrameMenu name={name} frame={frame} frames={frames} onFrame={onFrame} />
          <Menu
            label={`${name} chart type`}
            align="right"
            className="px-1.5"
            button={
              <>
                <ChartTypeIcon type={type} className="size-4 text-fg" />
                {main ? <span className="hidden @lg:inline">{kind.label}</span> : null}
                <ChevronDown aria-hidden className="size-3 text-faint" />
              </>
            }
          >
            {(close) =>
              GROUPS.map((group) => {
                const rows = names.filter((row) => row.group === group);
                return rows.length ? (
                  <div key={group} role="group" aria-label={group}>
                    <MenuTitle>{group}</MenuTitle>
                    {rows.map((row) => (
                      <MenuItem
                        key={row.id}
                        on={row.id === type}
                        icon={<ChartTypeIcon type={row.id} className="size-4 shrink-0" />}
                        label={row.label}
                        note={row.note}
                        onClick={() => {
                          onType(row.id);
                          close();
                        }}
                      />
                    ))}
                  </div>
                ) : null;
              })
            }
          </Menu>
          {usesBoxes(type) ? (
            <Menu label={`${name} box size`} align="right" className="px-1.5 tabular-nums" button={`Box ${box || `${autoBox(candles)}`}%`}>
              {(close) =>
                BOX_CHOICES.map((size) => (
                  <MenuItem
                    key={size}
                    on={size === box}
                    label={size ? `${size}%` : "Automatic"}
                    note={size ? undefined : `${autoBox(candles)}% now, from how much this coin moves`}
                    onClick={() => {
                      onBox(size);
                      close();
                    }}
                  />
                ))
              }
            </Menu>
          ) : null}
          <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-line" />
          <div role="group" aria-label={`${name} zoom`} className={cn("shrink-0", main ? "flex" : "hidden @md:flex")}>
            {zooms.map(({ label, icon: Icon, run }) => (
              <button key={label} type="button" aria-label={label} title={label} onClick={run} className={tool}>
                <Icon aria-hidden className="size-3.5" />
              </button>
            ))}
          </div>
          <button type="button" aria-label="Fit the chart" title="Back to the latest candles, with the price fitting itself" onClick={() => drawn.current?.fit()} className={tool}>
            <Scan aria-hidden className="size-3.5" />
          </button>
          {onRefresh ? (
            <button type="button" aria-label="Refresh the chart" title="Read this chart again now" aria-busy={refreshing} onClick={onRefresh} className={tool}>
              <RefreshCw aria-hidden className={cn("size-3.5", refreshing && "animate-spin")} />
            </button>
          ) : null}
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        {main ? <DrawBar d={draw} /> : null}
        <div className="relative min-h-0 min-w-0 flex-1">
          <div ref={host} className="absolute inset-0" />
          <DrawLayer d={draw} plot={plot.current} size={area} edit={main} barAt={(time) => bars[candleIndexAt(bars, time)] ?? null} />
          {picked && !failed ? (
            <dl className="pointer-events-none absolute left-2 top-1.5 z-10 flex max-w-[calc(100%-5rem)] rounded bg-panel/75 px-1 flex-wrap gap-x-2.5 text-[0.6875rem] tabular-nums">
              {(main ? (["open", "high", "low", "close"] as const) : (["close"] as const)).map((key) => (
                <div key={key} className="flex gap-1">
                  <dt className="text-faint">{key[0].toUpperCase()}</dt>
                  <dd className={picked.up ? "text-up" : "text-down"}>{cap(picked[key])}</dd>
                </div>
              ))}
              <div className="flex gap-1">
                <dt className="sr-only">Change</dt>
                <dd className={picked.close >= picked.open ? "text-up" : "text-down"}>{pct((picked.close / picked.open - 1) * 100)}</dd>
              </div>
              <div className="flex gap-1">
                <dt className="text-faint">Vol</dt>
                <dd className="text-muted">{money(picked.volume)}</dd>
              </div>
              {overlays.includes("ema") ? (
                <div className="flex gap-1.5">
                  <dt style={words(EMA_FAST)}>EMA 9</dt>
                  <dd style={words(EMA_SLOW)}>EMA 21</dd>
                </div>
              ) : null}
              {overlays.includes("vwap") ? <div style={words(VWAP)}>VWAP</div> : null}
            </dl>
          ) : null}
          {failed || !bars.length ? (
            <p role="status" className="absolute inset-0 grid place-items-center px-4 text-center text-xs text-muted">
              {failed ? "The chart couldn't load. Reload the page to try again." : candles.length ? "Price hasn't moved far enough for one box. Pick a smaller box or a longer interval." : status === "none" ? "No trades to draw on this interval yet." : status === "down" ? "Price history isn't answering. Trying again…" : "Loading chart…"}
            </p>
          ) : null}
          {foot && candles.length && !cells?.size ? <p className="absolute inset-x-0 bottom-8 text-center text-xs text-muted">No recent swaps in these candles. Try a longer interval.</p> : null}
          {status === "ok" && bars.length > 0 && bars.length < 4 && !priceOnly ? (
            <p role="status" className="pointer-events-none absolute inset-x-0 top-8 text-center text-xs text-muted">
              {name} only has {bars.length === 1 ? "one candle" : `${bars.length} candles`} of history on {frame}. Pick a shorter interval to see more.
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
