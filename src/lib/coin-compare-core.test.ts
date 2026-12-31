import { test } from "node:test";
import assert from "node:assert/strict";
import type { Token } from "@/lib/market";
import type { Safety } from "@/lib/safety";
import { addPick, ageText, bestOf, compareGroups, compareLink, gridTimes, headlines, isComparable, needsLog, parsePicks, picksFromLink, relativeLine, removePick, SPANS, type CoinFacts, type Picked } from "./coin-compare-core.ts";

const A = `solana:${"A".repeat(43)}`;
const B = `solana:${"B".repeat(43)}`;
const C = `base:0x${"c".repeat(40)}`;
const D = `solana:${"D".repeat(43)}`;
const NOW = 1_800_000_000_000;

function facts(id: string, token: Partial<Token> = {}, score: number | null = 80, over: Partial<CoinFacts> = {}): CoinFacts {
  const safety: Safety = { score, grade: "Safe", parts: [], flags: [] };
  return {
    token: { id, chain: id.split(":")[0], address: id.split(":")[1], pair: "", symbol: "X", name: "X", price: 1, change: { m5: 0, h1: 1, h6: 2, h24: 3 }, volume: 1000, liquidity: 50_000, marketCap: 1e6, url: "", dex: "raydium", buys24: 60, sells24: 40, buys5: 0, sells5: 0, ...token },
    safety, rug: null, check: null, board: null, pending: { rug: false, check: false, board: false }, ...over,
  };
}
const candle = (time: number, open: number, close = open) => ({ time, open, high: Math.max(open, close), low: Math.min(open, close), close, volume: 1 });

test("picks: three places, the oldest makes room, colours stay with their coin", () => {
  let list: Picked[] = [];
  for (const id of [A, B, C]) list = addPick(list, id).list;
  assert.deepEqual(list.map((row) => row.hue), [0, 1, 2]);
  assert.equal(addPick(list, A).list.length, 3);
  const swapped = addPick(list, D);
  assert.equal(swapped.dropped, A);
  assert.deepEqual(swapped.list, [{ id: B, hue: 1 }, { id: C, hue: 2 }, { id: D, hue: 0 }]);
  assert.deepEqual(removePick(list, B), [{ id: A, hue: 0 }, { id: C, hue: 2 }]);
});

test("only real coins on the desk's chains; addresses on EVM chains match in any case", () => {
  assert.equal(isComparable("paper:mtabc"), false);
  assert.equal(isComparable("base:nope"), false);
  assert.equal(isComparable("__proto__:x"), false);
  assert.equal(addPick([{ id: C, hue: 0 }], C.replace("c".repeat(40), "C".repeat(40))).list.length, 1);
});

test("saved picks and links survive junk and round-trip", () => {
  assert.deepEqual(parsePicks("{oops"), []);
  assert.deepEqual(parsePicks('[null,1,{"id":5}]'), []);
  const list = [{ id: B, hue: 2 }, { id: A, hue: 0 }];
  assert.deepEqual(parsePicks(JSON.stringify(list)), list);
  assert.deepEqual(parsePicks(JSON.stringify([{ id: A, hue: 1 }, { id: B, hue: 1 }])).map((row) => row.hue), [0, 1]);
  const link = new URL(compareLink("https://x.test", [A, C]));
  assert.deepEqual(picksFromLink(link.searchParams.get("coins")).map((row) => row.id), [A, C]);
  assert.equal(picksFromLink([A, B, C, D].join(",")).length, 3);
});

test("a winner needs two known values that read differently", () => {
  const cell = (text: string) => ({ text });
  assert.equal(bestOf([5, null], [cell("5"), cell("—")], "high"), null);
  assert.equal(bestOf([5.01, 5.02], [cell("5"), cell("5")], "high"), null);
  assert.equal(bestOf([5, 9, 7], [cell("5"), cell("9"), cell("7")], "low"), 0);
});

test("table marks who is ahead, and never on price moves or size", () => {
  const groups = compareGroups([facts(A, { volume: 9000 }, 40), facts(B, { liquidity: 90_000, marketCap: 5e6 }, 90)], "h24", NOW);
  const row = (id: string) => groups.flatMap((group) => group.rows).find((item) => item.id === id)!;
  assert.equal(row("score").best, 1);
  assert.equal(row("volume").best, 0);
  assert.equal(row("change").best, null);
  assert.equal(row("cap").best, null);
  assert.equal(row("top10").cells[0].text, "—");
  assert.deepEqual(headlines(groups).map((item) => item.best), [1, null, 0, 1]);
});

test("missing data reads as a dash, loading data as pending, never as zero", () => {
  const groups = compareGroups([facts(A, {}, null, { pending: { rug: true, check: true, board: true } }), facts(B)], "h1", NOW);
  const row = (id: string) => groups.flatMap((group) => group.rows).find((item) => item.id === id)!;
  assert.deepEqual(row("score").cells[0], { text: "—", pending: true });
  assert.equal(row("flags").cells[0].text, "—");
  assert.equal(row("volume").cells[1].text, "—");
  assert.equal(headlines(groups)[0].pending, true);
});

test("age", () => {
  assert.equal(ageText(undefined, NOW), "—");
  assert.equal(ageText(NOW - 20 * 60_000, NOW), "20m");
  assert.equal(ageText(NOW - 5 * 3_600_000, NOW), "5h");
  assert.equal(ageText(NOW - 72 * 3_600_000, NOW), "3d");
});

test("the grid covers the span and ends now", () => {
  const times = gridTimes(SPANS[0], 7230);
  assert.equal(times[0], 3600);
  assert.equal(times.at(-1), 7230);
  assert.equal(new Set(times).size, times.length);
  assert.equal(gridTimes(SPANS[0], 7200).at(-1), 7200);
});

test("lines start at 1, carry the price over gaps and end on the live price", () => {
  const line = relativeLine([candle(0, 1, 2), candle(180, 3, 4)], [60, 120, 180, 240, 300], 60, 6);
  assert.deepEqual(line, { ratios: [1, 1, 1, 2, 3], startsAt: null });
});

test("a coin younger than the span starts late, from its own first price", () => {
  const line = relativeLine([candle(120, 5, 10)], [60, 120, 180], 60, 10);
  assert.deepEqual(line, { ratios: [null, 1, 2], startsAt: 120 });
  assert.deepEqual(relativeLine([], [60, 120], 60, 3).ratios, [null, null]);
});

test("log axis only for wide spreads", () => {
  const line = (...ratios: number[]) => ({ ratios, startsAt: null });
  assert.equal(needsLog([line(1, 1.5), line(1, 0.7)]), false);
  assert.equal(needsLog([line(1, 20), line(1, 0.7)]), true);
  assert.equal(needsLog([]), false);
});
