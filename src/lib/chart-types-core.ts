/**
 * Pro Mode's chart types, pure rules (tested). Everything here is worked out from the same real
 * candles (or, for the footprint, the same real swaps) the plain candle chart uses.
 *
 * Price-built charts (Renko, range bars, line break, Kagi, point & figure) use boxes that are a
 * percent of the price, not a fixed number of dollars: a coin that does 50x would otherwise be one
 * brick at the start and thousands at the end. Boxes sit on one fixed grid, so loading more history
 * or a new live price never redraws the bricks already on screen.
 */

import { candleIndexAt, type Candle } from "./chart-core.ts";
import type { TapeRow } from "./pro-tape-core.ts";

export type ChartType =
  | "candles" | "hollow" | "heikin" | "volcandles" | "bars" | "hilo"
  | "line" | "markers" | "step" | "area" | "hlc" | "baseline" | "columns"
  | "renko" | "range" | "linebreak" | "kagi" | "pnf"
  | "footprint";

export type ChartTypeGroup = "Candles" | "Lines" | "Price only" | "Order flow";
export const CHART_TYPES: { id: ChartType; label: string; group: ChartTypeGroup; note: string }[] = [
  { id: "candles", label: "Candles", group: "Candles", note: "Open, high, low and close" },
  { id: "hollow", label: "Hollow candles", group: "Candles", note: "Hollow when it closed above its open" },
  { id: "heikin", label: "Heikin Ashi", group: "Candles", note: "Averaged candles that smooth out noise" },
  { id: "volcandles", label: "Volume candles", group: "Candles", note: "Wider when more was traded" },
  { id: "bars", label: "Bars", group: "Candles", note: "Classic open, high, low, close bars" },
  { id: "hilo", label: "High-low", group: "Candles", note: "Just the range of each interval" },
  { id: "line", label: "Line", group: "Lines", note: "Closing prices joined up" },
  { id: "markers", label: "Line with markers", group: "Lines", note: "A dot on every close" },
  { id: "step", label: "Step line", group: "Lines", note: "Holds each close until the next one" },
  { id: "area", label: "Area", group: "Lines", note: "Closing line, filled in" },
  { id: "hlc", label: "HLC area", group: "Lines", note: "Close, with the high and low around it" },
  { id: "baseline", label: "Baseline", group: "Lines", note: "Above or below where the screen starts" },
  { id: "columns", label: "Columns", group: "Lines", note: "One column per close" },
  { id: "renko", label: "Renko", group: "Price only", note: "A brick each time price moves one box" },
  { id: "range", label: "Range bars", group: "Price only", note: "Every bar covers the same move" },
  { id: "linebreak", label: "Line break", group: "Price only", note: "Turns only past the last three lines" },
  { id: "kagi", label: "Kagi", group: "Price only", note: "Thick above the last high, thin below the last low" },
  { id: "pnf", label: "Point & figure", group: "Price only", note: "Columns of X up and O down" },
  { id: "footprint", label: "Volume footprint", group: "Order flow", note: "Sold and bought at each price, latest swaps only" },
];

const PRICE_ONLY = new Set<ChartType>(["renko", "range", "linebreak", "kagi", "pnf"]);
/** Bars made by price, not by the clock. */
export const isPriceOnly = (type: ChartType) => PRICE_ONLY.has(type);
export const usesBoxes = (type: ChartType) => isPriceOnly(type) && type !== "linebreak";
export const isChartType = (value: unknown): value is ChartType => CHART_TYPES.some((row) => row.id === value);

export type ShapedBar = Candle & {
  /** Which colour it gets. */
  up: boolean;
  /** Volume candles: 0 to 1, how wide. */
  weight?: number;
  /** Kagi: thick when the line starts, and the price where it changes, if it does. */
  thick?: boolean;
  turn?: number;
  /** Point & figure: how many boxes. */
  boxes?: number;
};

export const BOX_STEPS = [0.1, 0.25, 0.5, 1, 2, 3, 5, 10, 20];
export const BOX_CHOICES = [0, 0.5, 1, 2, 5, 10];
const MAX_BARS = 3_000;

/** Box size in percent: about one and a half normal candles, snapped to a round step so it stays put. */
export function autoBox(candles: Candle[]): number {
  const moves = candles
    .slice(-121, -1)
    .filter((row) => row.low > 0 && row.high >= row.low)
    .map((row) => (row.high / row.low - 1) * 100)
    .sort((a, b) => a - b);
  const want = (moves[moves.length >> 1] ?? 0.7) * 1.5;
  return BOX_STEPS.reduce((best, step) => (Math.abs(Math.log(step / Math.max(want, 0.01))) < Math.abs(Math.log(best / Math.max(want, 0.01))) ? step : best), BOX_STEPS[0]);
}

const bar = (open: number, close: number, extra: Partial<ShapedBar> = {}): ShapedBar => ({
  time: 0,
  open,
  close,
  high: Math.max(open, close),
  low: Math.min(open, close),
  volume: 0,
  up: close >= open,
  ...extra,
});

/** Collects price-built bars, shares out the volume traded while each was forming, and gives each its own time. */
function collector() {
  const out: ShapedBar[] = [];
  let pending = 0;
  let from = 0;
  return {
    out,
    begin(row: Candle) {
      pending += row.volume;
      from = out.length;
    },
    add(next: ShapedBar, time: number) {
      const last = out[out.length - 1];
      // The chart needs every bar at a different time, so bricks from one candle sit a second apart.
      out.push({ ...next, time: last ? Math.max(time, last.time + 1) : time });
    },
    settle() {
      const made = out.length - from;
      if (!made) return;
      for (let i = from; i < out.length; i += 1) out[i].volume = pending / made;
      pending = 0;
    },
    left: () => pending,
  };
}

function renko(rows: Candle[], unit: number): ShapedBar[] {
  const got = collector();
  const at = (level: number) => Math.exp(level * unit);
  let lo = Math.floor(Math.log(rows[0].open) / unit);
  let hi = lo;
  for (const row of rows) {
    got.begin(row);
    const u = Math.log(row.close) / unit;
    for (; u >= hi + 1; lo = hi, hi += 1) got.add(bar(at(hi), at(hi + 1)), row.time);
    for (; u <= lo - 1; hi = lo, lo -= 1) got.add(bar(at(lo), at(lo - 1)), row.time);
    got.settle();
  }
  return got.out;
}

/** The order a candle most likely walked its own range in. */
const path = (row: Candle) => (row.close >= row.open ? [row.open, row.low, row.high, row.close] : [row.open, row.high, row.low, row.close]);

function rangeBars(rows: Candle[], unit: number): ShapedBar[] {
  const got = collector();
  let open = Math.log(rows[0].open);
  let hi = open;
  let lo = open;
  let start = rows[0].time;
  const done = (close: number, time: number) => {
    got.add(bar(Math.exp(open), Math.exp(close), { high: Math.exp(hi), low: Math.exp(lo) }), start);
    open = hi = lo = close;
    start = time;
  };
  for (const row of rows) {
    got.begin(row);
    for (const point of path(row)) {
      const u = Math.log(point);
      while (u >= lo + unit) {
        hi = lo + unit;
        done(hi, row.time);
      }
      while (u <= hi - unit) {
        lo = hi - unit;
        done(lo, row.time);
      }
      hi = Math.max(hi, u);
      lo = Math.min(lo, u);
    }
    got.settle();
  }
  const last = rows[rows.length - 1].close;
  if (hi > lo) got.add(bar(Math.exp(open), last, { high: Math.exp(hi), low: Math.exp(lo), volume: got.left() }), start);
  return got.out;
}

function lineBreak(rows: Candle[]): ShapedBar[] {
  const got = collector();
  let last = bar(rows[0].open, rows[0].open);
  for (const row of rows) {
    got.begin(row);
    const back = got.out.slice(-3);
    const top = Math.max(last.high, ...back.map((line) => line.high));
    const bottom = Math.min(last.low, ...back.map((line) => line.low));
    const next = row.close > (last.up ? last.high : top) ? bar(last.high, row.close) : row.close < (last.up ? bottom : last.low) ? bar(last.low, row.close) : null;
    if (next) {
      got.add(next, row.time);
      last = next;
    }
    got.settle();
  }
  return got.out;
}

/** Turns after a move of two boxes the other way. */
function kagi(rows: Candle[], unit: number): ShapedBar[] {
  const got = collector();
  const legs: { from: number; to: number; time: number; volume: number }[] = [];
  let leg = { from: rows[0].open, to: rows[0].open, time: rows[0].time, volume: 0 };
  for (const row of rows) {
    const move = Math.log(row.close / leg.to);
    const up = leg.to >= leg.from;
    if (leg.to === leg.from || (up ? move > 0 : move < 0)) leg.to = row.close;
    else if (Math.abs(move) >= unit * 2) {
      legs.push(leg);
      leg = { from: leg.to, to: row.close, time: row.time, volume: 0 };
    }
    leg.volume += row.volume;
  }
  if (leg.to !== leg.from) legs.push(leg);
  let thick = legs[0] ? legs[0].to > legs[0].from : true;
  legs.forEach((row, i) => {
    // The shoulder (or waist) to beat is where the line one leg back started.
    const mark = legs[i - 1]?.from;
    const up = row.to > row.from;
    const flips = mark != null && up !== thick && (up ? row.to > mark : row.to < mark);
    got.add(bar(row.from, row.to, { thick, volume: row.volume, ...(flips ? { turn: mark } : {}) }), row.time);
    if (flips) thick = up;
  });
  return got.out;
}

/** One-box steps, three-box reversals, read from highs and lows. */
function pointAndFigure(rows: Candle[], unit: number): ShapedBar[] {
  const got = collector();
  const level = (value: number) => Math.log(value) / unit;
  const cols: { up: boolean; lo: number; hi: number; time: number; volume: number }[] = [];
  let first = Math.floor(level(rows[0].open));
  let col: (typeof cols)[number] | null = null;
  let waiting = 0;
  for (const row of rows) {
    const hi = Math.floor(level(row.high) + 1e-9);
    const lo = Math.ceil(level(row.low) - 1e-9);
    waiting += row.volume;
    if (!col) {
      if (hi > first) col = { up: true, lo: first, hi, time: row.time, volume: 0 };
      else if (lo < first) col = { up: false, lo, hi: first, time: row.time, volume: 0 };
      else first = Math.min(first, hi);
      if (col) cols.push(col);
    } else if (col.up ? hi > col.hi : lo < col.lo) {
      if (col.up) col.hi = hi;
      else col.lo = lo;
    } else if (col.up ? lo <= col.hi - 3 : hi >= col.lo + 3) {
      col = col.up ? { up: false, lo, hi: col.hi - 1, time: row.time, volume: 0 } : { up: true, lo: col.lo + 1, hi, time: row.time, volume: 0 };
      cols.push(col);
    }
    if (col) {
      col.volume += waiting;
      waiting = 0;
    }
  }
  for (const row of cols) {
    const low = Math.exp(row.lo * unit);
    const high = Math.exp(row.hi * unit);
    got.add(bar(row.up ? low : high, row.up ? high : low, { up: row.up, boxes: row.hi - row.lo, volume: row.volume }), row.time);
  }
  return got.out;
}

function heikin(rows: Candle[]): ShapedBar[] {
  const out: ShapedBar[] = [];
  for (const row of rows) {
    const prev = out[out.length - 1];
    const close = (row.open + row.high + row.low + row.close) / 4;
    const open = prev ? (prev.open + prev.close) / 2 : (row.open + row.close) / 2;
    out.push({ time: row.time, open, close, high: Math.max(row.high, open, close), low: Math.min(row.low, open, close), volume: row.volume, up: close >= open });
  }
  return out;
}

/** The bars a chart type draws. `box` is in percent; 0 picks one. */
export function shapeBars(type: ChartType, candles: Candle[], box = 0): ShapedBar[] {
  if (isPriceOnly(type)) {
    const rows = candles.filter((row) => row.low > 0 && row.open > 0 && row.close > 0 && Number.isFinite(row.high));
    if (!rows.length) return [];
    const unit = Math.log(1 + Math.max(0.05, box || autoBox(rows)) / 100);
    const made = type === "renko" ? renko(rows, unit) : type === "range" ? rangeBars(rows, unit) : type === "linebreak" ? lineBreak(rows) : type === "kagi" ? kagi(rows, unit) : pointAndFigure(rows, unit);
    return made.slice(-MAX_BARS);
  }
  if (type === "heikin") return heikin(candles);
  if (type === "volcandles") {
    // Against a high but not record volume, so one freak candle doesn't flatten the rest.
    const sorted = candles.map((row) => row.volume).sort((a, b) => a - b);
    const top = sorted[Math.floor(sorted.length * 0.95)] || 1;
    return candles.map((row) => ({ ...row, up: row.close >= row.open, weight: Math.min(1, Math.sqrt(Math.max(0, row.volume) / top)) }));
  }
  return candles.map((row, i) => ({ ...row, up: type === "hollow" && i ? row.close >= candles[i - 1].close : row.close >= row.open }));
}

/** Only the last bar moved, or one was added. Compares values, because shaped bars are new objects each time. */
export function sameButLast(prev: ShapedBar[], next: ShapedBar[]): boolean {
  const n = prev.length;
  if (n < 2 || (next.length !== n && next.length !== n + 1)) return false;
  const same = (i: number) => (["time", "open", "high", "low", "close", "volume", "weight"] as const).every((key) => prev[i][key] === next[i][key]);
  for (let i = 0; i < n - 1; i += 1) if (!same(i)) return false;
  return next.length === n ? prev[n - 1].time === next[n - 1].time : same(n - 1);
}

/** Adds up timed amounts onto the bars they fall in. */
export function ontoBars(bars: Candle[], rows: { time: number; delta: number }[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const row of rows) {
    const i = candleIndexAt(bars, row.time);
    if (i >= 0) out.set(i, (out.get(i) ?? 0) + row.delta);
  }
  return out;
}

/* ---------- Footprint ---------- */

/** Dollars bought and sold at one price step inside a candle. */
export type FootCell = { step: number; buy: number; sell: number };
/** Finest step the footprint keeps; the chart groups steps until the numbers fit. */
export const FOOT_UNIT = Math.log(1.001);
export const footPrice = (step: number) => Math.exp(step * FOOT_UNIT);

export function footprint(candles: Candle[], tape: Pick<TapeRow, "at" | "price" | "usd" | "side">[], bucket: number): Map<number, FootCell[]> {
  const by = new Map<number, Map<number, FootCell>>();
  for (const row of tape) {
    if (!(row.price > 0) || !(row.usd > 0)) continue;
    const seconds = row.at / 1000;
    const candle = candles[candleIndexAt(candles, seconds)];
    if (!candle || seconds >= candle.time + bucket) continue;
    const cells = by.get(candle.time) ?? new Map<number, FootCell>();
    by.set(candle.time, cells);
    const step = Math.floor(Math.log(row.price) / FOOT_UNIT);
    const cell = cells.get(step) ?? { step, buy: 0, sell: 0 };
    cell[row.side] += row.usd;
    cells.set(step, cell);
  }
  return new Map([...by].map(([time, cells]) => [time, [...cells.values()].sort((a, b) => a.step - b.step)]));
}

/** Joins neighbouring steps, `size` at a time. */
export function groupCells(cells: FootCell[], size: number): FootCell[] {
  const out = new Map<number, FootCell>();
  for (const cell of cells) {
    const step = Math.floor(cell.step / size) * size;
    const row = out.get(step) ?? { step, buy: 0, sell: 0 };
    row.buy += cell.buy;
    row.sell += cell.sell;
    out.set(step, row);
  }
  return [...out.values()].sort((a, b) => a.step - b.step);
}

/* ---------- Volume by price ---------- */

export type ProfileRow = { from: number; to: number; up: number; down: number; /** Inside the 70% of volume around the busiest price. */ core: boolean };
export type Profile = { rows: ProfileRow[]; top: number; /** Index of the busiest price. */ busiest: number };

/** Volume traded at each price across these candles, each candle's volume spread over its own range. */
export function volumeProfile(candles: Candle[], count = 40): Profile | null {
  const rows = candles.filter((row) => row.volume > 0 && row.low > 0);
  const lo = Math.min(...rows.map((row) => row.low));
  const hi = Math.max(...rows.map((row) => row.high));
  if (!rows.length || !(hi > lo)) return null;
  const step = (hi - lo) / count;
  const out: ProfileRow[] = Array.from({ length: count }, (_, i) => ({ from: lo + i * step, to: lo + (i + 1) * step, up: 0, down: 0, core: false }));
  for (const row of rows) {
    const a = Math.min(count - 1, Math.floor((row.low - lo) / step));
    const b = Math.min(count - 1, Math.floor((row.high - lo) / step));
    for (let i = a; i <= b; i += 1) {
      const share = row.high > row.low ? Math.max(0, Math.min(row.high, out[i].to) - Math.max(row.low, out[i].from)) / (row.high - row.low) : 1 / (b - a + 1);
      out[i][row.close >= row.open ? "up" : "down"] += row.volume * share;
    }
  }
  const size = (i: number) => (out[i] ? out[i].up + out[i].down : -1);
  const total = out.reduce((sum, _, i) => sum + size(i), 0);
  let busiest = 0;
  for (let i = 1; i < count; i += 1) if (size(i) > size(busiest)) busiest = i;
  let a = busiest;
  let b = busiest;
  for (let sum = size(busiest); sum < total * 0.7 && (a > 0 || b < count - 1); ) {
    if (size(b + 1) >= size(a - 1)) sum += size((b += 1));
    else sum += size((a -= 1));
  }
  for (let i = a; i <= b; i += 1) out[i].core = true;
  return { rows: out, top: size(busiest), busiest };
}
