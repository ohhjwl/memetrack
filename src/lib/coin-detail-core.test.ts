import { test } from "node:test";
import assert from "node:assert/strict";
import { flowNote, flowRows, keyFigures, sizeWithin, tradeDepth, type DetailCoin } from "./coin-detail-core.ts";

const NOW = 1_800_000_000_000;
const coin = (over: Partial<DetailCoin> = {}): DetailCoin => ({
  price: 0.001,
  marketCap: 1_000_000,
  liquidity: 100_000,
  volume: 240_000,
  volumes: { m5: 1_000, h1: 20_000, h6: 60_000, h24: 240_000 },
  trades: { m5: { buys: 3, sells: 1 }, h1: { buys: 70, sells: 30 }, h6: { buys: 0, sells: 0 }, h24: { buys: 600, sells: 600 } },
  change: { m5: 1, h1: 2, h6: 3, h24: 4 },
  buys24: 600,
  sells24: 600,
  created: NOW - 10 * 86_400_000,
  ...over,
});

test("flow rows: share, pace, and a quiet window", () => {
  const [m5, h1, h6, h24] = flowRows(coin(), NOW);
  assert.equal(m5.buyShare, 0.75);
  assert.equal(h1.pace, 2); // $20k an hour against $10k an hour over the day
  assert.equal(h6.buyShare, null);
  assert.equal(h6.pace, 1);
  assert.equal(h24.pace, null);
  assert.equal(h24.volume, 240_000);
});

test("no pace for a coin under a day old or of unknown age", () => {
  assert.equal(flowRows(coin({ created: NOW - 3_600_000 }), NOW)[1].pace, null);
  assert.equal(flowRows(coin({ created: undefined }), NOW)[1].pace, null);
});

test("without window data only 24h is filled", () => {
  const rows = flowRows(coin({ volumes: undefined, trades: undefined }), NOW);
  assert.equal(rows[1].volume, null);
  assert.equal(rows[1].buys, null);
  assert.equal(rows[3].buys, 600);
  assert.equal(rows[3].volume, 240_000);
  assert.equal(flowNote(rows), null);
});

test("key figures", () => {
  const k = keyFigures(coin(), NOW);
  assert.equal(k.turnover, 2.4);
  assert.equal(k.depth, 0.1);
  assert.equal(k.avgTrade, 200);
  assert.equal(k.tradesPerHour, 50);
  assert.equal(Math.round(k.supply!), 1_000_000_000);
  // A two-hour-old coin's trades happened in two hours, not 24.
  assert.equal(keyFigures(coin({ created: NOW - 7_200_000 }), NOW).tradesPerHour, 600);
  const none = keyFigures(coin({ liquidity: 0, marketCap: 0, buys24: 0, sells24: 0 }), NOW);
  assert.deepEqual([none.turnover, none.depth, none.avgTrade, none.supply], [null, null, null, null]);
});

test("trade depth in a 50/50 pool", () => {
  const [row] = tradeDepth(20_000, [10_000]);
  assert.equal(row.cost, 0.5);
  assert.equal(row.costUsd, 5_000);
  assert.deepEqual(tradeDepth(0), []);
  assert.deepEqual(tradeDepth(Number.NaN), []);
  const max = sizeWithin(100_000, 0.02)!;
  assert.ok(Math.abs(tradeDepth(100_000, [max])[0].cost - 0.02) < 1e-9);
  assert.equal(sizeWithin(0, 0.02), null);
});

test("flow note", () => {
  assert.equal(flowNote(flowRows(coin(), NOW)), "Last hour: trading 2.0x its usual pace, mostly buys.");
  const thin = coin({ created: undefined, trades: { ...coin().trades!, h1: { buys: 2, sells: 1 } } });
  assert.equal(flowNote(flowRows(thin, NOW)), null);
});
