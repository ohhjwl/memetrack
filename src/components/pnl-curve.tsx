import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { IChartApi, ISeriesApi } from "lightweight-charts";
import { curveStats, type DayPnl } from "@/lib/platform-profile-core";
import { cn, money, pnl } from "@/lib/utils";

function cssColor(name: string, fallback: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/** #rrggbb → rgba(); other colour formats are used as they are. */
function fade(color: string, alpha: number) {
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
  if (!hex) return color;
  const n = Number.parseInt(hex, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function tone(value: number) {
  return value > 0 ? "text-up" : value < 0 ? "text-down" : "text-muted";
}

export function dayText(day: string, weekday = false) {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC", ...(weekday ? { weekday: "short" } : {}) });
}

/**
 * P&L over time: the running total on top (green above zero, red below), each day's result as a bar
 * underneath, best and worst day marked. Hover, touch or the arrow keys read out any day.
 */
export function PnlCurve({ days, label, className }: { days: DayPnl[]; label: string; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const line = useRef<ISeriesApi<"Baseline"> | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  const totals = useMemo(() => {
    let sum = 0;
    return days.map((row) => (sum += row.pnl));
  }, [days]);
  const stats = useMemo(() => curveStats(days), [days]);

  useEffect(() => {
    const node = host.current;
    if (!node || days.length < 2) return;
    let dead = false;
    let instance: IChartApi | null = null;
    setAt(null);
    setFailed(false);
    void import("lightweight-charts")
      .then((lib) => {
        if (dead) return;
        const up = cssColor("--color-up", "#4fc98d");
        const down = cssColor("--color-down", "#ff6b4f");
        const fg = cssColor("--color-fg", "#f3f5f7");
        const faint = cssColor("--color-faint", "#9d9191");
        const priceFormat = { type: "custom" as const, minMove: 0.01, formatter: (value: number) => money(value) };
        instance = lib.createChart(node, {
          autoSize: true,
          layout: {
            background: { type: lib.ColorType.Solid, color: "transparent" },
            textColor: faint,
            fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif",
            fontSize: 11,
            attributionLogo: false,
            panes: { separatorColor: fade(fg, 0.07), enableResize: false },
          },
          grid: { vertLines: { visible: false }, horzLines: { color: fade(fg, 0.05) } },
          rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.18, bottom: 0.12 } },
          timeScale: { borderVisible: false, fixLeftEdge: true, fixRightEdge: true, lockVisibleTimeRangeOnResize: true },
          crosshair: {
            mode: lib.CrosshairMode.Magnet,
            vertLine: { color: fade(fg, 0.35), width: 1, style: lib.LineStyle.Solid, labelVisible: false },
            horzLine: { visible: false, labelVisible: false },
          },
          // The page scrolls, not the chart: the range buttons pick the days.
          handleScroll: false,
          handleScale: false,
        });
        const curve = instance.addSeries(lib.BaselineSeries, {
          baseValue: { type: "price", price: 0 },
          topLineColor: up,
          topFillColor1: fade(up, 0.32),
          topFillColor2: fade(up, 0.02),
          bottomLineColor: down,
          bottomFillColor1: fade(down, 0.02),
          bottomFillColor2: fade(down, 0.3),
          lineWidth: 2,
          lineType: lib.LineType.Curved,
          priceLineVisible: false,
          lastValueVisible: false,
          priceFormat,
        });
        let sum = 0;
        curve.setData(days.map((row) => ({ time: row.day, value: (sum += row.pnl) })));
        curve.createPriceLine({ price: 0, color: fade(fg, 0.28), lineWidth: 1, lineStyle: lib.LineStyle.Dashed, axisLabelVisible: false, title: "" });
        // A label next to an edge would be cut off by it; the dot stays.
        const near = Math.max(1, Math.ceil(days.length * 0.07));
        const tag = (day: string, label: string) => {
          const i = days.findIndex((row) => row.day === day);
          return i < near || i >= days.length - near ? "" : label;
        };
        const marks = [
          stats.best ? { time: stats.best.day, position: "aboveBar" as const, shape: "circle" as const, color: up, size: 0.6, text: tag(stats.best.day, `Best ${money(stats.best.pnl)}`) } : null,
          stats.worst ? { time: stats.worst.day, position: "belowBar" as const, shape: "circle" as const, color: down, size: 0.6, text: tag(stats.worst.day, `Worst ${money(stats.worst.pnl)}`) } : null,
        ].filter((mark) => mark !== null);
        lib.createSeriesMarkers(
          curve,
          marks.sort((a, b) => a.time.localeCompare(b.time)),
          { autoScale: false },
        );
        const bars = instance.addSeries(lib.HistogramSeries, { priceLineVisible: false, lastValueVisible: false, priceFormat, base: 0 }, 1);
        bars.setData(days.map((row) => ({ time: row.day, value: row.pnl, color: fade(row.pnl >= 0 ? up : down, 0.75) })));
        instance.priceScale("right", 1).applyOptions({ borderVisible: false, scaleMargins: { top: 0.22, bottom: 0.22 } });
        instance.panes()[0].setStretchFactor(3);
        instance.panes()[1].setStretchFactor(1);
        instance.timeScale().fitContent();
        instance.subscribeCrosshairMove((move) => {
          const index = typeof move.logical === "number" && move.time != null ? Math.round(move.logical) : -1;
          setAt(index >= 0 && index < days.length ? index : null);
        });
        chart.current = instance;
        line.current = curve;
      })
      .catch(() => {
        if (!dead) setFailed(true);
      });
    return () => {
      dead = true;
      chart.current = null;
      line.current = null;
      instance?.remove();
    };
  }, [days, stats]);

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    const last = days.length - 1;
    const from = at ?? last;
    const next =
      event.key === "ArrowLeft" ? Math.max(0, from - 1) : event.key === "ArrowRight" ? Math.min(last, from + 1) : event.key === "Home" ? 0 : event.key === "End" ? last : -1;
    if (next < 0) return;
    event.preventDefault();
    setAt(next);
    if (chart.current && line.current) chart.current.setCrosshairPosition(totals[next], days[next].day, line.current);
  }

  if (days.length < 2 || failed) {
    return (
      <p className="py-8 text-center text-sm text-muted">
        {failed ? "The chart couldn't load. The day-by-day results are below." : days.length === 1 ? `Only one day so far: ${pnl(days[0].pnl)} on ${dayText(days[0].day)}.` : "No closed trades in this range."}
      </p>
    );
  }

  const shown = at ?? days.length - 1;
  const row = days[Math.min(shown, days.length - 1)];
  const total = totals[Math.min(shown, days.length - 1)];
  return (
    <div className={className}>
      <div aria-live="polite" className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs tabular-nums">
        <span className="text-muted">{dayText(row.day, true)}</span>
        <span>
          <span className={cn("font-semibold", tone(row.pnl))}>{pnl(row.pnl)}</span>
          <span className="text-faint"> that day · </span>
          <span className={cn("font-semibold", tone(total))}>{pnl(total)}</span>
          <span className="text-faint"> total</span>
        </span>
      </div>
      <div
        ref={host}
        role="img"
        tabIndex={0}
        onKeyDown={onKey}
        aria-label={`${label}: ${pnl(stats.total)} over ${days.length} days, from ${dayText(days[0].day)} to ${dayText(days[days.length - 1].day)}. Arrow keys read each day.`}
        className="mt-2 h-64 w-full touch-pan-y rounded-lg sm:h-80"
      />
    </div>
  );
}

/** Each day's result on a Monday-first calendar: the numbers behind the curve. */
export function DayGrid({ days, title, note }: { days: DayPnl[]; title: string; note?: string }) {
  const stats = curveStats(days);
  const peak = Math.max(1, ...days.map((row) => Math.abs(row.pnl)));
  const lead = days.length ? (new Date(`${days[0].day}T00:00:00Z`).getUTCDay() + 6) % 7 : 0;
  return (
    <section className="rounded-2xl border border-line bg-panel p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
        {stats.best ? (
          <span className="text-xs text-faint tabular-nums">
            Best day <span className="font-semibold text-up">+{money(stats.best.pnl)}</span> · {dayText(stats.best.day)}
          </span>
        ) : null}
      </div>
      <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[0.6875rem] text-faint" aria-hidden>
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name) => (
          <span key={name}>{name}</span>
        ))}
      </div>
      <ol className="mt-1 grid grid-cols-7 gap-1">
        {days.map((row, i) => (
          <li
            key={row.day}
            title={`${dayText(row.day, true)}: ${pnl(row.pnl)}`}
            className="min-w-0 rounded-lg px-1 py-1.5 text-center tabular-nums sm:px-2 sm:text-left"
            style={{
              gridColumnStart: i === 0 ? lead + 1 : undefined,
              background:
                row.pnl === 0
                  ? "var(--color-raise)"
                  : `color-mix(in srgb, var(--color-${row.pnl > 0 ? "up" : "down"}) ${Math.round(8 + 26 * Math.sqrt(Math.abs(row.pnl) / peak))}%, var(--color-raise))`,
            }}
          >
            <span className="block truncate text-[0.625rem] text-muted">{i === 0 || row.day.endsWith("-01") ? dayText(row.day) : Number(row.day.slice(8))}</span>
            <span className="block truncate text-[0.625rem] font-semibold text-fg sm:text-xs">{row.pnl === 0 ? "–" : `${row.pnl > 0 ? "+" : ""}${money(row.pnl)}`}</span>
          </li>
        ))}
      </ol>
      {note ? <p className="mt-3 text-xs leading-relaxed text-faint">{note}</p> : null}
    </section>
  );
}
