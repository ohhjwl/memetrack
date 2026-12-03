import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classify,
  cleanCoins,
  heatDelta,
  heatOf,
  heatSeries,
  HISTORY_STEP_MS,
  moodOf,
  NARRATIVES,
  narrativeStats,
  pushHistory,
  words,
  type HeatSnapshot,
  type NarrativeCoin,
} from "./narratives-core.ts";

const NOW = Date.parse("2026-12-03T18:00:00Z");

function coin(over: Partial<NarrativeCoin> & { symbol: string }): NarrativeCoin {
  return {
    id: `solana:${over.symbol}`,
    chain: "solana",
    address: over.symbol,
    pair: `${over.symbol}-pair`,
    name: over.symbol,
    price: 0.01,
    change: { m5: 0, h1: 0, h6: 0, h24: 0 },
    volume: 500_000,
    liquidity: 80_000,
    marketCap: 2_000_000,
    url: "",
    dex: "raydium",
    buys24: 100,
    sells24: 100,
    buys5: 10,
    sells5: 10,
    themes: [],
    ...over,
  };
}

test("words splits camelCase, capitals and punctuation", () => {
  assert.deepEqual(words("DogWifHat"), ["dog", "wif", "hat"]);
  assert.deepEqual(words("PEPE_2.0"), ["pepe", "2", "0"]);
  assert.deepEqual(words("$TRUMP"), ["trump"]);
  assert.deepEqual(words("AIXBTAgent"), ["aixbt", "agent"]);
});

test("classify finds themes from name and ticker", () => {
  assert.deepEqual(classify({ name: "dogwifhat", symbol: "WIF" }), ["dogs"]);
  assert.deepEqual(classify({ name: "Popcat (SOL)", symbol: "POPCAT" }), ["cats"]);
  assert.deepEqual(classify({ name: "Pepe", symbol: "PEPE" }), ["frogs"]);
  assert.deepEqual(classify({ name: "Official Trump", symbol: "TRUMP" }), ["politics"]);
  assert.deepEqual(classify({ name: "ai16z", symbol: "AI16Z" }), []);
  assert.deepEqual(classify({ name: "Virtuals AI", symbol: "VIRTUAL" }), ["ai"]);
  assert.deepEqual(classify({ name: "Goat", symbol: "GOATAI" }), ["zoo", "ai"]);
});

test("a coin can sit in several themes", () => {
  assert.deepEqual(classify({ name: "Trump Dog", symbol: "TDOG" }), ["dogs", "politics"]);
  assert.deepEqual(classify({ name: "Moon Cat", symbol: "MCAT" }), ["cats", "space"]);
});

test("prefixes skip their listed exceptions and don't match mid-word", () => {
  assert.deepEqual(classify({ name: "Catalyst", symbol: "CTL" }), []);
  assert.deepEqual(classify({ name: "Hotdog", symbol: "HD" }), []);
  assert.deepEqual(classify({ name: "Bobcat", symbol: "BOB" }), []);
  // "said" contains "ai" but is not the word AI.
  assert.deepEqual(classify({ name: "He said", symbol: "SAID" }), []);
});

test("description only counts when the name says nothing", () => {
  assert.deepEqual(classify({ name: "Bob", symbol: "BOB", description: "The first AI agent on Solana" }), ["ai"]);
  assert.deepEqual(classify({ name: "Doggo", symbol: "DOGGO", description: "AI powered doggo" }), ["dogs"]);
  // Only the start of a long description is read.
  assert.deepEqual(classify({ name: "Bob", symbol: "BOB", description: `${"x ".repeat(100)}trump` }), []);
});

test("every theme has a unique id, a label and search terms", () => {
  const ids = new Set(NARRATIVES.map((item) => item.id));
  assert.equal(ids.size, NARRATIVES.length);
  for (const item of NARRATIVES) {
    assert.ok(item.label && item.emoji && item.search.length > 0, item.id);
    assert.ok(/^[a-z]+$/.test(item.id), item.id);
  }
});

test("cleanCoins drops dust, unthemed and duplicate rows, later rows win", () => {
  const rows = cleanCoins([
    coin({ symbol: "A", themes: ["dogs"], price: 1 }),
    coin({ symbol: "B", themes: ["dogs"], volume: 2_000 }),
    coin({ symbol: "C", themes: ["dogs"], liquidity: 1_000 }),
    coin({ symbol: "D", themes: [] }),
    coin({ symbol: "A", themes: ["ai"], price: 2, image: undefined }),
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].price, 2);
  assert.deepEqual(rows[0].themes.sort(), ["ai", "dogs"]);
});

test("heat is 50 when flat and leans with moves, breadth and flow", () => {
  const flat = { coins: 8, volume: 5_000_000, move: { h1: 0, h6: 0, h24: 0 }, breadth: { h1: 0.5, h24: 0.5 }, flow: { h1: 0.5, h24: 0.5 } };
  assert.equal(heatOf(flat, "h1"), 50);
  const hot = { ...flat, move: { h1: 30, h6: 40, h24: 120 }, breadth: { h1: 0.9, h24: 0.8 }, flow: { h1: 0.7, h24: 0.6 } };
  assert.ok(heatOf(hot, "h1") >= 85);
  assert.ok(heatOf(hot, "h24") >= 80);
  const cold = { ...flat, move: { h1: -20, h6: -30, h24: -60 }, breadth: { h1: 0.1, h24: 0.2 }, flow: { h1: 0.3, h24: 0.4 } };
  assert.ok(heatOf(cold, "h1") <= 20);
  for (const stat of [flat, hot, cold]) {
    for (const window of ["h1", "h24"] as const) {
      const value = heatOf(stat, window);
      assert.ok(value >= 0 && value <= 100);
    }
  }
});

test("a one-coin theme can't top the board on one pump", () => {
  const lone = { coins: 1, volume: 5_000_000, move: { h1: 300, h6: 300, h24: 300 }, breadth: { h1: 1, h24: 1 }, flow: { h1: 1, h24: 1 } };
  const broad = { coins: 10, volume: 5_000_000, move: { h1: 15, h6: 20, h24: 40 }, breadth: { h1: 0.8, h24: 0.7 }, flow: { h1: 0.6, h24: 0.6 } };
  assert.ok(heatOf(lone, "h1") < heatOf(broad, "h1"));
});

test("moodOf bands", () => {
  assert.equal(moodOf(90), "hot");
  assert.equal(moodOf(60), "warming");
  assert.equal(moodOf(50), "steady");
  assert.equal(moodOf(40), "cooling");
  assert.equal(moodOf(10), "cold");
});

test("narrativeStats ranks themes and fills the numbers", () => {
  const rows = [
    ...["D1", "D2", "D3", "D4", "D5"].map((symbol) =>
      coin({ symbol, themes: ["dogs"], change: { m5: 1, h1: 20, h6: 30, h24: 60 }, buys5: 30, sells5: 10, created: NOW - 3600_000 }),
    ),
    ...["A1", "A2", "A3", "A4", "A5"].map((symbol) => coin({ symbol, themes: ["ai"], change: { m5: -1, h1: -15, h6: -20, h24: -40 }, buys5: 5, sells5: 20 })),
    coin({ symbol: "TD", themes: ["dogs", "politics"], change: { m5: 0, h1: 5, h6: 5, h24: 5 }, volume: 1_000_000 }),
  ];
  const stats = narrativeStats(rows, "h1", NOW);
  assert.deepEqual(
    stats.map((item) => item.id),
    ["dogs", "politics", "ai"],
  );
  const dogs = stats[0];
  assert.equal(dogs.coins, 6);
  assert.equal(dogs.fresh, 5);
  assert.equal(dogs.volume, 3_500_000);
  assert.equal(dogs.mood, "hot");
  assert.ok(dogs.accelerating);
  assert.equal(dogs.top[0].symbol, "TD");
  assert.ok(Math.abs(dogs.share - 3_500_000 / 6_000_000) < 1e-9);
  const ai = stats.find((item) => item.id === "ai")!;
  assert.ok(ai.heat < 30);
  assert.equal(ai.accelerating, false);
  // Weighted move stays inside the cap even with a silly pump.
  const silly = narrativeStats([coin({ symbol: "X", themes: ["cats"], change: { m5: 0, h1: 50_000, h6: 0, h24: 0 } })], "h1", NOW);
  assert.equal(silly[0].move.h1, 400);
});

test("pushHistory keeps one point per step plus a live one, and drops old points", () => {
  const snap = (minutes: number, heat = minutes): HeatSnapshot => ({ at: NOW + minutes * 60_000, heat: { dogs: heat } });
  let history: HeatSnapshot[] = [];
  history = pushHistory(history, snap(0));
  history = pushHistory(history, snap(1));
  assert.deepEqual(history.map((item) => item.at), [snap(0).at, snap(1).at]);
  history = pushHistory(history, snap(2));
  assert.deepEqual(history.map((item) => item.at), [snap(0).at, snap(2).at]);
  history = pushHistory(history, snap(11));
  // 2 was still live (under a step after 0), so 11 replaces it.
  assert.deepEqual(history.map((item) => item.at), [snap(0).at, snap(11).at]);
  history = pushHistory(history, snap(12));
  assert.deepEqual(history.map((item) => item.at), [snap(0).at, snap(11).at, snap(12).at]);
  assert.ok(HISTORY_STEP_MS === 10 * 60_000);
  // Seven hours on, everything but the new point is gone.
  history = pushHistory(history, snap(7 * 60));
  assert.deepEqual(history.map((item) => item.at), [snap(7 * 60).at]);
  // Junk from storage is ignored.
  assert.equal(pushHistory([null as unknown as HeatSnapshot, { at: "x" } as unknown as HeatSnapshot], snap(0)).length, 1);
});

test("heatSeries and heatDelta", () => {
  const history: HeatSnapshot[] = [
    { at: NOW - 60 * 60_000, heat: { dogs: 40 } },
    { at: NOW - 40 * 60_000, heat: { dogs: 45, ai: 60 } },
    { at: NOW - 5 * 60_000, heat: { dogs: 70 } },
  ];
  assert.deepEqual(heatSeries(history, "dogs"), [40, 45, 70]);
  assert.deepEqual(heatSeries(history, "ai"), [60]);
  assert.equal(heatDelta(history, "dogs", 72, NOW), 27);
  assert.equal(heatDelta(history, "ai", 50, NOW), -10);
  assert.equal(heatDelta(history, "cats", 50, NOW), null);
});
