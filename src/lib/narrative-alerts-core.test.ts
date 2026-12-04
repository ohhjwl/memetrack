import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanNarrativeAlertRule,
  heatState,
  narrativeAlertText,
  narrativePath,
  pickNarrativeAlerts,
  readHeatState,
  SNAPSHOT_MAX_AGE_MS,
  type HeatState,
  type NarrativeAlertRule,
} from "./narrative-alerts-core.ts";
import type { NarrativeCoin, NarrativeStat } from "./narratives-core.ts";

const NOW = Date.parse("2026-12-04T06:00:00Z");

function coin(symbol: string, h1: number): NarrativeCoin {
  return {
    id: `solana:${symbol}`,
    chain: "solana",
    address: symbol,
    pair: `${symbol}-pair`,
    symbol,
    name: symbol,
    price: 0.01,
    change: { m5: 0, h1, h6: 0, h24: h1 },
    volume: 100_000,
    liquidity: 50_000,
    marketCap: 1_000_000,
    url: "",
    dex: "raydium",
    buys24: 10,
    sells24: 10,
    buys5: 3,
    sells5: 1,
    themes: ["dogs"],
  } as NarrativeCoin;
}

function stat(id: string, heat: number, over: Partial<NarrativeStat> = {}): NarrativeStat {
  return {
    id,
    label: id === "dogs" ? "Dogs" : id,
    emoji: id === "dogs" ? "🐕" : "•",
    coins: 8,
    fresh: 0,
    volume: 2_000_000,
    marketCap: 9_000_000,
    share: 0.2,
    move: { h1: 9.4, h6: 12, h24: 30 },
    breadth: { h1: 0.75, h24: 0.6 },
    flow: { h1: 0.68, h24: 0.55 },
    heat,
    mood: "hot",
    accelerating: true,
    top: [coin("BONK", 12.3), coin("WIF", 8.1), coin("DUD", -4), coin("POPDOG", 22)],
    ...over,
  };
}

const ON: NarrativeAlertRule = { on: true, heat: 70, window: "h1", themes: [] };
const prev = (h1: Record<string, number>, h24: Record<string, number> = {}): HeatState => ({
  at: NOW - 60_000,
  h1,
  h24,
});

test("cleanNarrativeAlertRule keeps known values and drops the rest", () => {
  assert.deepEqual(
    cleanNarrativeAlertRule({
      on: true,
      heat: 65,
      window: "h24",
      themes: ["dogs", "nope", "ai", "dogs"],
    }),
    {
      on: true,
      heat: 65,
      window: "h24",
      themes: ["dogs", "ai"],
    },
  );
  assert.deepEqual(cleanNarrativeAlertRule({ on: "yes", heat: 42, window: "m5", themes: "garbage" }), { on: false, heat: 70, window: "h1", themes: [] });
  // jsonb can arrive as a string from some drivers.
  assert.deepEqual(cleanNarrativeAlertRule({ themes: '["cats"]' }).themes, ["cats"]);
});

test("a theme alerts when it crosses the user's heat", () => {
  const picks = pickNarrativeAlerts([stat("dogs", 74), stat("cats", 72), stat("ai", 66)], prev({ dogs: 63, cats: 71, ai: 50 }), ON);
  // cats was already above 70, ai is not there yet.
  assert.deepEqual(
    picks.map((item) => item.id),
    ["dogs"],
  );
});

test("first sight, unknown themes and off rules announce nothing", () => {
  assert.equal(pickNarrativeAlerts([stat("dogs", 80)], null, ON).length, 0);
  assert.equal(pickNarrativeAlerts([stat("dogs", 80)], prev({}), ON).length, 0);
  assert.equal(pickNarrativeAlerts([stat("dogs", 80)], prev({ dogs: 50 }), { ...ON, on: false }).length, 0);
});

test("theme filter, coin floor, falling move and cooldown hold an alert back", () => {
  const before = prev({ dogs: 50, ai: 50 });
  assert.deepEqual(
    pickNarrativeAlerts([stat("dogs", 75), stat("ai", 75)], before, { ...ON, themes: ["ai"] }).map((item) => item.id),
    ["ai"],
  );
  assert.equal(pickNarrativeAlerts([stat("dogs", 75, { coins: 2 })], before, ON).length, 0);
  assert.equal(pickNarrativeAlerts([stat("dogs", 75, { move: { h1: -1, h6: 0, h24: 0 } })], before, ON).length, 0);
  assert.equal(pickNarrativeAlerts([stat("dogs", 75)], before, ON, new Set(["dogs:h1"])).length, 0);
  // A cooldown on the other window doesn't block this one.
  assert.equal(pickNarrativeAlerts([stat("dogs", 75)], before, ON, new Set(["dogs:h24"])).length, 1);
});

test("the 24h window compares against the 24h snapshot", () => {
  const rule = { ...ON, window: "h24" as const, heat: 60 };
  assert.equal(pickNarrativeAlerts([stat("dogs", 61)], prev({ dogs: 10 }, { dogs: 61 }), rule).length, 0);
  assert.equal(pickNarrativeAlerts([stat("dogs", 61)], prev({ dogs: 99 }, { dogs: 55 }), rule).length, 1);
});

test("at most three per run, hottest first", () => {
  const ids = ["dogs", "cats", "frogs", "ai", "space"];
  const stats = ids.map((id, index) => stat(id, 71 + index));
  const picks = pickNarrativeAlerts(stats, prev(Object.fromEntries(ids.map((id) => [id, 50]))), ON);
  assert.deepEqual(
    picks.map((item) => item.id),
    ["space", "ai", "frogs"],
  );
});

test("heat state round-trips and goes stale", () => {
  const state = heatState(NOW, { h1: [stat("dogs", 74)], h24: [stat("dogs", 61)] });
  assert.deepEqual(readHeatState(JSON.stringify(state), NOW + 60_000), state);
  assert.equal(readHeatState(JSON.stringify(state), NOW + SNAPSHOT_MAX_AGE_MS + 1), null);
  assert.equal(readHeatState("{oops", NOW), null);
  assert.equal(readHeatState(null, NOW), null);
  assert.deepEqual(readHeatState(JSON.stringify({ at: NOW, h1: { dogs: "hot", cats: 40 } }), NOW)?.h1, { cats: 40 });
});

test("alert text names the move, breadth and leading coins", () => {
  const text = narrativeAlertText(stat("dogs", 74), "h1", 63);
  assert.equal(text.title, "🐕 Dogs is heating up: heat 74 (from 63)");
  assert.equal(text.body, "+9.4% avg in 1h · 6 of 8 coins up · 68% buys · Leading: POPDOG +22.0%, BONK +12.3%, WIF +8.1%");
  assert.equal(narrativePath("dogs"), "/app?narrative=dogs");
});
