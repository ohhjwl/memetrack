import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { IChartApi, ISeriesApi, UTCTimestamp } from "lightweight-charts";
import { gridTimes, HUES, needsLog, ratioText, relativeLine, SPANS, type Picked, type SpanId } from "@/lib/coin-compare-core";
import type { Token } from "@/lib/market";
import { useCompareCandles } from "@/lib/use-coin-compare";
import { cn } from "@/lib/utils";

const cssColor = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

function timeText(seconds: number, span: SpanId) {
  const date = new Date(seconds * 1000);
  const clock = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return span === "1h" || span === "6h" ? clock : `${date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${clock}`;
}

/** Every coin's price as a move from the same starting point, on one axis. */
export function CompareChart({ coins, span, onSpan }: { coins: { token: Token; pick: Picked }[]; span: SpanId; onSpan: (id: SpanId) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef(new Map<string, ISeriesApi<"Line">>());
  const [lib, setLib] = useState<typeof import("lightweight-charts") | null>(null);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState<number | null>(null);
  const spec = SPANS.find((item) => item.id === span)!;

  const lineOf = useCompareCandles(coins.map((coin) => coin.token), span);
  const view = useMemo(() => {
    const times = gridTimes(spec, Math.floor(Date.now() / 1000));
    const rows = coins.map(({ token, pick }) => {
      const read = lineOf(token);
      return { token, pick, status: read.status, line: relativeLine(read.candles, times, spec.step, token.price) };
    });
    return { times, rows, log: needsLog(rows.map((row) => row.line)) };
  }, [coins, lineOf, spec]);
  const drawn = view.rows.some((row) => row.line.startsAt != null || row.line.ratios[0] != null);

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
    const lines = series.current;
    const fg = cssColor("--color-fg", "#f3f5f7");
    const made = lib.createChart(node, {
      autoSize: true,
      layout: { background: { type: lib.ColorType.Solid, color: "transparent" }, textColor: cssColor("--color-faint", "#858d9b"), fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif", fontSize: 11, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: cssColor("--color-line", "#22262e") } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.08 } },
      timeScale: { borderVisible: false, fixLeftEdge: true, fixRightEdge: true, lockVisibleTimeRangeOnResize: true },
      crosshair: { mode: lib.CrosshairMode.Normal, vertLine: { color: fg, width: 1, style: lib.LineStyle.Dotted, labelVisible: false }, horzLine: { visible: false, labelVisible: false } },
      // The page scrolls, not the chart: the buttons pick the span.
      handleScroll: false,
      handleScale: false,
    });
    made.subscribeCrosshairMove((move) => setAt(typeof move.logical === "number" && move.time != null ? Math.round(move.logical) : null));
    chart.current = made;
    return () => {
      chart.current = null;
      lines.clear();
      made.remove();
    };
  }, [lib]);

  useEffect(() => {
    const made = chart.current;
    if (!lib || !made) return;
    const lines = series.current;
    for (const [id, line] of lines) {
      if (view.rows.some((row) => row.token.id === id)) continue;
      made.removeSeries(line);
      lines.delete(id);
    }
    for (const { token, pick, line } of view.rows) {
      let row = lines.get(token.id);
      if (!row) {
        row = made.addSeries(lib.LineSeries, {
          color: HUES[pick.hue],
          lineWidth: 2,
          priceLineVisible: false,
          priceFormat: { type: "custom", minMove: 0.01, formatter: (value: number) => ratioText(value / 100) },
        });
        lines.set(token.id, row);
      }
      row.setData(view.times.map((time, i) => (line.ratios[i] == null ? { time: time as UTCTimestamp } : { time: time as UTCTimestamp, value: line.ratios[i]! * 100 })));
    }
    const day = span === "7d" || span === "30d";
    made.applyOptions({
      rightPriceScale: { mode: view.log ? lib.PriceScaleMode.Logarithmic : lib.PriceScaleMode.Normal },
      timeScale: {
        tickMarkFormatter: (time: unknown) => {
          const date = new Date(Number(time) * 1000);
          return day ? date.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
        },
      },
    });
    made.timeScale().fitContent();
  }, [lib, view, span]);

  const last = view.times.length - 1;
  const shown = Math.min(at ?? last, last);

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    const next = event.key === "ArrowLeft" ? Math.max(0, shown - 1) : event.key === "ArrowRight" ? Math.min(last, shown + 1) : event.key === "Home" ? 0 : event.key === "End" ? last : -1;
    if (next < 0) return;
    event.preventDefault();
    setAt(next);
    const row = view.rows.find((item) => item.line.ratios[next] != null);
    const line = row && series.current.get(row.token.id);
    if (row && line) chart.current?.setCrosshairPosition(row.line.ratios[next]! * 100, view.times[next] as UTCTimestamp, line);
  }

  const notes = view.rows.flatMap(({ token, status, line }) => {
    if (status === "down") return [`${token.symbol}'s price history isn't answering. Trying again.`];
    if (status === "none") return [`${token.symbol} has no price history to draw.`];
    if (status === "ok" && line.startsAt) return [`${token.symbol} has no trades before ${timeText(line.startsAt, span)}, so its line starts there.`];
    if (status === "ok" && line.ratios.every((value) => value == null)) return [`${token.symbol} has no trades in this span.`];
    return [];
  });
  if (view.log) notes.push("The gap between these coins is wide, so the scale is logarithmic: equal steps up are equal multiples.");

  return (
    <section aria-label="Price compared" className="rounded-2xl border border-line bg-panel p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold tracking-tight">Price from the same start</h3>
        <div role="group" aria-label="Chart span" className="flex items-center rounded-full bg-raise p-0.5">
          {SPANS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={span === item.id}
              onClick={() => onSpan(item.id)}
              className={cn("h-7 rounded-full px-2.5 text-xs font-medium tabular-nums", span === item.id ? "bg-chip text-fg shadow-sm" : "text-muted hover:text-fg")}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-baseline gap-x-5 gap-y-1 text-xs tabular-nums">
        {view.rows.map(({ token, pick, line, status }) => (
          <span key={token.id} className="flex items-center gap-1.5">
            <span aria-hidden className="h-0.5 w-4 rounded-full" style={{ background: HUES[pick.hue] }} />
            <span className="max-w-28 truncate text-muted">{token.symbol}</span>
            <span className="font-semibold text-fg">{line.ratios[shown] != null ? ratioText(line.ratios[shown]!) : status === "loading" ? "…" : "—"}</span>
          </span>
        ))}
        <span className="ml-auto text-faint">{at == null || shown === last ? `Last ${spec.long}` : timeText(view.times[shown], span)}</span>
      </div>
      <div className="relative mt-2">
        <div
          ref={host}
          role="img"
          tabIndex={0}
          onKeyDown={onKey}
          onBlur={() => {
            chart.current?.clearCrosshairPosition();
            setAt(null);
          }}
          aria-label={`Price change over ${spec.long}. ${view.rows.map((row) => `${row.token.symbol} ${row.line.ratios[last] != null ? ratioText(row.line.ratios[last]!) : "not known"}`).join(", ")}. Arrow keys read each point.`}
          className="h-60 w-full touch-pan-y rounded-lg sm:h-72"
        />
        {failed || !drawn ? (
          <p role="status" className="absolute inset-0 grid place-items-center bg-panel text-sm text-muted">
            {failed ? "The chart couldn't load. The figures below still work." : view.rows.some((row) => row.status === "loading") ? "Loading chart…" : "No price history to draw right now."}
          </p>
        ) : null}
      </div>
      {notes.length ? <p className="mt-2 text-xs leading-relaxed text-faint">{notes.join(" ")}</p> : null}
    </section>
  );
}
