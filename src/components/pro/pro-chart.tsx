import { useEffect, useRef, useState } from "react";
import type { IChartApi, ISeriesApi, ISeriesMarkersPluginApi, IPriceLine, SeriesMarker, Time, UTCTimestamp } from "lightweight-charts";
import type { ChartOrderLine, ChartPosition, ChartTrade } from "@/components/coin-chart";
import { fetchCandles, frameQuery, peekCandles } from "@/lib/candle-client";
import { bucketStart, frameSpec, mergeLive, mergeRefresh, onlyTailChanged, retryDelay, rsi, type Candle, type FrameId } from "@/lib/chart-core";
import type { LowerPane } from "@/lib/desk-mode-core";
import type { Token } from "@/lib/market";
import type { DeltaBar } from "@/lib/pro-tape-core";
import { cn, money, price } from "@/lib/utils";

const PRO_FRAMES: FrameId[] = ["1s", "15s", "1m", "5m", "15m", "1H", "4H", "1D"];

/** Things that happened to the coin, drawn on its candles. Times in ms. */
export type ProMark = { id: string; at: number; kind: "dev-sell" | "sniper"; text: string };

type Lib = typeof import("lightweight-charts");
type Drawn = { chart: IChartApi; candles: ISeriesApi<"Candlestick">; volume: ISeriesApi<"Histogram">; delta: ISeriesApi<"Histogram"> | null; rsi: ISeriesApi<"Line"> | null; marks: ISeriesMarkersPluginApi<Time>; lines: IPriceLine[] };

/** Candles for one coin and interval, refreshed on the interval's own clock and ticked by the live price. */
function useCandles(token: Token, frame: FrameId) {
  const key = `${token.id}:${token.pair}:${frame}`;
  const [state, setState] = useState<{ key: string; candles: Candle[]; status: "loading" | "ok" | "none" | "down" }>({ key: "", candles: [], status: "loading" });
  const { chain, pair, address } = token;
  useEffect(() => {
    const query = frameQuery({ chain, pair, address }, frame);
    const seed = peekCandles(query);
    setState({ key, candles: seed ?? [], status: seed ? "ok" : "loading" });
    let stop = false;
    let timer = 0;
    let misses = 0;
    const load = async () => {
      if (document.visibilityState !== "hidden") {
        const result = await fetchCandles(query);
        if (stop) return;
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
  }, [key, chain, pair, address, frame]);
  useEffect(() => {
    setState((cur) => {
      if (cur.key !== key || !cur.candles.length) return cur;
      const candles = mergeLive(cur.candles, token.price, frameSpec(frame), Date.now() / 1000);
      return candles === cur.candles ? cur : { ...cur, candles };
    });
  }, [token.price, key, frame]);
  return state.key === key ? state : { key, candles: [] as Candle[], status: "loading" as const };
}

export function ProChart({
  token,
  frame,
  onFrame,
  main,
  onOpen,
  trades = [],
  positions = [],
  orders = [],
  marks = [],
  delta = [],
  lower = [],
}: {
  token: Token;
  frame: FrameId;
  onFrame: (frame: FrameId) => void;
  main: boolean;
  /** Side charts: make this the open coin. */
  onOpen?: () => void;
  trades?: ChartTrade[];
  positions?: ChartPosition[];
  orders?: ChartOrderLine[];
  marks?: ProMark[];
  delta?: DeltaBar[];
  lower?: LowerPane[];
}) {
  const host = useRef<HTMLDivElement>(null);
  const drawn = useRef<Drawn | null>(null);
  const shown = useRef<Candle[]>([]);
  const [lib, setLib] = useState<Lib | null>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(0);
  const { candles, status } = useCandles(token, frame);
  const supply = token.price > 0 && token.marketCap > 0 ? token.marketCap / token.price : 0;
  const supplyRef = useRef(supply);
  supplyRef.current = supply;
  const wantDelta = main && lower.includes("delta");
  const wantRsi = main && lower.includes("rsi");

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
    // Pro's colours are set on the terminal, not on the page, so read them here.
    const css = getComputedStyle(node);
    const colour = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
    const up = colour("--color-up", "#00E676");
    const down = colour("--color-down", "#FF3B30");
    const line = colour("--color-line", "#1f242c");
    const value = { type: "custom" as const, minMove: 0.000000000001, formatter: (n: number) => (supplyRef.current > 0 ? money(n * supplyRef.current) : price(n)) };
    const chart = lib.createChart(node, {
      autoSize: true,
      layout: { background: { type: lib.ColorType.Solid, color: "transparent" }, textColor: colour("--color-faint", "#858d9b"), fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif", fontSize: 10, attributionLogo: false, panes: { separatorColor: line, enableResize: true } },
      grid: { vertLines: { color: line }, horzLines: { color: line } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.18 } },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: frameSpec(frame).bucket < 60, rightOffset: 4 },
      crosshair: { mode: lib.CrosshairMode.Normal },
    });
    const series = chart.addSeries(lib.CandlestickSeries, { upColor: up, downColor: down, wickUpColor: up, wickDownColor: down, borderVisible: false, priceFormat: value });
    const volume = chart.addSeries(lib.HistogramSeries, { priceFormat: { type: "volume" }, priceScaleId: "volume", lastValueVisible: false, priceLineVisible: false });
    chart.priceScale("volume").applyOptions({ scaleMargins: { top: 0.86, bottom: 0 } });
    let pane = 1;
    const deltaSeries = wantDelta ? chart.addSeries(lib.HistogramSeries, { priceFormat: { type: "custom", minMove: 1, formatter: (n: number) => money(n) }, priceLineVisible: false, title: "Delta" }, pane++) : null;
    const rsiSeries = wantRsi ? chart.addSeries(lib.LineSeries, { color: colour("--color-hot", "#c8f169"), lineWidth: 1, priceLineVisible: false, title: "RSI 14", priceFormat: { type: "custom", minMove: 0.1, formatter: (n: number) => n.toFixed(0) } }, pane++) : null;
    for (const level of rsiSeries ? [70, 30] : []) rsiSeries?.createPriceLine({ price: level, color: line, lineWidth: 1, lineStyle: lib.LineStyle.Dashed, axisLabelVisible: false, title: "" });
    chart.panes().forEach((item, i) => item.setStretchFactor(i === 0 ? 4 : 1));
    drawn.current = { chart, candles: series, volume, delta: deltaSeries, rsi: rsiSeries, marks: lib.createSeriesMarkers(series, []), lines: [] };
    shown.current = [];
    setReady((n) => n + 1);
    return () => {
      drawn.current = null;
      chart.remove();
    };
  }, [lib, wantDelta, wantRsi, frame]);

  const tone = (up: boolean, alpha = "") => {
    const css = host.current ? getComputedStyle(host.current) : null;
    return `${css?.getPropertyValue(up ? "--color-up" : "--color-down").trim() || (up ? "#00E676" : "#FF3B30")}${alpha}`;
  };

  // `ready` counts rebuilt charts: a new one starts empty and needs everything again.
  useEffect(() => {
    const d = drawn.current;
    if (!d) return;
    const bar = (row: Candle) => ({ time: row.time as UTCTimestamp, open: row.open, high: row.high, low: row.low, close: row.close });
    const vol = (row: Candle) => ({ time: row.time as UTCTimestamp, value: row.volume, color: tone(row.close >= row.open, "55") });
    if (onlyTailChanged(shown.current, candles)) {
      const last = candles[candles.length - 1];
      d.candles.update(bar(last));
      d.volume.update(vol(last));
    } else {
      const first = shown.current.length === 0;
      d.candles.setData(candles.map(bar));
      d.volume.setData(candles.map(vol));
      if (first && candles.length) d.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, candles.length - (main ? 120 : 60)), to: candles.length + 4 });
    }
    shown.current = candles;
    if (d.rsi) {
      const values = rsi(candles.map((row) => row.close), 14);
      d.rsi.setData(candles.map((row, i) => (values[i] == null ? { time: row.time as UTCTimestamp } : { time: row.time as UTCTimestamp, value: values[i] as number })));
    }
  }, [candles, ready, main]);

  // Each delta bar sits on a candle that exists, or the panes' time axes would drift apart.
  useEffect(() => {
    const d = drawn.current;
    if (!d?.delta) return;
    const by = new Map(delta.map((row) => [row.time, row.delta]));
    d.delta.setData(candles.map((row) => (by.has(row.time) ? { time: row.time as UTCTimestamp, value: by.get(row.time)!, color: tone(by.get(row.time)! >= 0) } : { time: row.time as UTCTimestamp })));
  }, [delta, candles, ready]);

  const firstTime = candles[0]?.time ?? 0;
  const lastTime = candles[candles.length - 1]?.time ?? 0;
  useEffect(() => {
    const d = drawn.current;
    if (!d) return;
    const spec = frameSpec(frame);
    const all: SeriesMarker<Time>[] = [];
    const place = (ms: number, mark: Omit<SeriesMarker<Time>, "time">) => {
      const time = bucketStart(Math.floor(ms / 1000), spec);
      if (firstTime && time >= firstTime && time <= lastTime) all.push({ ...mark, time: time as UTCTimestamp } as SeriesMarker<Time>);
    };
    for (const row of trades) place(row.time, { position: row.side === "buy" ? "belowBar" : "aboveBar", shape: row.side === "buy" ? "arrowUp" : "arrowDown", color: tone(row.side === "buy"), text: row.side === "buy" ? "You bought" : "You sold" });
    for (const row of marks) place(row.at, { position: "aboveBar", shape: row.kind === "sniper" ? "circle" : "square", color: row.kind === "sniper" ? "#f0b429" : tone(false), text: row.text });
    all.sort((a, b) => Number(a.time) - Number(b.time));
    d.marks.setMarkers(all);
  }, [trades, marks, firstTime, lastTime, frame, ready]);

  const lineKey = JSON.stringify([orders.map((row) => [row.id, row.price, row.label]), positions.map((row) => [row.source, row.entry])]);
  useEffect(() => {
    const d = drawn.current;
    if (!d || !lib) return;
    const [orderRows, entryRows] = JSON.parse(lineKey) as [[string, number, string][], [string, number][]];
    d.lines.forEach((row) => d.candles.removePriceLine(row));
    d.lines = [
      ...entryRows.map(([source, entry]) => d.candles.createPriceLine({ price: entry, color: "#c8f169", lineWidth: 1, lineStyle: lib.LineStyle.Solid, axisLabelVisible: true, title: `${source === "paper" ? "Paper" : "Wallet"} entry` })),
      ...orderRows.map(([, at, label]) => d.candles.createPriceLine({ price: at, color: tone(!/SL|stop/i.test(label)), lineWidth: 1, lineStyle: lib.LineStyle.Dashed, axisLabelVisible: true, title: label })),
    ];
  }, [lineKey, lib, ready]);

  const change = token.change.h1;
  return (
    <section aria-label={`${token.symbol} chart`} className={cn("relative flex min-h-0 min-w-0 flex-col bg-panel", !main && "border-line")}>
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line px-2 text-xs">
        {onOpen ? (
          <button type="button" onClick={onOpen} title={`Trade ${token.symbol}`} className="truncate font-semibold hover:text-up">
            {token.symbol}
          </button>
        ) : (
          <span className="truncate font-semibold">{token.symbol}</span>
        )}
        <span className="tabular-nums text-muted">{money(token.marketCap)}</span>
        <span className={cn("hidden tabular-nums sm:inline", change >= 0 ? "text-up" : "text-down")}>
          {change >= 0 ? "+" : ""}
          {change.toFixed(1)}% 1h
        </span>
        <div role="group" aria-label={`${token.symbol} interval`} className="no-scrollbar ml-auto flex min-w-0 overflow-x-auto">
          {(main ? PRO_FRAMES : PRO_FRAMES.filter((id) => ["1m", "5m", "1H"].includes(id) || id === frame)).map((id) => (
            <button key={id} type="button" aria-pressed={frame === id} onClick={() => onFrame(id)} className={cn("h-6 shrink-0 rounded px-1.5 tabular-nums", frame === id ? "bg-chip font-semibold text-fg" : "text-faint hover:text-fg")}>
              {id}
            </button>
          ))}
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        <div ref={host} className="absolute inset-0" />
        {failed || !candles.length ? (
          <p role="status" className="absolute inset-0 grid place-items-center px-4 text-center text-xs text-muted">
            {failed ? "The chart couldn't load. Reload the page to try again." : status === "none" ? "No trades to draw on this interval yet." : status === "down" ? "Price history isn't answering. Trying again…" : "Loading chart…"}
          </p>
        ) : null}
      </div>
    </section>
  );
}
