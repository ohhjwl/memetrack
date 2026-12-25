import { test } from "node:test";
import assert from "node:assert/strict";
import {
  KEEP_MS,
  MAX_CALLS,
  MAX_PATH,
  RECALL_MS,
  addCalls,
  callReason,
  feedRows,
  hotList,
  kindOf,
  makeCall,
  moveLabel,
  pickCalls,
  readCallView,
  readCalls,
  sinceCall,
  summarizeCalls,
  trackCalls,
} from "./callouts-core.ts";

type Coin = Parameters<typeof makeCall>[0];
const NOW = Date.parse("2026-12-23T12:00:00Z");

function coin(symbol: string, h1: number, over: Partial<Coin> = {}): Coin {
  return {
    id: `solana:${symbol}`,
    chain: "solana",
    address: symbol,
    pair: `${symbol}pool`,
    symbol,
    name: symbol,
    price: 0.001,
    change: { m5: 0, h1, h6: 0, h24: 0 },
    volume: 100_000,
    liquidity: 50_000,
    marketCap: 1_000_000,
    url: "",
    dex: "raydium",
    buys24: 0,
    sells24: 0,
    buys5: 0,
    sells5: 0,
    ...over,
  };
}
const live = (...coins: Coin[]) => new Map(coins.map((token) => [token.id, token]));

test("only real movers with a real pool are called, biggest first, ten at most", () => {
  const pool = [coin("FLAT", 3), coin("THIN", 400, { liquidity: 900 }), coin("UP", 40), coin("DOWN", -60), coin("DEAD", 90, { price: 0 })];
  assert.deepEqual(hotList(pool).map((t) => t.symbol), ["DOWN", "UP"]);
  assert.equal(hotList(Array.from({ length: 30 }, (_, i) => coin(`C${i}`, 20 + i))).length, 10);
});

test("a call says why", () => {
  assert.equal(kindOf(coin("A", 30)), "runner");
  assert.equal(kindOf(coin("A", 30, { change: { m5: 12, h1: 30, h6: 0, h24: 0 } })), "fast-up");
  assert.equal(kindOf(coin("A", 30, { buys5: 30, sells5: 10 })), "buyers");
  assert.equal(kindOf(coin("A", 30, { buys5: 3, sells5: 0 })), "runner");
  assert.equal(kindOf(coin("A", -30)), "dump");
  assert.equal(kindOf(coin("A", -30, { change: { m5: -15, h1: -30, h6: 0, h24: 0 } })), "fast-down");
  assert.equal(callReason(makeCall(coin("A", 184, { change: { m5: -4.2, h1: 184, h6: 0, h24: 0 }, buys5: 40, sells5: 12 }), NOW)), "Up 184% in an hour, down 4.2% in the last 5 minutes. 40 buys and 12 sells in those 5 minutes.");
  assert.equal(callReason(makeCall(coin("A", -20), NOW)), "Down 20% in an hour.");
});

test("a coin is called again only after the recall window, and the first fill is quiet", () => {
  const first = pickCalls([coin("A", 50)], [], NOW);
  assert.equal(first[0].seed, true);
  assert.equal(pickCalls([coin("A", 50)], first, NOW + RECALL_MS - 1).length, 0);
  const again = pickCalls([coin("A", 50)], first, NOW + RECALL_MS);
  assert.equal(again.length, 1);
  assert.equal(again[0].seed, undefined);
  assert.notEqual(again[0].key, first[0].key);
});

test("calls expire after a day and are capped", () => {
  const old = makeCall(coin("OLD", 50), NOW - KEEP_MS);
  assert.deepEqual(addCalls([old], [], NOW), []);
  const many = Array.from({ length: MAX_CALLS + 5 }, (_, i) => makeCall(coin(`C${i}`, 50), NOW));
  assert.equal(addCalls(many, [], NOW).length, MAX_CALLS);
});

test("a call follows its coin: peak, low and a bounded path", () => {
  let calls = [makeCall(coin("A", 50), NOW)];
  const caps = [2_000_000, 500_000, 1_500_000];
  caps.forEach((marketCap, i) => {
    calls = trackCalls(calls, live(coin("A", 50, { marketCap })), NOW + (i + 1) * 60_000);
  });
  assert.equal(calls[0].peakMc, 2_000_000);
  assert.equal(calls[0].peakAt, NOW + 60_000);
  assert.equal(calls[0].lowMc, 500_000);
  assert.equal(calls[0].path.length, 4);
  assert.equal(sinceCall(calls[0], calls[0].token.marketCap), 50);
  for (let i = 4; i < 400; i += 1) calls = trackCalls(calls, live(coin("A", 50, { marketCap: 1_000_000 + i })), NOW + i * 60_000);
  assert.ok(calls[0].path.length <= MAX_PATH);
  assert.equal(calls[0].path[0][0], NOW);
  assert.equal(calls[0].path.at(-1)?.[1], 1_000_399);
});

test("nothing new means the same array, and an unknown market cap doesn't become a low of zero", () => {
  const token = coin("A", 50);
  const calls = [makeCall(token, NOW)];
  assert.equal(trackCalls(calls, live(token), NOW + 60_000), calls);
  assert.equal(trackCalls(calls, live(coin("B", 1)), NOW + 60_000), calls);
  assert.equal(trackCalls(calls, live(coin("A", 50, { marketCap: 0 })), NOW + 60_000)[0].lowMc, 1_000_000);
});

test("saved calls round-trip, the older shape still reads, junk is dropped", () => {
  const calls = [makeCall(coin("A", 50), NOW)];
  assert.deepEqual(readCalls(JSON.stringify(calls), NOW + 1000), calls);
  const old = { id: "solana:A", at: NOW, mcAt: 500_000, token: coin("A", 50) };
  const [read] = readCalls(JSON.stringify([old, null, 4, { id: "x" }]), NOW + 1000);
  assert.equal(read.priceAt, 0.0005);
  assert.equal(read.peakMc, 1_000_000);
  assert.equal(read.lowMc, 500_000);
  assert.deepEqual(readCalls(JSON.stringify([old]), NOW + KEEP_MS), []);
  assert.deepEqual(readCalls("{oops", NOW), []);
  assert.deepEqual(readCalls(null, NOW), []);
});

test("the feed shows one row per coin, filtered and sorted", () => {
  const winner = trackCalls([makeCall(coin("WIN", 20), NOW - 5000)], live(coin("WIN", 20, { marketCap: 3_000_000 })), NOW);
  const calls = [makeCall(coin("DUMP", -40), NOW), makeCall(coin("UP", 40), NOW - 1000), ...winner, makeCall(coin("UP", 30), NOW - RECALL_MS - 1000)];
  const names = (view: Parameters<typeof feedRows>[1]) => feedRows(calls, view).map((row) => row.call.token.symbol);
  assert.deepEqual(names({ filter: "all", sort: "new" }), ["DUMP", "UP", "WIN"]);
  assert.deepEqual(names({ filter: "up", sort: "since" }), ["WIN", "UP"]);
  assert.deepEqual(names({ filter: "down", sort: "new" }), ["DUMP"]);
  assert.equal(feedRows(calls, { filter: "up", sort: "new" })[0].times, 2);
});

test("the summary counts losers too", () => {
  const at = (symbol: string, marketCap: number) => trackCalls([makeCall(coin(symbol, 50), NOW)], live(coin(symbol, 50, { marketCap })), NOW + 1000);
  const summary = summarizeCalls([...at("A", 3_000_000), ...at("B", 500_000), ...at("C", 900_000)]);
  assert.equal(summary.total, 3);
  assert.equal(summary.up, 1);
  assert.ok(Math.abs((summary.median ?? 0) + 10) < 1e-9);
  assert.equal(summary.best?.token.symbol, "A");
  assert.equal(summary.bestPct, 200);
  assert.deepEqual(summarizeCalls([]), { total: 0, up: 0, median: null, best: null, bestPct: null });
});

test("a bad saved view falls back to the default", () => {
  assert.deepEqual(readCallView('{"filter":"down","sort":"peak"}'), { filter: "down", sort: "peak" });
  assert.deepEqual(readCallView('{"filter":"x"}'), { filter: "all", sort: "new" });
  assert.deepEqual(readCallView("nope"), { filter: "all", sort: "new" });
});

test("move labels: no plus sign on a coin that hasn't moved", () => {
  assert.deepEqual([184.4, 4.24, 0.04, 0, -0.04, -12].map(moveLabel), ["+184%", "+4.2%", "0.0%", "0.0%", "0.0%", "-12%"]);
});
