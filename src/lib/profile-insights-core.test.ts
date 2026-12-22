import { test } from "node:test";
import assert from "node:assert/strict";
import { closedBook, dayBreakdown, openBook, tradeFlow } from "./profile-insights-core.ts";
import type { ProfilePosition, ProfileTrade } from "./platform-profile-core.ts";

const position = (patch: Partial<ProfilePosition>): ProfilePosition => ({ symbol: "A", chain: "solana", address: null, value: 0, pnl: null, ret: null, openedAt: null, ...patch });
const trade = (patch: Partial<ProfileTrade>): ProfileTrade => ({ id: "1", time: 0, side: "buy", symbol: "A", chain: "solana", address: null, usd: 0, marketCap: null, pnl: null, ...patch });

test("days: averages skip quiet days, runs pass over them, weeks start on Monday", () => {
  // 2026-12-18 is a Friday.
  const view = dayBreakdown([
    { day: "2026-12-18", pnl: 100 },
    { day: "2026-12-19", pnl: 0 },
    { day: "2026-12-20", pnl: 300 },
    { day: "2026-12-21", pnl: -100 },
    { day: "2026-12-22", pnl: -50 },
  ])!;
  assert.equal(view.active, 4);
  assert.equal(view.avg, 62.5);
  assert.equal(view.median, 25);
  assert.equal(view.greenRun, 2);
  assert.equal(view.redRun, 2);
  assert.equal(view.profitFactor, 400 / 150);
  assert.equal(view.bestShare, 0.75);
  assert.equal(view.drawdown, 150);
  assert.deepEqual(view.weeks.map((row) => [row.from, row.to, row.pnl]), [
    ["2026-12-21", "2026-12-22", -150],
    ["2026-12-18", "2026-12-20", 400],
  ]);
  assert.deepEqual([view.weekdays[4].avg, view.weekdays[5].days, view.weekdays[0].avg], [100, 0, -100]);
  assert.equal(dayBreakdown([{ day: "2026-12-18", pnl: 1 }]), null);
});

test("open positions: concentration, sides and ranges", () => {
  const now = Date.parse("2026-12-22T00:00:00Z");
  const view = openBook(
    [
      position({ symbol: "A", value: 600, ret: 8, openedAt: now - 60_000 }),
      position({ symbol: "B", value: 300, ret: -0.4, openedAt: now - 2 * 3_600_000 }),
      position({ symbol: "C", value: 100, ret: 0.5 }),
      position({ symbol: "D", value: 0, ret: -1, dead: true }),
    ],
    now,
  )!;
  assert.equal(view.top1, 0.6);
  assert.equal(view.top3, 1);
  assert.deepEqual([view.up, view.down, view.dead], [2, 2, 1]);
  assert.deepEqual([view.best?.symbol, view.worst?.symbol], ["A", "D"]);
  assert.deepEqual(view.returns.map((row) => row.count), [1, 1, 0, 1, 0, 1]);
  assert.deepEqual(view.ages.map((row) => row.count), [1, 0, 1, 0, 0, 0]);
  assert.equal(openBook([position({ value: 5 })], now), null);
});

test("closed positions: averages and hold-time groups", () => {
  const rows = [100, 50, 30, -20, -60].map((pnl, i) => position({ pnl, ret: pnl / 100, invested: 100, holdMin: i < 3 ? 2 : 60 }));
  const view = closedBook(rows)!;
  assert.equal(view.avgWin, 60);
  assert.equal(view.avgLoss, -40);
  assert.equal(view.profitFactor, 2.25);
  assert.equal(view.expectancy, 20);
  assert.equal(view.top3Share, 1);
  assert.deepEqual([view.winHold, view.lossHold], [2, 60]);
  assert.deepEqual(view.holds.map((row) => [row.label, row.count, row.pnl, row.wins]), [
    ["Under 5 min", 3, 180, 3],
    ["30 min – 4 h", 2, -80, 0],
  ]);
  assert.equal(closedBook(rows.slice(1)), null);
});

test("latest trades: both sides, size and market-cap ranges", () => {
  const view = tradeFlow([
    trade({ usd: 100, time: 60_000, marketCap: 10_000 }),
    trade({ usd: 300, time: 0, side: "sell", symbol: "B", marketCap: 25_000 }),
  ])!;
  assert.deepEqual([view.buyUsd, view.sellUsd, view.avgUsd, view.coins, view.span], [100, 300, 200, 2, 60_000]);
  assert.equal(view.biggest.symbol, "B");
  assert.deepEqual(view.caps.map((row) => row.count), [1, 1, 0, 0, 0]);
  assert.equal(tradeFlow([]), null);
});
