import assert from "node:assert/strict";
import test from "node:test";
import type { Candle } from "./chart-core.ts";
import { autoBox, BOX_STEPS, CHART_TYPES, footPrice, footprint, groupCells, isPriceOnly, ontoBars, sameButLast, shapeBars, volumeProfile } from "./chart-types-core.ts";

const c = (time: number, open: number, close: number, high = Math.max(open, close), low = Math.min(open, close), volume = 100): Candle => ({ time, open, high, low, close, volume });
/** Closes joined into candles a minute apart. */
const run = (...closes: number[]) => closes.slice(1).map((close, i) => c(i * 60, closes[i], close));
const wild = Array.from({ length: 400 }, (_, i) => {
  const at = (n: number) => 0.0004 * Math.exp(Math.sin(n / 17) * 0.6 + Math.sin(n / 3.1) * 0.05 + n / 400);
  return c(i * 60, at(i), at(i + 1), Math.max(at(i), at(i + 1)) * 1.004, Math.min(at(i), at(i + 1)) * 0.996, 50 + (i % 7) * 30);
});

test("every type draws finite bars in time order", () => {
  for (const { id } of CHART_TYPES) {
    const bars = shapeBars(id, wild);
    assert.ok(bars.length > 5, id);
    bars.forEach((row, i) => {
      assert.ok([row.open, row.high, row.low, row.close, row.volume].every(Number.isFinite), id);
      assert.ok(row.high >= Math.max(row.open, row.close) - 1e-12 && row.low <= Math.min(row.open, row.close) + 1e-12, id);
      if (i) assert.ok(row.time > bars[i - 1].time, `${id} time order`);
    });
    assert.deepEqual(shapeBars(id, []), []);
  }
});

test("renko draws one brick per box and needs two boxes to turn", () => {
  const up = shapeBars("renko", run(100, 105.2), 1);
  assert.equal(up.length, 5);
  assert.ok(up.every((row) => row.up && Math.abs(row.close / row.open - 1.01) < 1e-9));
  assert.equal(up.reduce((sum, row) => sum + row.volume, 0).toFixed(6), "100.000000");
  const top = up[4].close;
  assert.equal(shapeBars("renko", run(100, 105.2, top / 1.015), 1).length, 5);
  const turned = shapeBars("renko", run(100, 105.2, top / 1.0202), 1);
  assert.equal(turned.length, 6);
  assert.ok(!turned[5].up && Math.abs(turned[5].open - up[4].open) < 1e-9);
});

test("bricks already drawn stay put when older history or a live price arrives", () => {
  const all = shapeBars("renko", wild, 2).map((row) => row.close);
  const late = shapeBars("renko", wild.slice(200), 2).map((row) => row.close);
  assert.deepEqual(late.slice(-10), all.slice(-10));
});

test("range bars all cover one box except the one still forming", () => {
  const bars = shapeBars("range", wild, 2);
  for (const row of bars.slice(0, -1)) assert.ok(Math.abs(row.high / row.low - 1.02) < 1e-9);
  assert.equal(bars[bars.length - 1].close, wild[wild.length - 1].close);
});

test("line break only turns past the last three lines", () => {
  const rows = shapeBars("linebreak", run(100, 101, 102, 103, 101.5, 99, 98));
  assert.deepEqual(rows.map((row) => [row.open, row.close]), [[100, 101], [101, 102], [102, 103], [102, 99], [99, 98]]);
});

test("kagi turns after two boxes and goes thick over the last shoulder", () => {
  const rows = shapeBars("kagi", run(100, 110, 100, 120, 119.5), 1);
  assert.deepEqual(rows.map((row) => [row.open, row.close]), [[100, 110], [110, 100], [100, 120]]);
  const down = shapeBars("kagi", run(100, 110, 90, 120), 1);
  assert.equal(down[0].thick, true);
  assert.equal(down[1].turn, 100);
  assert.equal(down[2].thick, false);
  assert.equal(down[2].turn, 110);
});

test("point and figure needs three boxes to start a new column", () => {
  const unit = 1.01;
  const at = (n: number) => 100 * unit ** n;
  assert.equal(shapeBars("pnf", run(at(0), at(8), at(6.5)), 1).length, 1);
  const cols = shapeBars("pnf", run(at(0), at(8), at(3), at(9)), 1);
  assert.deepEqual(cols.map((row) => row.up), [true, false, true]);
  assert.ok(cols.every((row) => (row.boxes ?? 0) >= 3));
});

test("heikin ashi averages, hollow compares with the last close", () => {
  const [a, b] = shapeBars("heikin", [c(0, 10, 12, 13, 9), c(60, 12, 14, 15, 11)]);
  assert.deepEqual([a.open, a.close, b.open, b.close], [11, 11, 11, 13]);
  assert.equal(shapeBars("hollow", [c(0, 10, 12), c(60, 10.5, 11)])[1].up, false);
});

test("the automatic box is a round step", () => {
  assert.ok(BOX_STEPS.includes(autoBox(wild)));
  assert.ok(BOX_STEPS.includes(autoBox([])));
});

test("a live tick updates one bar", () => {
  const next = [...wild.slice(0, -1), { ...wild[399], close: wild[399].close * 1.001, high: wild[399].high * 1.01 }];
  for (const { id } of CHART_TYPES) if (!isPriceOnly(id) && id !== "volcandles") assert.ok(sameButLast(shapeBars(id, wild), shapeBars(id, next)), id);
  assert.ok(!sameButLast(shapeBars("candles", wild), shapeBars("candles", wild.slice(1))));
});

test("timed amounts land on the bar they fall in", () => {
  assert.deepEqual([...ontoBars(run(1, 2, 3, 4), [{ time: 59, delta: 5 }, { time: 61, delta: 1 }, { time: 70, delta: -3 }, { time: -5, delta: 9 }])], [[0, 5], [1, -2]]);
});

test("footprint splits real swaps by candle, price and side", () => {
  const rows = run(100, 101, 102);
  const tape = [
    { at: 5_000, price: 100.5, usd: 30, side: "buy" as const },
    { at: 6_000, price: 100.5, usd: 10, side: "sell" as const },
    { at: 65_000, price: 101.5, usd: 7, side: "sell" as const },
    { at: 500_000, price: 101.5, usd: 99, side: "sell" as const },
  ];
  const got = footprint(rows, tape, 60);
  assert.deepEqual([...got.keys()], [0, 60]);
  assert.deepEqual([got.get(0)![0].buy, got.get(0)![0].sell], [30, 10]);
  assert.ok(footPrice(got.get(0)![0].step) <= 100.5);
  assert.deepEqual(groupCells([{ step: -3, buy: 1, sell: 0 }, { step: -1, buy: 0, sell: 2 }, { step: 1, buy: 4, sell: 0 }], 5), [{ step: -5, buy: 1, sell: 2 }, { step: 0, buy: 4, sell: 0 }]);
});

test("volume profile keeps every dollar and marks the busiest price", () => {
  const got = volumeProfile([c(0, 10, 20), c(60, 14, 15, 15, 14, 900)], 10)!;
  assert.equal(Math.round(got.rows.reduce((sum, row) => sum + row.up + row.down, 0)), 1000);
  assert.ok(got.rows[got.busiest].from <= 14.5 && got.rows[got.busiest].to >= 14);
  assert.ok(got.rows[got.busiest].core && !got.rows[0].core);
  assert.equal(volumeProfile([]), null);
});
