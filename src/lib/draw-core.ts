/**
 * Drawings on a chart, kept pure so they can be tested. A drawing remembers times and prices, never
 * pixels, so it stays on the same candle in Lite and Pro and on every interval. Times are UTC seconds.
 */

export type DrawColor = "up" | "down" | "hot" | "fg" | "pay" | "blue" | "violet" | "amber";
export type DrawPoint = { time: number; price: number };
export type DrawKind = "line" | "ray" | "rect" | "arrow" | "fib" | "hline" | "brush" | "text" | "emoji" | "vline" | "ellipse" | "measure";

export type DrawItem = {
  id: string;
  kind: DrawKind;
  color: DrawColor;
  a: DrawPoint;
  b?: DrawPoint;
  pts?: DrawPoint[];
  text?: string;
  emoji?: string;
  /** Line width in pixels. Unset keeps each shape's own. */
  w?: number;
  dash?: boolean;
};

export const MAX_DRAWINGS = 80;
const KINDS: DrawKind[] = ["line", "ray", "rect", "arrow", "fib", "hline", "brush", "text", "emoji", "vline", "ellipse", "measure"];
/** Shapes that need a second point. */
const PAIRS: DrawKind[] = ["line", "ray", "rect", "arrow", "fib", "ellipse", "measure"];

const isPoint = (point: unknown): point is DrawPoint => {
  const row = point as DrawPoint | null;
  return Boolean(row) && Number.isFinite(row!.time) && Number.isFinite(row!.price) && row!.price > 0;
};

export const drawKey = (id: string) => `mt-draw:${id}`;

/** Saved drawings, without anything that can't be drawn. */
export function readDrawings(raw: string | null): DrawItem[] {
  try {
    const list = JSON.parse(raw || "[]") as unknown;
    if (!Array.isArray(list)) return [];
    return (list as DrawItem[]).filter((row) => row && typeof row.id === "string" && KINDS.includes(row.kind) && isPoint(row.a) && (!PAIRS.includes(row.kind) || isPoint(row.b)) && (row.kind !== "brush" || (Array.isArray(row.pts) && row.pts.every(isPoint)))).slice(-MAX_DRAWINGS);
  } catch {
    return [];
  }
}

/** Where a time falls among the bars, as a position that can sit between two bars or past either end. */
export function timeToIndex(times: number[], time: number, step: number): number {
  const n = times.length;
  if (!n) return 0;
  if (time <= times[0]) return (time - times[0]) / step;
  if (time >= times[n - 1]) return n - 1 + (time - times[n - 1]) / step;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= time) lo = mid;
    else hi = mid;
  }
  return lo + (time - times[lo]) / Math.max(1e-9, times[hi] - times[lo]);
}

export function indexToTime(times: number[], index: number, step: number): number {
  const n = times.length;
  if (!n) return 0;
  if (index <= 0) return times[0] + index * step;
  if (index >= n - 1) return times[n - 1] + (index - n + 1) * step;
  const lo = Math.floor(index);
  return times[lo] + (index - lo) * (times[lo + 1] - times[lo]);
}

/** A drawing dragged from one point to another. A drag that would put a price at or below zero does nothing. */
export function moveDrawing(item: DrawItem, from: DrawPoint, to: DrawPoint): DrawItem {
  const shift = (point: DrawPoint): DrawPoint => ({ time: point.time + to.time - from.time, price: point.price + to.price - from.price });
  const next: DrawItem = { ...item, a: shift(item.a) };
  if (item.b) next.b = shift(item.b);
  if (item.pts) next.pts = item.pts.map(shift);
  return [next.a, next.b, ...(next.pts ?? [])].every((point) => !point || point.price > 0) ? next : item;
}

/** The open, high, low or close nearest to a price: what the magnet snaps to. */
export function nearestLevel(bar: { open: number; high: number; low: number; close: number }, price: number): number {
  return [bar.high, bar.low, bar.close].reduce((best, level) => (Math.abs(level - price) < Math.abs(best - price) ? level : best), bar.open);
}

/** "+12.4%, 3h 20m" for the ruler. */
export function measureText(a: DrawPoint, b: DrawPoint): string {
  const pct = (b.price / a.price - 1) * 100;
  const size = Math.abs(pct) >= 1_000 ? `${(b.price / a.price).toFixed(1)}x` : `${pct >= 0 ? "+" : ""}${pct.toFixed(Math.abs(pct) < 10 ? 2 : 1)}%`;
  return `${size}, ${span(Math.abs(b.time - a.time))}`;
}

function span(seconds: number) {
  const s = Math.round(seconds);
  const two = (big: number, bigName: string, small: number, smallName: string) => `${big}${bigName}${small ? ` ${small}${smallName}` : ""}`;
  if (s < 60) return `${s}s`;
  if (s < 3_600) return two(Math.floor(s / 60), "m", s % 60, "s");
  if (s < 86_400) return two(Math.floor(s / 3_600), "h", Math.floor((s % 3_600) / 60), "m");
  return two(Math.floor(s / 86_400), "d", Math.floor((s % 86_400) / 3_600), "h");
}

/**
 * A range made bigger or smaller by `factor` (under 1 zooms in) around `anchor` (0 = its start, 1 =
 * its end), kept between two sizes.
 */
export function zoomRange(range: { from: number; to: number }, factor: number, anchor = 0.5, min = 0, max = Infinity): { from: number; to: number } {
  const size = range.to - range.from;
  const next = Math.min(max, Math.max(min, size * factor));
  const at = range.from + size * anchor;
  return { from: at - next * anchor, to: at + next * (1 - anchor) };
}
