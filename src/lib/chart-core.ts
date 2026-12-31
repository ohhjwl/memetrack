/**
 * Chart rules, kept pure so they can be tested: candle frames and bucketing,
 * seconds candles built from swaps, history paging, indicators (MA, EMA,
 * Bollinger, VWAP, RSI, MACD) and your own fills grouped onto candles.
 * Times are UTC seconds unless a name says ms.
 */

export type Candle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type FrameGroup = "Seconds" | "Minutes" | "Hours" | "Days";

export type FrameSpec = {
  id: string;
  label: string;
  group: FrameGroup;
  /** "trades": built from the pool's latest swaps. "ohlcv": GeckoTerminal candles, rolled up when needed. */
  source: "trades" | "ohlcv";
  timeframe: "second" | "minute" | "hour" | "day";
  aggregate: number;
  /** Nominal bucket length in seconds (a month is ~30 days; `bucketStart` uses the calendar). */
  bucket: number;
  /** How many native candles to ask for (GeckoTerminal allows up to 1000). */
  limit: number;
  /** How often the open chart re-reads candles. */
  refreshMs: number;
};

const MIN = 60;
const HOUR = 3600;
const DAY = 86400;
const WEEK = 7 * DAY;
/** 1970-01-01 was a Thursday; weeks start on Monday 00:00 UTC. */
const MONDAY_OFFSET = 4 * DAY;

export const CHART_FRAMES = [
  { id: "1s", label: "1s", group: "Seconds", source: "trades", timeframe: "second", aggregate: 1, bucket: 1, limit: 300, refreshMs: 8_000 },
  { id: "15s", label: "15s", group: "Seconds", source: "trades", timeframe: "second", aggregate: 15, bucket: 15, limit: 300, refreshMs: 8_000 },
  { id: "30s", label: "30s", group: "Seconds", source: "trades", timeframe: "second", aggregate: 30, bucket: 30, limit: 300, refreshMs: 10_000 },
  { id: "1m", label: "1m", group: "Minutes", source: "ohlcv", timeframe: "minute", aggregate: 1, bucket: MIN, limit: 400, refreshMs: 30_000 },
  { id: "3m", label: "3m", group: "Minutes", source: "ohlcv", timeframe: "minute", aggregate: 1, bucket: 3 * MIN, limit: 900, refreshMs: 30_000 },
  { id: "5m", label: "5m", group: "Minutes", source: "ohlcv", timeframe: "minute", aggregate: 5, bucket: 5 * MIN, limit: 400, refreshMs: 30_000 },
  { id: "15m", label: "15m", group: "Minutes", source: "ohlcv", timeframe: "minute", aggregate: 15, bucket: 15 * MIN, limit: 400, refreshMs: 30_000 },
  { id: "30m", label: "30m", group: "Minutes", source: "ohlcv", timeframe: "minute", aggregate: 15, bucket: 30 * MIN, limit: 800, refreshMs: 30_000 },
  { id: "1H", label: "1H", group: "Hours", source: "ohlcv", timeframe: "hour", aggregate: 1, bucket: HOUR, limit: 400, refreshMs: 60_000 },
  { id: "2H", label: "2H", group: "Hours", source: "ohlcv", timeframe: "hour", aggregate: 1, bucket: 2 * HOUR, limit: 800, refreshMs: 60_000 },
  { id: "4H", label: "4H", group: "Hours", source: "ohlcv", timeframe: "hour", aggregate: 4, bucket: 4 * HOUR, limit: 400, refreshMs: 60_000 },
  { id: "6H", label: "6H", group: "Hours", source: "ohlcv", timeframe: "hour", aggregate: 1, bucket: 6 * HOUR, limit: 1000, refreshMs: 60_000 },
  { id: "12H", label: "12H", group: "Hours", source: "ohlcv", timeframe: "hour", aggregate: 12, bucket: 12 * HOUR, limit: 400, refreshMs: 60_000 },
  { id: "1D", label: "1D", group: "Days", source: "ohlcv", timeframe: "day", aggregate: 1, bucket: DAY, limit: 400, refreshMs: 120_000 },
  { id: "3D", label: "3D", group: "Days", source: "ohlcv", timeframe: "day", aggregate: 1, bucket: 3 * DAY, limit: 1000, refreshMs: 120_000 },
  { id: "1W", label: "1W", group: "Days", source: "ohlcv", timeframe: "day", aggregate: 1, bucket: WEEK, limit: 1000, refreshMs: 120_000 },
  { id: "1M", label: "1M", group: "Days", source: "ohlcv", timeframe: "day", aggregate: 1, bucket: 30 * DAY, limit: 1000, refreshMs: 120_000 },
] as const satisfies readonly FrameSpec[];

export type FrameId = (typeof CHART_FRAMES)[number]["id"];

export const FRAME_GROUPS: FrameGroup[] = ["Seconds", "Minutes", "Hours", "Days"];
export const DEFAULT_FRAME: FrameId = "1m";
/** Frames shown on the chart bar before you pin your own. */
export const DEFAULT_PINNED: FrameId[] = ["1s", "1m", "5m", "15m", "1H", "4H", "1D"];

/** GeckoTerminal's own candle sizes; anything else is rolled up from one of these. */
const NATIVE_SECONDS: Record<string, number> = {
  "minute:1": MIN,
  "minute:5": 5 * MIN,
  "minute:15": 15 * MIN,
  "hour:1": HOUR,
  "hour:4": 4 * HOUR,
  "hour:12": 12 * HOUR,
  "day:1": DAY,
};

export function frameSpec(id: string | null | undefined): FrameSpec {
  return CHART_FRAMES.find((frame) => frame.id === id) ?? madeFrame(id) ?? CHART_FRAMES[3];
}

/** How big a candle can be in each unit. "m" is minutes and "M" months, as on every chart. */
export const FRAME_UNITS = [
  { id: "s", label: "Seconds", max: 59 },
  { id: "m", label: "Minutes", max: 59 },
  { id: "H", label: "Hours", max: 23 },
  { id: "D", label: "Days", max: 30 },
  { id: "W", label: "Weeks", max: 8 },
  { id: "M", label: "Months", max: 12 },
  { id: "Y", label: "Years", max: 10 },
] as const;
export type FrameUnit = (typeof FRAME_UNITS)[number]["id"];
/** Any interval Pro Mode's chart can draw, such as "7m" or "2Y". Every `FrameId` is one. */
export type AnyFrame = `${number}${FrameUnit}`;

const UNIT_SECONDS: Record<FrameUnit, number> = { s: 1, m: MIN, H: HOUR, D: DAY, W: WEEK, M: 30 * DAY, Y: 365 * DAY };
/** GeckoTerminal's candle sizes to build from, biggest first. */
const NATIVE: [FrameSpec["timeframe"], number, number][] = [
  ["day", 1, DAY],
  ["hour", 12, 12 * HOUR],
  ["hour", 4, 4 * HOUR],
  ["hour", 1, HOUR],
  ["minute", 15, 15 * MIN],
  ["minute", 5, 5 * MIN],
  ["minute", 1, MIN],
];

export function splitFrame(id: unknown): { n: number; unit: FrameUnit } | null {
  const hit = typeof id === "string" ? /^([1-9]\d?)([smHDWMY])$/.exec(id) : null;
  const unit = FRAME_UNITS.find((row) => row.id === hit?.[2]);
  return hit && unit && Number(hit[1]) <= unit.max ? { n: Number(hit[1]), unit: unit.id } : null;
}

export function isAnyFrame(id: unknown): id is AnyFrame {
  return splitFrame(id) !== null;
}

/** An interval that isn't in `CHART_FRAMES`: swaps for seconds, else the biggest candles that fit into it. */
function madeFrame(id: string | null | undefined): FrameSpec | null {
  const at = splitFrame(id);
  if (!at || !id) return null;
  const { n, unit } = at;
  const bucket = n * UNIT_SECONDS[unit];
  if (unit === "s") return { id, label: id, group: "Seconds", source: "trades", timeframe: "second", aggregate: n, bucket, limit: 300, refreshMs: 8_000 };
  // Months and years follow the calendar, so only whole days fit into them.
  const [timeframe, aggregate, seconds] = unit === "M" || unit === "Y" ? NATIVE[0] : NATIVE.find((row) => bucket % row[2] === 0)!;
  const group = unit === "m" ? "Minutes" : unit === "H" ? "Hours" : "Days";
  return { id, label: id, group, source: "ohlcv", timeframe, aggregate, bucket, limit: Math.min(1_000, Math.ceil((400 * bucket) / seconds)), refreshMs: unit === "m" ? 30_000 : unit === "H" ? 60_000 : 120_000 };
}

export function isFrameId(id: unknown): id is FrameId {
  return typeof id === "string" && CHART_FRAMES.some((frame) => frame.id === id);
}

/** True when the frame needs GeckoTerminal candles merged into bigger ones. */
export function needsRollup(frame: FrameSpec) {
  if (frame.source !== "ohlcv") return false;
  return NATIVE_SECONDS[`${frame.timeframe}:${frame.aggregate}`] !== frame.bucket;
}

/** Start of the candle a moment falls in. Weeks start Monday, months on the 1st (UTC). */
export function bucketStart(seconds: number, frame: FrameSpec): number {
  const at = splitFrame(frame.id);
  if (at?.unit === "M" || at?.unit === "Y") {
    const date = new Date(seconds * 1000);
    const months = at.n * (at.unit === "Y" ? 12 : 1);
    // Counted from January 1970, so 3 months are quarters and 12 months start in January.
    const month = Math.floor(((date.getUTCFullYear() - 1970) * 12 + date.getUTCMonth()) / months) * months;
    return Date.UTC(1970, month, 1) / 1000;
  }
  if (at?.unit === "W") return Math.floor((seconds - MONDAY_OFFSET) / frame.bucket) * frame.bucket + MONDAY_OFFSET;
  return Math.floor(seconds / frame.bucket) * frame.bucket;
}

/** Merge small candles into the frame's buckets. Input must be sorted by time. */
export function rollup(rows: Candle[], frame: FrameSpec): Candle[] {
  const out: Candle[] = [];
  for (const row of rows) {
    const time = bucketStart(row.time, frame);
    const last = out[out.length - 1];
    if (!last || last.time !== time) {
      out.push({ ...row, time });
      continue;
    }
    last.high = Math.max(last.high, row.high);
    last.low = Math.min(last.low, row.low);
    last.close = row.close;
    last.volume += row.volume;
  }
  return out;
}

/** One swap of the coin, as read from the pool's trade list. */
export type Tick = { at: number; price: number; usd: number };

type GeckoTrade = {
  attributes?: {
    block_timestamp?: string;
    kind?: string;
    volume_in_usd?: string | number;
    from_token_address?: string;
    to_token_address?: string;
    price_from_in_usd?: string | number;
    price_to_in_usd?: string | number;
  };
};

export type TickBody = { data?: GeckoTrade[] };

function num(value: unknown) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * GeckoTerminal's latest swaps of a pool as price ticks of `token`. The coin's
 * USD price is taken from whichever side of the swap it was on; when the
 * addresses aren't given, Gecko's buy/sell kind says (it's the base token's side).
 */
export function parseTicks(body: TickBody | null | undefined, token: string): Tick[] {
  const out: Tick[] = [];
  for (const row of body?.data ?? []) {
    const a = row?.attributes;
    if (!a) continue;
    const ms = Date.parse(String(a.block_timestamp || ""));
    if (!Number.isFinite(ms)) continue;
    let price = 0;
    if (token && a.to_token_address === token) price = num(a.price_to_in_usd);
    else if (token && a.from_token_address === token) price = num(a.price_from_in_usd);
    else price = a.kind === "sell" ? num(a.price_from_in_usd) : num(a.price_to_in_usd);
    if (!(price > 0)) continue;
    out.push({ at: Math.floor(ms / 1000), price, usd: Math.max(0, num(a.volume_in_usd)) });
  }
  return out.sort((x, y) => x.at - y.at);
}

/**
 * Seconds candles from swaps. Each candle opens at the previous close so the
 * bodies join up; empty buckets are left out (a quiet pool shows its gaps).
 */
export function ticksToCandles(ticks: Tick[], frame: FrameSpec): Candle[] {
  const sorted = [...ticks].sort((a, b) => a.at - b.at);
  const out: Candle[] = [];
  for (const tick of sorted) {
    const time = bucketStart(tick.at, frame);
    const last = out[out.length - 1];
    if (last && last.time === time) {
      last.high = Math.max(last.high, tick.price);
      last.low = Math.min(last.low, tick.price);
      last.close = tick.price;
      last.volume += tick.usd;
      continue;
    }
    const open = last ? last.close : tick.price;
    out.push({ time, open, high: Math.max(open, tick.price), low: Math.min(open, tick.price), close: tick.price, volume: tick.usd });
  }
  return out;
}

/** Older candles (from paging back) joined onto the ones already shown. A shared bucket is merged. */
export function mergeOlder(older: Candle[], rows: Candle[]): Candle[] {
  if (!older.length) return rows;
  if (!rows.length) return older;
  const first = rows[0];
  const head = older.filter((row) => row.time <= first.time);
  const last = head[head.length - 1];
  if (last && last.time === first.time) {
    const joined: Candle = {
      time: first.time,
      open: last.open,
      high: Math.max(last.high, first.high),
      low: Math.min(last.low, first.low),
      close: first.close,
      volume: last.volume + first.volume,
    };
    return [...head.slice(0, -1), joined, ...rows.slice(1)];
  }
  return [...head, ...rows];
}

/** Fresh candles from a refresh, keeping older history that was paged in earlier. */
export function mergeRefresh(current: Candle[], fresh: Candle[]): Candle[] {
  if (!fresh.length) return current;
  if (!current.length) return fresh;
  const start = fresh[0].time;
  const keep = current.filter((row) => row.time < start);
  return keep.length ? [...keep, ...fresh] : fresh;
}

/** Put a live price into the candle it belongs to, opening a new candle when the bucket rolls over. */
export function mergeLive(rows: Candle[], live: number, frame: FrameSpec, nowSeconds: number): Candle[] {
  if (!rows.length || !(live > 0)) return rows;
  const last = rows[rows.length - 1];
  const now = bucketStart(nowSeconds, frame);
  if (now < last.time) return rows;
  if (now === last.time) {
    if (last.close === live && last.high >= live && last.low <= live) return rows;
    const next = rows.slice();
    next[next.length - 1] = { ...last, close: live, high: Math.max(last.high, live), low: Math.min(last.low, live) };
    return next;
  }
  // Seconds frames move on swaps only: an unchanged price doesn't open a flat candle every tick.
  if (frame.source === "trades" && live === last.close) return rows;
  // Only the current bucket is opened; a long gap stays a gap.
  return [...rows, { time: now, open: last.close, high: Math.max(last.close, live), low: Math.min(last.close, live), close: live, volume: 0 }];
}

/**
 * True when `next` is `prev` with only its last candle changed, or one candle added: what a live
 * price does. The chart then updates one bar instead of redrawing every series.
 */
export function onlyTailChanged(prev: Candle[], next: Candle[]): boolean {
  const n = prev.length;
  if (n < 2 || (next.length !== n && next.length !== n + 1)) return false;
  return prev[0] === next[0] && prev[n - 2] === next[n - 2] && (next.length === n ? prev[n - 1].time === next[n - 1].time : prev[n - 1] === next[n - 1]);
}

/** What a candle read came back with. "none": the pool really has no candles. "down": no answer, so we don't know. */
export type FrameStatus = "ok" | "none" | "down";

/** Wait before asking again after the nth failed read in a row (1 = first): 2 s, 4 s, 8 s, 16 s, then 30 s. */
export function retryDelay(misses: number): number {
  return Math.min(30_000, 2_000 * 2 ** Math.max(0, misses - 1));
}

/**
 * A rough price path for a coin with no candles at all, drawn only from what DexScreener reports:
 * the price now and its change over 5m, 1h, 6h and 24h. Straight lines between those points, no
 * made-up wiggles or volume. Windows longer than the pool's age start at its first minute.
 */
export function estimatePath(
  price: number,
  change: { m5: number; h1: number; h6: number; h24: number },
  createdMs: number | undefined,
  nowSeconds: number,
): Candle[] {
  if (!(price > 0)) return [];
  const born = createdMs && createdMs > 0 ? Math.floor(createdMs / 1000) : 0;
  const points: { time: number; price: number }[] = [{ time: nowSeconds, price }];
  const windows: [number, number][] = [
    [5 * MIN, change.m5],
    [HOUR, change.h1],
    [6 * HOUR, change.h6],
    [DAY, change.h24],
  ];
  for (const [seconds, pct] of windows) {
    const start = nowSeconds - seconds;
    const ratio = 1 + pct / 100;
    if (Number.isFinite(ratio) && ratio > 0.0001) points.unshift({ time: Math.max(start, born), price: price / ratio });
    if (start <= born) break;
  }
  const span = nowSeconds - points[0].time;
  if (points.length < 2 || span < MIN) return [];
  const step = Math.max(MIN, Math.ceil(span / 96 / MIN) * MIN);
  const at = (time: number) => {
    const i = points.findIndex((point) => point.time >= time);
    if (i <= 0) return i === 0 ? points[0].price : price;
    const a = points[i - 1];
    const b = points[i];
    return b.time === a.time ? b.price : a.price + ((b.price - a.price) * (time - a.time)) / (b.time - a.time);
  };
  const rows: Candle[] = [];
  let prev = points[0].price;
  for (let time = Math.floor(points[0].time / step) * step; time <= nowSeconds; time += step) {
    const close = at(Math.min(nowSeconds, time + step));
    rows.push({ time, open: prev, high: Math.max(prev, close), low: Math.min(prev, close), close, volume: 0 });
    prev = close;
  }
  return rows;
}

// ───────────────────────────── Indicators ─────────────────────────────

export type Series = (number | null)[];

export function sma(values: number[], length: number): Series {
  const out: Series = new Array(values.length).fill(null);
  if (length < 1) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
    if (i >= length) sum -= values[i - length];
    if (i >= length - 1) out[i] = sum / length;
  }
  return out;
}

/** Exponential average seeded with the simple average of the first `length` values. */
export function ema(values: number[], length: number): Series {
  const out: Series = new Array(values.length).fill(null);
  if (length < 1 || values.length < length) return out;
  const k = 2 / (length + 1);
  let prev = 0;
  for (let i = 0; i < length; i += 1) prev += values[i];
  prev /= length;
  out[length - 1] = prev;
  for (let i = length; i < values.length; i += 1) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

export function bollinger(values: number[], length: number, mult: number): { mid: Series; upper: Series; lower: Series } {
  const mid = sma(values, length);
  const upper: Series = new Array(values.length).fill(null);
  const lower: Series = new Array(values.length).fill(null);
  for (let i = length - 1; i < values.length; i += 1) {
    const mean = mid[i];
    if (mean == null) continue;
    let sq = 0;
    for (let j = i - length + 1; j <= i; j += 1) sq += (values[j] - mean) ** 2;
    const sd = Math.sqrt(sq / length);
    upper[i] = mean + mult * sd;
    lower[i] = mean - mult * sd;
  }
  return { mid, upper, lower };
}

/**
 * Volume-weighted average price from typical price (H+L+C)/3. Intraday frames
 * start again each UTC day; daily and bigger frames run from the first candle.
 */
export function vwap(candles: Candle[], intraday: boolean): Series {
  const out: Series = [];
  let pv = 0;
  let vol = 0;
  let day = -1;
  for (const bar of candles) {
    const today = Math.floor(bar.time / DAY);
    if (intraday && today !== day) {
      pv = 0;
      vol = 0;
      day = today;
    }
    const typical = (bar.high + bar.low + bar.close) / 3;
    pv += typical * bar.volume;
    vol += bar.volume;
    out.push(vol > 0 ? pv / vol : null);
  }
  return out;
}

/** Wilder's RSI (0–100). */
export function rsi(values: number[], length: number): Series {
  const out: Series = new Array(values.length).fill(null);
  if (length < 1 || values.length <= length) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= length; i += 1) {
    const move = values[i] - values[i - 1];
    if (move >= 0) gain += move;
    else loss -= move;
  }
  gain /= length;
  loss /= length;
  const value = (g: number, l: number) => (l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l));
  out[length] = value(gain, loss);
  for (let i = length + 1; i < values.length; i += 1) {
    const move = values[i] - values[i - 1];
    gain = (gain * (length - 1) + Math.max(move, 0)) / length;
    loss = (loss * (length - 1) + Math.max(-move, 0)) / length;
    out[i] = value(gain, loss);
  }
  return out;
}

export function macd(values: number[], fast: number, slow: number, signal: number): { line: Series; signal: Series; hist: Series } {
  const quick = ema(values, fast);
  const long = ema(values, slow);
  const line: Series = values.map((_, i) => (quick[i] != null && long[i] != null ? (quick[i] as number) - (long[i] as number) : null));
  const start = line.findIndex((value) => value != null);
  const sig: Series = new Array(values.length).fill(null);
  if (start >= 0) {
    const tail = ema(line.slice(start) as number[], signal);
    for (let i = 0; i < tail.length; i += 1) sig[start + i] = tail[i];
  }
  const hist: Series = line.map((value, i) => (value != null && sig[i] != null ? value - (sig[i] as number) : null));
  return { line, signal: sig, hist };
}

// ─────────────────────────── Indicator settings ───────────────────────────

export type IndicatorConfig = {
  ma: { on: boolean; fast: number; slow: number };
  ema: { on: boolean; fast: number; slow: number };
  bb: { on: boolean; length: number; mult: number };
  vwap: { on: boolean };
  vol: { on: boolean };
  rsi: { on: boolean; length: number };
  macd: { on: boolean; fast: number; slow: number; signal: number };
};

export type IndicatorId = keyof IndicatorConfig;

export const DEFAULT_INDICATORS: IndicatorConfig = {
  ma: { on: false, fast: 7, slow: 25 },
  ema: { on: false, fast: 9, slow: 21 },
  bb: { on: false, length: 20, mult: 2 },
  vwap: { on: false },
  vol: { on: true },
  rsi: { on: false, length: 14 },
  macd: { on: false, fast: 12, slow: 26, signal: 9 },
};

export const INDICATOR_INFO: { id: IndicatorId; label: string; short: string; note: string; pane: boolean }[] = [
  { id: "ma", label: "Moving averages", short: "MA", note: "Simple average of the last N closes, fast and slow", pane: false },
  { id: "ema", label: "Exponential averages", short: "EMA", note: "Averages that lean on the newest candles", pane: false },
  { id: "bb", label: "Bollinger Bands", short: "BB", note: "Average ± N standard deviations; tight bands often come before a big move", pane: false },
  { id: "vwap", label: "VWAP", short: "VWAP", note: "Volume-weighted average price, restarts each UTC day on intraday frames", pane: false },
  { id: "vol", label: "Volume", short: "Vol", note: "Traded dollars per candle", pane: false },
  { id: "rsi", label: "RSI", short: "RSI", note: "Momentum 0–100; over 70 is stretched, under 30 is washed out", pane: true },
  { id: "macd", label: "MACD", short: "MACD", note: "Fast EMA minus slow EMA, with a signal line and histogram", pane: true },
];

function clampInt(value: unknown, min: number, max: number, fallback: number) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function clampNum(value: unknown, min: number, max: number, fallback: number) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/** Read saved indicator settings, filling gaps with defaults and keeping every number in range. */
export function readIndicators(raw: unknown): IndicatorConfig {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, Record<string, unknown> | undefined>;
  const d = DEFAULT_INDICATORS;
  const on = (key: IndicatorId) => (typeof src[key]?.on === "boolean" ? (src[key]?.on as boolean) : d[key].on);
  return {
    ma: { on: on("ma"), fast: clampInt(src.ma?.fast, 2, 400, d.ma.fast), slow: clampInt(src.ma?.slow, 2, 400, d.ma.slow) },
    ema: { on: on("ema"), fast: clampInt(src.ema?.fast, 2, 400, d.ema.fast), slow: clampInt(src.ema?.slow, 2, 400, d.ema.slow) },
    bb: { on: on("bb"), length: clampInt(src.bb?.length, 2, 200, d.bb.length), mult: clampNum(src.bb?.mult, 0.5, 5, d.bb.mult) },
    vwap: { on: on("vwap") },
    vol: { on: on("vol") },
    rsi: { on: on("rsi"), length: clampInt(src.rsi?.length, 2, 100, d.rsi.length) },
    macd: {
      on: on("macd"),
      fast: clampInt(src.macd?.fast, 2, 100, d.macd.fast),
      slow: clampInt(src.macd?.slow, 3, 200, d.macd.slow),
      signal: clampInt(src.macd?.signal, 2, 100, d.macd.signal),
    },
  };
}

export type IndicatorOutput = {
  maFast: Series;
  maSlow: Series;
  emaFast: Series;
  emaSlow: Series;
  bb: { mid: Series; upper: Series; lower: Series } | null;
  vwap: Series;
  rsi: Series;
  macd: { line: Series; signal: Series; hist: Series } | null;
};

/** Everything switched on, worked out once per candle change. Off indicators come back empty. */
export function computeIndicators(candles: Candle[], config: IndicatorConfig, frame: FrameSpec): IndicatorOutput {
  const closes = candles.map((bar) => bar.close);
  const none: Series = [];
  return {
    maFast: config.ma.on ? sma(closes, config.ma.fast) : none,
    maSlow: config.ma.on ? sma(closes, config.ma.slow) : none,
    emaFast: config.ema.on ? ema(closes, config.ema.fast) : none,
    emaSlow: config.ema.on ? ema(closes, config.ema.slow) : none,
    bb: config.bb.on ? bollinger(closes, config.bb.length, config.bb.mult) : null,
    vwap: config.vwap.on ? vwap(candles, frame.bucket < DAY) : none,
    rsi: config.rsi.on ? rsi(closes, config.rsi.length) : none,
    macd: config.macd.on ? macd(closes, config.macd.fast, config.macd.slow, config.macd.signal) : null,
  };
}

/** Extra panes under the price, in order. */
export function lowerPanes(config: IndicatorConfig): ("rsi" | "macd")[] {
  const out: ("rsi" | "macd")[] = [];
  if (config.rsi.on) out.push("rsi");
  if (config.macd.on) out.push("macd");
  return out;
}

// ─────────────────────────── Your trades ───────────────────────────

export type FillLike = {
  id: string;
  /** ms */
  time: number;
  side: "buy" | "sell";
  price: number;
  usd: number;
  source: "paper" | "wallet";
};

export type TradeFilter = "all" | "paper" | "wallet";

export type CandleFills = {
  time: number;
  side: "buy" | "sell";
  usd: number;
  /** Average fill price, weighted by coins traded. */
  price: number;
  count: number;
  paper: boolean;
  wallet: boolean;
  fills: FillLike[];
};

/** Index of the last candle starting at or before `seconds`, or -1. Candles must be sorted. */
export function candleIndexAt(candles: Candle[], seconds: number): number {
  let lo = 0;
  let hi = candles.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time <= seconds) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

export function filterFills<T extends FillLike>(fills: T[], filter: TradeFilter): T[] {
  return filter === "all" ? fills : fills.filter((fill) => fill.source === filter);
}

/**
 * Your fills grouped by the candle they landed in (one group per side), so a
 * candle shows one B and/or one S marker however many times you traded in it.
 * A fill in a gap snaps to the candle before it; fills older than the first
 * candle are left out (page back to see them).
 */
export function groupFills(fills: FillLike[], candles: Candle[], frame: FrameSpec): CandleFills[] {
  if (!fills.length || !candles.length) return [];
  const groups = new Map<string, CandleFills & { qty: number }>();
  for (const fill of fills) {
    if (!(fill.price > 0) || !(fill.usd > 0)) continue;
    const seconds = Math.floor(fill.time / 1000);
    const bucket = bucketStart(seconds, frame);
    const index = candleIndexAt(candles, bucket);
    if (index < 0) continue;
    const time = candles[index].time;
    const key = `${time}:${fill.side}`;
    const row = groups.get(key) ?? { time, side: fill.side, usd: 0, price: 0, qty: 0, count: 0, paper: false, wallet: false, fills: [] };
    row.usd += fill.usd;
    row.qty += fill.usd / fill.price;
    row.count += 1;
    row.fills.push(fill);
    if (fill.source === "wallet") row.wallet = true;
    else row.paper = true;
    groups.set(key, row);
  }
  return [...groups.values()]
    .map(({ qty, ...row }) => ({ ...row, price: qty > 0 ? row.usd / qty : 0, fills: row.fills.sort((a, b) => a.time - b.time) }))
    .sort((a, b) => a.time - b.time || (a.side === "buy" ? -1 : 1));
}

export type FillSummary = {
  buys: number;
  sells: number;
  buyUsd: number;
  sellUsd: number;
  avgBuy: number;
  avgSell: number;
  /** ms of the first fill, or 0. */
  first: number;
};

/** Totals and average prices (weighted by coins) of your fills on this coin. */
export function summarizeFills(fills: FillLike[]): FillSummary {
  let buys = 0;
  let sells = 0;
  let buyUsd = 0;
  let sellUsd = 0;
  let buyQty = 0;
  let sellQty = 0;
  let first = 0;
  for (const fill of fills) {
    if (!(fill.price > 0) || !(fill.usd > 0)) continue;
    if (!first || fill.time < first) first = fill.time;
    if (fill.side === "buy") {
      buys += 1;
      buyUsd += fill.usd;
      buyQty += fill.usd / fill.price;
    } else {
      sells += 1;
      sellUsd += fill.usd;
      sellQty += fill.usd / fill.price;
    }
  }
  return { buys, sells, buyUsd, sellUsd, avgBuy: buyQty > 0 ? buyUsd / buyQty : 0, avgSell: sellQty > 0 ? sellUsd / sellQty : 0, first };
}
