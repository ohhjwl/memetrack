import { test } from "node:test";
import assert from "node:assert/strict";
import { compareCards, runningTotal, sharedCoins, tradingHabits } from "./trader-compare-core.ts";

const card = (over = {}) => ({ pnl: 0, returnPct: 0, equity: 10_000, winRate: null, sells: 0, trades: 0, bestTrade: 0, worstTrade: 0, volume: 0, followers: 0, open: [], coins: [], ...over });

test("the better side is ahead, and missing results are not ranked", () => {
  const rows = compareCards(card({ pnl: 50, sells: 2, winRate: 40, worstTrade: -10 }), card({ pnl: -5, sells: 3, winRate: 60, worstTrade: -90 }));
  const by = (label: string) => rows.find((row) => row.label === label)!;
  assert.equal(by("All-time P&L").ahead, "a");
  assert.equal(by("Win rate").ahead, "b");
  assert.equal(by("Worst trade").ahead, "a", "the smaller loss wins");
  assert.equal(by("Trades").ahead, null);
  const none = compareCards(card(), card({ sells: 1, bestTrade: 5 })).find((row) => row.label === "Best trade")!;
  assert.deepEqual([none.a, none.ahead], [null, null]);
});

test("shared coins and running totals", () => {
  const coin = (address: string, realized: number) => ({ symbol: address, chain: "solana", address, realized });
  const shared = sharedCoins({ coins: [coin("x", 5), coin("y", 1)] as never }, { coins: [coin("y", -9), coin("z", 1)] as never });
  assert.deepEqual(shared.map((row) => [row.symbol, row.a, row.b]), [["y", 1, -9]]);
  assert.deepEqual(runningTotal([1, -2, 4]), [1, -1, 3]);
});

test("habits: hours, sizes and hold time", () => {
  const t0 = Date.UTC(2026, 0, 1, 4);
  const trade = (side: "buy" | "sell", address: string, min: number, usd: number) => ({ id: `${address}${min}`, side, symbol: address, chain: "solana", address, usd, pnl: 0, time: t0 + min * 60_000 });
  const rows = ["a", "b", "c"].flatMap((id, i) => [trade("buy", id, i, 100 * (i + 1)), trade("sell", id, i + 10 * (i + 1), 50)]);
  const habits = tradingHabits(rows as never, (time) => new Date(time).getUTCHours())!;
  assert.equal(habits.avgBuy, 200);
  assert.equal(habits.biggestBuy, 300);
  assert.equal(habits.hold, 20);
  assert.equal(habits.hours[1].trades, 6);
  assert.equal(tradingHabits(rows.slice(0, 2) as never), null);
});
