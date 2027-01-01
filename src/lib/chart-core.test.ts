import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CHART_FRAMES,
  bollinger,
  bucketStart,
  candleIndexAt,
  computeIndicators,
  ema,
  estimatePath,
  filterFills,
  frameSpec,
  groupFills,
  isAnyFrame,
  lowerPanes,
  macd,
  mergeLive,
  mergeOlder,
  mergeRefresh,
  needsRollup,
  onlyTailChanged,
  parseTicks,
  readIndicators,
  retryDelay,
  rollup,
  rsi,
  sma,
  summarizeFills,
  ticksToCandles,
  vwap,
  DEFAULT_INDICATORS,
  type Candle,
  type FillLike,
} from "./chart-core.ts";

const bar = (time: number, close: number, volume = 1, open = close): Candle => ({
  time,
  open,
  high: Math.max(open, close),
  low: Math.min(open, close),
  close,
  volume,
});

const close = (a: number | null | undefined, b: number, eps = 1e-9) => {
  assert.ok(a != null && Math.abs(a - b) < eps, `${a} ≈ ${b}`);
};

test("frames: ids are unique, seconds come from swaps, rollups ask for more candles", () => {
  const ids = CHART_FRAMES.map((frame) => frame.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ["1s", "15s", "30s", "1m", "3m", "30m", "2H", "6H", "1W", "1M"]) assert.ok(ids.includes(id as never), id);
  assert.equal(frameSpec("15s").source, "trades");
  assert.equal(frameSpec("nope").id, "1m");
  assert.equal(needsRollup(frameSpec("5m")), false);
  assert.equal(needsRollup(frameSpec("3m")), true);
  assert.equal(needsRollup(frameSpec("1M")), true);
  assert.equal(needsRollup(frameSpec("1s")), false);
  for (const frame of CHART_FRAMES) assert.ok(frame.limit <= 1000, frame.id);
});

test("bucketStart: weeks start Monday, months on the 1st (UTC)", () => {
  const wed = Date.UTC(2026, 11, 9, 15, 30) / 1000; // Wed 9 Dec 2026
  assert.equal(bucketStart(wed, frameSpec("1W")), Date.UTC(2026, 11, 7) / 1000);
  assert.equal(bucketStart(wed, frameSpec("1M")), Date.UTC(2026, 11, 1) / 1000);
  assert.equal(bucketStart(wed, frameSpec("1H")), Date.UTC(2026, 11, 9, 15) / 1000);
  assert.equal(bucketStart(wed + 7, frameSpec("15s")), wed);
  const sunday = Date.UTC(2026, 11, 13, 23, 59) / 1000;
  assert.equal(bucketStart(sunday, frameSpec("1W")), Date.UTC(2026, 11, 7) / 1000);
});

test("rollup merges candles into the frame's buckets", () => {
  const rows = [bar(0, 2, 1, 1), bar(60, 5, 2, 2), bar(120, 3, 3, 5), bar(180, 4, 4, 3)];
  const out = rollup(rows, frameSpec("3m"));
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { time: 0, open: 1, high: 5, low: 1, close: 3, volume: 6 });
  assert.equal(out[1].time, 180);
});

test("parseTicks reads the coin's own side of each swap", () => {
  const MINT = "Mint111";
  const body = {
    data: [
      { attributes: { block_timestamp: "2026-12-09T12:00:05Z", kind: "buy", volume_in_usd: "50", to_token_address: MINT, price_to_in_usd: "0.002", price_from_in_usd: "230" } },
      { attributes: { block_timestamp: "2026-12-09T12:00:01Z", kind: "sell", volume_in_usd: "20", from_token_address: MINT, price_from_in_usd: "0.001", price_to_in_usd: "230" } },
      { attributes: { block_timestamp: "bad", kind: "buy", volume_in_usd: "5", price_to_in_usd: "1" } },
      { attributes: { block_timestamp: "2026-12-09T12:00:09Z", kind: "buy", volume_in_usd: "5", price_to_in_usd: "0" } },
    ],
  };
  const ticks = parseTicks(body, MINT);
  assert.equal(ticks.length, 2);
  assert.equal(ticks[0].price, 0.001);
  assert.equal(ticks[1].price, 0.002);
  assert.equal(ticks[1].usd, 50);
});

test("ticksToCandles opens each candle at the last close and skips quiet seconds", () => {
  const t = 1_000_000_000;
  const out = ticksToCandles(
    [
      { at: t + 1, price: 1, usd: 10 },
      { at: t + 3, price: 1.2, usd: 5 },
      { at: t + 20, price: 0.9, usd: 7 },
    ],
    frameSpec("15s"),
  );
  assert.equal(out.length, 2);
  assert.equal(out[0].close, 1.2);
  assert.equal(out[0].volume, 15);
  assert.equal(out[1].open, 1.2);
  assert.equal(out[1].low, 0.9);
});

test("mergeOlder joins pages and merges a shared bucket", () => {
  const rows = [bar(300, 5, 1, 4), bar(600, 6)];
  const older = [bar(0, 2), bar(300, 4, 2, 3)];
  const out = mergeOlder(older, rows);
  assert.deepEqual(out.map((row) => row.time), [0, 300, 600]);
  assert.equal(out[1].open, 3);
  assert.equal(out[1].close, 5);
  assert.equal(out[1].volume, 3);
  assert.deepEqual(mergeOlder([], rows), rows);
});

test("mergeRefresh keeps paged-in history in front of fresh candles", () => {
  const current = [bar(0, 1), bar(60, 2), bar(120, 3)];
  const fresh = [bar(120, 4), bar(180, 5)];
  assert.deepEqual(mergeRefresh(current, fresh).map((row) => row.close), [1, 2, 4, 5]);
});

test("mergeLive updates the open candle and opens the next one", () => {
  const frame = frameSpec("1m");
  const rows = [bar(60, 1)];
  const same = mergeLive(rows, 1.5, frame, 90);
  assert.equal(same.length, 1);
  assert.equal(same[0].high, 1.5);
  const next = mergeLive(rows, 2, frame, 130);
  assert.equal(next.length, 2);
  assert.equal(next[1].open, 1);
  // Seconds frames don't open flat candles on an unchanged price.
  assert.equal(mergeLive([bar(10, 1)], 1, frameSpec("1s"), 20).length, 1);
});

test("sma and ema", () => {
  const values = [1, 2, 3, 4, 5, 6];
  assert.deepEqual(sma(values, 3), [null, null, 2, 3, 4, 5]);
  const e = ema(values, 3);
  assert.equal(e[1], null);
  close(e[2], 2);
  close(e[3], 3);
  close(e[5], 5);
});

test("bollinger bands are symmetric around the average", () => {
  const bands = bollinger([2, 4, 4, 4, 5, 5, 7, 9], 8, 2);
  close(bands.mid[7], 5);
  close(bands.upper[7], 9);
  close(bands.lower[7], 1);
});

test("rsi: all gains is 100, all losses is 0, flat is 50", () => {
  assert.equal(rsi([1, 2, 3, 4, 5, 6], 3)[5], 100);
  assert.equal(rsi([6, 5, 4, 3, 2, 1], 3)[5], 0);
  assert.equal(rsi([1, 1, 1, 1, 1], 3)[4], 50);
  assert.equal(rsi([1, 2], 3).every((value) => value == null), true);
  // Wilder's textbook example (14 periods) lands near 70.5.
  const closes = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28];
  close(rsi(closes, 14)[14], 70.46, 0.05);
});

test("macd line is fast minus slow, histogram is line minus signal", () => {
  const values = Array.from({ length: 60 }, (_, i) => 10 + Math.sin(i / 4) * 2 + i * 0.05);
  const out = macd(values, 12, 26, 9);
  const fast = ema(values, 12);
  const slow = ema(values, 26);
  close(out.line[40], (fast[40] as number) - (slow[40] as number));
  close(out.hist[40], (out.line[40] as number) - (out.signal[40] as number));
  assert.equal(out.signal[25 + 7], null);
  assert.ok(out.signal[25 + 8] != null);
});

test("vwap restarts each UTC day on intraday frames", () => {
  const day = 86400;
  const rows = [bar(day - 60, 10, 1), bar(day - 30, 20, 1), bar(day, 30, 1)];
  const intraday = vwap(rows, true);
  close(intraday[1], 15);
  close(intraday[2], 30);
  close(vwap(rows, false)[2], 20);
});

test("readIndicators fills defaults and clamps numbers", () => {
  assert.deepEqual(readIndicators(null), DEFAULT_INDICATORS);
  const cfg = readIndicators({ rsi: { on: true, length: 9999 }, ma: { on: "yes", fast: "3" }, bb: { mult: -1 } });
  assert.equal(cfg.rsi.on, true);
  assert.equal(cfg.rsi.length, 100);
  assert.equal(cfg.ma.on, false);
  assert.equal(cfg.ma.fast, 3);
  assert.equal(cfg.bb.mult, 0.5);
  assert.deepEqual(lowerPanes(cfg), ["rsi"]);
  const out = computeIndicators([bar(0, 1), bar(60, 2)], cfg, frameSpec("1m"));
  assert.equal(out.maFast.length, 0);
  assert.equal(out.rsi.length, 2);
});

const fill = (id: string, sec: number, side: "buy" | "sell", price: number, usd: number, source: "paper" | "wallet" = "paper"): FillLike => ({
  id,
  time: sec * 1000,
  side,
  price,
  usd,
  source,
});

test("groupFills puts fills on their candle, snaps gaps back and weights the price by coins", () => {
  const candles = [bar(0, 1), bar(60, 1), bar(300, 1)];
  const groups = groupFills(
    [fill("a", 10, "buy", 1, 100), fill("b", 50, "buy", 2, 100, "wallet"), fill("c", 200, "sell", 3, 30), fill("d", -500, "buy", 1, 5)],
    candles,
    frameSpec("1m"),
  );
  assert.equal(groups.length, 2);
  const buy = groups[0];
  assert.equal(buy.time, 0);
  assert.equal(buy.count, 2);
  assert.equal(buy.paper && buy.wallet, true);
  close(buy.price, 200 / 150);
  // 200s is in a gap (no candle at 180), so it snaps to the 60s candle.
  assert.equal(groups[1].time, 60);
  assert.equal(groups[1].side, "sell");
});

test("candleIndexAt, filterFills and summarizeFills", () => {
  const candles = [bar(0, 1), bar(60, 1), bar(120, 1)];
  assert.equal(candleIndexAt(candles, -1), -1);
  assert.equal(candleIndexAt(candles, 61), 1);
  assert.equal(candleIndexAt(candles, 999), 2);
  const fills = [fill("a", 10, "buy", 1, 100), fill("b", 20, "buy", 2, 100, "wallet"), fill("c", 30, "sell", 4, 40)];
  assert.equal(filterFills(fills, "wallet").length, 1);
  const sum = summarizeFills(fills);
  assert.equal(sum.buys, 2);
  assert.equal(sum.sells, 1);
  close(sum.avgBuy, 200 / 150);
  close(sum.avgSell, 4);
  assert.equal(sum.first, 10_000);
});

test("a live price only touches the tail; a refresh or older history doesn't count as that", () => {
  const spec = frameSpec("1m");
  const row = (time: number) => ({ time, open: 1, high: 1, low: 1, close: 1, volume: 1 });
  const rows = [row(0), row(60), row(120)];
  assert.equal(onlyTailChanged(rows, mergeLive(rows, 2, spec, 130)), true);
  assert.equal(onlyTailChanged(rows, mergeLive(rows, 2, spec, 185)), true);
  assert.equal(onlyTailChanged(rows, rows.map((item) => ({ ...item }))), false);
  assert.equal(onlyTailChanged(rows, [row(-60), ...rows]), false);
  assert.equal(onlyTailChanged(rows, [rows[0], rows[1], row(120), row(180)]), false);
  assert.equal(onlyTailChanged([], rows), false);
});

test("retries back off to 30 seconds", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 9].map(retryDelay), [2000, 4000, 8000, 16000, 30000, 30000]);
});

test("the rough path runs through the reported changes and invents nothing", () => {
  const now = 1_800_000_000;
  const rows = estimatePath(2, { m5: 0, h1: 100, h6: 100, h24: 300 }, undefined, now);
  assert.equal(rows[0].open, 0.5);
  assert.equal(rows.at(-1)?.close, 2);
  assert.ok(rows.every((row, i) => i === 0 || row.time > rows[i - 1].time));
  assert.ok(rows.every((row) => row.volume === 0 && row.high <= 2 && row.low >= 0.5));
  // Steadily up between the points: no wiggle.
  assert.ok(rows.every((row) => row.close >= row.open));
  const young = estimatePath(2, { m5: 0, h1: 100, h6: 100, h24: 100 }, (now - 1200) * 1000, now);
  assert.ok(young[0].time >= now - 1260);
  assert.deepEqual(estimatePath(2, { m5: 5, h1: 5, h6: 5, h24: 5 }, (now - 20) * 1000, now), []);
  assert.deepEqual(estimatePath(0, { m5: 5, h1: 5, h6: 5, h24: 5 }, undefined, now), []);
});

test("any interval: parses, picks candles to build from, and refuses sizes that make no sense", () => {
  for (const id of ["1s", "4s", "7m", "45m", "5H", "20D", "2W", "9M", "12M", "1Y", "10Y", ...CHART_FRAMES.map((row) => row.id)]) assert.ok(isAnyFrame(id), id);
  for (const id of ["0m", "60m", "24H", "31D", "13M", "11Y", "05m", "5", "m", "1h", "1.5H", "", null, 5]) assert.equal(isAnyFrame(id), false, String(id));
  const from = (id: string) => {
    const spec = frameSpec(id);
    return [spec.timeframe, spec.aggregate, spec.bucket, spec.limit];
  };
  assert.deepEqual(from("4s"), ["second", 4, 4, 300]);
  assert.deepEqual(from("7m"), ["minute", 1, 420, 1000]);
  assert.deepEqual(from("10m"), ["minute", 5, 600, 800]);
  assert.deepEqual(from("45m"), ["minute", 15, 2700, 1000]);
  assert.deepEqual(from("8H"), ["hour", 4, 28_800, 800]);
  assert.deepEqual(from("2Y").slice(0, 2), ["day", 1]);
  for (const row of CHART_FRAMES) assert.equal(frameSpec(row.id), row);
});

test("any interval: months and years start on calendar edges, weeks on Mondays", () => {
  const start = (id: string, day: string) => new Date(bucketStart(Date.parse(`${day}T15:00:00Z`) / 1000, frameSpec(id)) * 1000).toISOString().slice(0, 10);
  assert.equal(start("1M", "2026-11-17"), "2026-11-01");
  assert.equal(start("3M", "2026-11-17"), "2026-10-01");
  assert.equal(start("12M", "2026-11-17"), "2026-01-01");
  assert.equal(start("1Y", "2026-11-17"), "2026-01-01");
  assert.equal(start("5Y", "2026-11-17"), "2025-01-01");
  assert.equal(start("1W", "2026-11-18"), "2026-11-16");
  assert.equal(new Date(`${start("2W", "2026-11-18")}T00:00:00Z`).getUTCDay(), 1);
});
