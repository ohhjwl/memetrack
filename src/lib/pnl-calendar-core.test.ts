import { test } from "node:test";
import assert from "node:assert/strict";
import { dayKey, daysInMonth, groupByDay, intensity, keyOf, monthWeeks, paperClosed, periodStats, walletClosed, weekdayLabels } from "./pnl-calendar-core.ts";

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m, d, h).getTime();

test("paper sells become closed trades, buys are ignored", () => {
  const rows = paperClosed([
    { id: "1", time: at(2026, 11, 1), side: "buy", tokenId: "sol:a", symbol: "A", usd: 100, pnl: 0 },
    { id: "2", time: at(2026, 11, 2), side: "sell", tokenId: "sol:a", symbol: "A", usd: 150, pnl: 50 },
    { id: "3", time: at(2026, 11, 2), side: "sell", tokenId: "sol:b", symbol: "B", usd: 80, pnl: -20 },
  ]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((row) => row.pnl), [50, -20]);
  assert.ok(rows.every((row) => row.source === "paper"));
});

test("wallet sells are priced against the running average cost", () => {
  const base = { wallet: "W", tokenId: "sol:a", symbol: "A" };
  const rows = walletClosed([
    // newest first on purpose: the function sorts
    { ...base, id: "s1", time: at(2026, 11, 3), side: "sell", price: 2, usd: 100 }, // 50 units at 2
    { ...base, id: "b2", time: at(2026, 11, 2), side: "buy", price: 1.5, usd: 75 }, // 50 units
    { ...base, id: "b1", time: at(2026, 11, 1), side: "buy", price: 1, usd: 50 }, // 50 units
  ]);
  assert.equal(rows.length, 1);
  // avg = 125 / 100 = 1.25; 50 units sold at 2 → 100 - 62.5
  assert.equal(rows[0].pnl, 37.5);
  assert.equal(rows[0].source, "wallet");
});

test("wallet sells with no known buy are skipped, oversells only count the matched part", () => {
  const base = { wallet: "W", symbol: "A" };
  const rows = walletClosed([
    { ...base, id: "x", tokenId: "sol:x", time: at(2026, 11, 1), side: "sell", price: 1, usd: 10 },
    { ...base, id: "b", tokenId: "sol:a", time: at(2026, 11, 1), side: "buy", price: 1, usd: 10 },
    { ...base, id: "s", tokenId: "sol:a", time: at(2026, 11, 2), side: "sell", price: 2, usd: 40 }, // 20 units, 10 known
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].usd, 20);
  assert.equal(rows[0].pnl, 10);
});

test("separate wallets keep separate cost", () => {
  const rows = walletClosed([
    { id: "b1", wallet: "W1", tokenId: "t", symbol: "T", time: 1, side: "buy", price: 1, usd: 10 },
    { id: "b2", wallet: "W2", tokenId: "t", symbol: "T", time: 2, side: "buy", price: 4, usd: 40 },
    { id: "s1", wallet: "W1", tokenId: "t", symbol: "T", time: 3, side: "sell", price: 2, usd: 20 },
  ]);
  assert.equal(rows[0].pnl, 10);
});

test("days group by local date and sum wins/losses", () => {
  const days = groupByDay([
    ...paperClosed([
      { id: "1", time: at(2026, 11, 2, 9), side: "sell", tokenId: "a", symbol: "A", usd: 10, pnl: 5 },
      { id: "2", time: at(2026, 11, 2, 18), side: "sell", tokenId: "b", symbol: "B", usd: 10, pnl: -2 },
      { id: "3", time: at(2026, 11, 3), side: "sell", tokenId: "b", symbol: "B", usd: 10, pnl: -4 },
    ]),
  ]);
  const day = days.get(keyOf(2026, 11, 2));
  assert.ok(day);
  assert.equal(day.pnl, 3);
  assert.equal(day.wins, 1);
  assert.equal(day.losses, 1);
  assert.equal(day.items[0].id, "p:2", "newest first");
  assert.equal(dayKey(at(2026, 0, 5)), "2026-01-05");
});

test("month weeks start on Sunday or Monday", () => {
  // 1 Dec 2026 is a Tuesday
  const sun = monthWeeks(2026, 11, 0);
  assert.deepEqual(sun[0], [null, null, 1, 2, 3, 4, 5]);
  const mon = monthWeeks(2026, 11, 1);
  assert.deepEqual(mon[0], [null, 1, 2, 3, 4, 5, 6]);
  assert.ok(mon.every((week) => week.length === 7));
  assert.equal(mon.flat().filter(Boolean).length, 31);
  assert.deepEqual(weekdayLabels(1).slice(0, 2), ["Mon", "Tue"]);
});

test("period stats: win rate, best/worst day, green streak", () => {
  const trades = paperClosed([
    { id: "1", time: at(2026, 11, 1), side: "sell", tokenId: "a", symbol: "A", usd: 100, pnl: 20 },
    { id: "2", time: at(2026, 11, 2), side: "sell", tokenId: "a", symbol: "A", usd: 100, pnl: 30 },
    { id: "3", time: at(2026, 11, 4), side: "sell", tokenId: "a", symbol: "A", usd: 100, pnl: 5 },
    { id: "4", time: at(2026, 11, 5), side: "sell", tokenId: "a", symbol: "A", usd: 100, pnl: -40 },
    { id: "5", time: at(2026, 10, 30), side: "sell", tokenId: "a", symbol: "A", usd: 100, pnl: 999 },
  ]);
  const stats = periodStats(daysInMonth(groupByDay(trades), 2026, 11));
  assert.equal(stats.pnl, 15);
  assert.equal(stats.trades, 4);
  assert.equal(stats.winRate, 75);
  assert.equal(stats.greenDays, 3);
  assert.equal(stats.redDays, 1);
  assert.equal(stats.best?.pnl, 30);
  assert.equal(stats.worst?.pnl, -40);
  assert.equal(stats.greenStreak, 3, "a day with no trades doesn't break a streak");
  assert.equal(stats.avgDay, 15 / 4);
  assert.equal(periodStats([]).winRate, null);
});

test("intensity is bounded and zero-safe", () => {
  assert.equal(intensity(0, 100), 0);
  assert.equal(intensity(50, 0), 0);
  assert.equal(intensity(-100, 100), 1);
  assert.equal(intensity(400, 100), 1);
  assert.equal(intensity(25, 100), 0.5);
});
