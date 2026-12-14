import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanWatchRule,
  defaultWatchRule,
  describeWatchRule,
  ruleActive,
  volumeAlertText,
  volumeRatio,
  watchHits,
  type WatchQuote,
} from "./watch-alerts-core.ts";

const ID = "solana:So11111111111111111111111111111111111111112";
const NOW = Date.parse("2026-12-07T15:00:00Z");

function quote(over: Partial<WatchQuote> = {}): WatchQuote {
  return {
    id: ID,
    symbol: "MEME",
    price: 0.01,
    marketCap: 2_000_000,
    change: { m5: 0, h1: 0, h6: 0, h24: 0 },
    volume: { m5: 1_000, h1: 10_000, h24: 240_000 },
    ...over,
  };
}

test("cleanWatchRule refuses bad ids and clamps numbers", () => {
  assert.equal(cleanWatchRule({ tokenId: "nope" }), null);
  assert.equal(cleanWatchRule(null), null);
  const rule = cleanWatchRule({ tokenId: ID, symbol: " MEME ", movePct: 0, volMult: 999, volMin: -5, moveWindow: "x", volWindow: "m5", moveOn: true, volOn: "yes" });
  assert.ok(rule);
  assert.equal(rule.symbol, "MEME");
  assert.equal(rule.movePct, 1);
  assert.equal(rule.volMult, 50);
  assert.equal(rule.volMin, 0);
  assert.equal(rule.moveWindow, "h1");
  assert.equal(rule.volWindow, "m5");
  assert.equal(rule.volOn, false, "only a real true turns it on");
});

test("cleanWatchRule reads db rows (snake case)", () => {
  const rule = cleanWatchRule({ token_id: ID, symbol: "M", move_on: false, move_pct: "25", move_window: "h24", vol_on: true, vol_mult: "5", vol_window: "m5", vol_min: "1000", muted: true });
  assert.deepEqual(rule, { tokenId: ID, symbol: "M", moveOn: false, movePct: 25, moveWindow: "h24", volOn: true, volMult: 5, volWindow: "m5", volMin: 1000, muted: true });
});

test("volumeRatio compares the window with the rest of the day's pace", () => {
  // 1h = 10k; the other 23h did 230k, i.e. 10k an hour -> 1x.
  assert.equal(Math.round(volumeRatio(quote(), "h1")!.ratio * 100) / 100, 1);
  const hot = volumeRatio(quote({ volume: { m5: 0, h1: 60_000, h24: 290_000 } }), "h1")!;
  assert.equal(Math.round(hot.ratio), 6);
  assert.equal(volumeRatio(quote({ volume: { m5: 500, h1: 500, h24: 500 } }), "h1"), null, "no history = no spike");
});

test("watchHits fires a move past the coin's own %", () => {
  const rule = { ...defaultWatchRule(ID, "MEME"), volOn: false, movePct: 20, moveWindow: "h1" as const };
  assert.deepEqual(watchHits(rule, quote({ change: { m5: 0, h1: 19, h6: 0, h24: 0 } }), NOW), []);
  const hits = watchHits(rule, quote({ change: { m5: 0, h1: -22, h6: 0, h24: 0 } }), NOW);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].kind, "move");
  assert.match(hits[0].key, new RegExp(`^move:${ID}:h1:d:\\d+$`));
});

test("watchHits fires a volume spike only above the min size", () => {
  const rule = { ...defaultWatchRule(ID, "MEME"), moveOn: false, volMult: 3, volMin: 50_000, volWindow: "h1" as const };
  const spiky = quote({ volume: { m5: 0, h1: 40_000, h24: 155_000 } }); // 40k vs 5k/h = 8x but under $50k
  assert.deepEqual(watchHits(rule, spiky, NOW), []);
  const big = quote({ volume: { m5: 0, h1: 80_000, h24: 195_000 } }); // 80k vs 5k/h = 16x
  const hits = watchHits(rule, big, NOW);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].kind, "vol");
  // Same cooldown bucket a minute later, new one three hours later.
  assert.equal(watchHits(rule, big, NOW + 60_000)[0].key, hits[0].key);
  assert.notEqual(watchHits(rule, big, NOW + 3 * 60 * 60_000)[0].key, hits[0].key);
});

test("muted rules send nothing", () => {
  const rule = { ...defaultWatchRule(ID, "MEME"), muted: true, movePct: 1 };
  assert.deepEqual(watchHits(rule, quote({ change: { m5: 50, h1: 50, h6: 50, h24: 50 } }), NOW), []);
  assert.equal(ruleActive(rule), false);
  assert.equal(describeWatchRule(rule), "Muted");
});

test("texts", () => {
  const rule = defaultWatchRule(ID, "MEME");
  assert.equal(describeWatchRule(rule), "±15% in 1h · 3x volume (1h)");
  const text = volumeAlertText("MEME", { kind: "vol", key: "k", ratio: 6.25, vol: 62_500, window: "h1" }, { change: { m5: 0, h1: 12.3, h6: 0, h24: 0 }, marketCap: 1_500_000 });
  assert.equal(text.title, "MEME volume spike: 6.3x normal");
  assert.equal(text.body, "$62.5K traded in the last 1 hour · price +12.3% · MC $1.50M");
});
