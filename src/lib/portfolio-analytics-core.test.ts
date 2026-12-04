import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze, holdLabel, paperTrades, rangeStart, walletFees, walletTrades } from "./portfolio-analytics-core.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 11, 1, 12);

const paper = (id: string, side: "buy" | "sell", time: number, qty: number, usd: number, pnl = 0, tokenId = "sol:a") => ({
  id,
  side,
  time,
  tokenId,
  symbol: tokenId.slice(4).toUpperCase(),
  price: usd / qty,
  usd,
  qty,
  pnl,
});

test("paper sells use the book's P&L and FIFO hold time", () => {
  const rows = paperTrades([
    // newest first on purpose: the function sorts
    paper("s2", "sell", T0 + 3 * HOUR, 50, 40, -10),
    paper("s1", "sell", T0 + 2 * HOUR, 100, 150, 50),
    paper("b2", "buy", T0 + HOUR, 50, 50),
    paper("b1", "buy", T0, 100, 100),
  ]);
  assert.equal(rows.length, 2);
  const [first, second] = rows;
  assert.equal(first.pnl, 50);
  assert.equal(first.cost, 100);
  assert.equal(first.pct, 50);
  // first sell eats the whole first buy: held 2 h
  assert.equal(first.holdMs, 2 * HOUR);
  // second sell eats the second buy: held 2 h too
  assert.equal(second.holdMs, 2 * HOUR);
  assert.equal(second.source, "paper");
});

test("a sell that spans two buys gets a size-weighted hold", () => {
  const rows = paperTrades([
    paper("b1", "buy", T0, 100, 100),
    paper("b2", "buy", T0 + 2 * HOUR, 100, 100),
    paper("s1", "sell", T0 + 4 * HOUR, 200, 300, 100),
  ]);
  // half held 4 h, half held 2 h → 3 h
  assert.equal(rows[0].holdMs, 3 * HOUR);
});

test("a paper sell with no known buy has no hold time but still counts", () => {
  const rows = paperTrades([paper("s1", "sell", T0, 10, 20, 5)]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].holdMs, null);
  assert.equal(rows[0].openedAt, null);
});

const wallet = (id: string, side: "buy" | "sell", time: number, price: number, usd: number, extra: Record<string, unknown> = {}) => ({
  id,
  side,
  time,
  wallet: "W",
  tokenId: "sol:a",
  symbol: "A",
  price,
  usd,
  signature: `sig-${id}`,
  ...extra,
});

test("wallet trades match the calendar's average cost and skip unknown buys", () => {
  const rows = walletTrades([
    wallet("x", "sell", T0 - HOUR, 1, 10), // nothing bought yet: skipped
    wallet("b1", "buy", T0, 1, 50),
    wallet("b2", "buy", T0 + HOUR, 1.5, 75),
    wallet("s1", "sell", T0 + 3 * HOUR, 2, 100),
  ]);
  assert.equal(rows.length, 1);
  // avg 1.25, 50 units at 2 → +37.5 on 62.5
  assert.equal(rows[0].pnl, 37.5);
  assert.equal(rows[0].cost, 62.5);
  assert.equal(rows[0].pct, 60);
  // FIFO: the 50 units sold are the first buy's, held 3 h
  assert.equal(rows[0].holdMs, 3 * HOUR);
  assert.equal(rows[0].wallet, "W");
});

test("a wallet sell bigger than known buys only counts the covered part", () => {
  const rows = walletTrades([wallet("b1", "buy", T0, 1, 10), wallet("s1", "sell", T0 + MIN, 2, 40)]);
  // 10 units known, sold 20 at 2: only 10 count → proceeds 20, cost 10
  assert.equal(rows[0].proceeds, 20);
  assert.equal(rows[0].pnl, 10);
});

test("analyze: win rate, averages, profit factor, streaks, best and worst", () => {
  const trades = paperTrades([
    paper("b1", "buy", T0, 1, 100, 0, "sol:a"),
    paper("s1", "sell", T0 + 2 * MIN, 1, 200, 100, "sol:a"),
    paper("b2", "buy", T0 + HOUR, 1, 100, 0, "sol:b"),
    paper("s2", "sell", T0 + 3 * HOUR, 1, 150, 50, "sol:b"),
    paper("b3", "buy", T0 + 4 * HOUR, 1, 100, 0, "sol:c"),
    paper("s3", "sell", T0 + 30 * HOUR, 1, 40, -60, "sol:c"),
    paper("b4", "buy", T0 + 31 * HOUR, 1, 100, 0, "sol:a"),
    paper("s4", "sell", T0 + 32 * HOUR, 1, 100, 0, "sol:a"),
  ]);
  const stats = analyze(trades);
  assert.equal(stats.trades, 4);
  assert.equal(stats.wins, 2);
  assert.equal(stats.losses, 1);
  assert.equal(stats.winRate, 50);
  assert.equal(stats.realized, 90);
  assert.equal(stats.avgWin, 75);
  assert.equal(stats.avgLoss, -60);
  assert.equal(stats.profitFactor, 150 / 60);
  assert.equal(stats.expectancy, 22.5);
  assert.equal(stats.winStreak, 2);
  assert.equal(stats.lossStreak, 1);
  assert.deepEqual(stats.best.map((t) => t.pnl), [100, 50]);
  assert.deepEqual(stats.worst.map((t) => t.pnl), [-60]);
  // holds: 2m, 2h, 26h, 1h
  assert.equal(stats.avgHoldWin, (2 * MIN + 2 * HOUR) / 2);
  assert.equal(stats.avgHoldLoss, 26 * HOUR);
  assert.equal(stats.medianHold, (HOUR + 2 * HOUR) / 2);
  const bucket = Object.fromEntries(stats.holds.map((row) => [row.id, row]));
  assert.equal(bucket["5m"].trades, 1);
  assert.equal(bucket["5m"].winRate, 100);
  assert.equal(bucket["1h"].trades, 0);
  assert.equal(bucket["1d"].trades, 2);
  assert.equal(bucket["7d"].trades, 1);
  assert.equal(bucket["7d"].pnl, -60);
  // coins sorted by P&L
  assert.deepEqual(stats.coins.map((c) => c.symbol), ["A", "B", "C"]);
  assert.equal(stats.coins[0].trades, 2);
});

test("analyze: window, empty, and no losses", () => {
  const trades = paperTrades([paper("b1", "buy", T0, 1, 100), paper("s1", "sell", T0 + MIN, 1, 120, 20)]);
  const none = analyze(trades, T0 + HOUR);
  assert.equal(none.trades, 0);
  assert.equal(none.winRate, null);
  assert.equal(none.avgHold, null);
  const one = analyze(trades);
  assert.equal(one.profitFactor, null);
  assert.equal(one.volume, 220);
});

test("loss streak counts consecutive losers", () => {
  const rows = paperTrades([
    paper("s1", "sell", T0 + 1, 1, 50, -50),
    paper("s2", "sell", T0 + 2, 1, 50, -50),
    paper("s3", "sell", T0 + 3, 1, 50, -50),
    paper("s4", "sell", T0 + 4, 1, 150, 50),
  ]);
  const stats = analyze(rows);
  assert.equal(stats.lossStreak, 3);
  assert.equal(stats.winStreak, 1);
});

test("wallet fees: from the fill, else the device log by signature, in the window", () => {
  const fills = [
    { time: T0, signature: "a", platformFeeUsd: 0.5, networkFeeUsd: 0.01 },
    { time: T0 + MIN, signature: "b" }, // chain copy, device log has its fee
    { time: T0 + 2 * MIN, signature: "c" }, // made elsewhere: unknown
    { time: T0 - HOUR, signature: "d", platformFeeUsd: 9 }, // before the window
  ];
  const fees = walletFees(fills, [{ signature: "b", platformFeeUsd: 0.25, networkFeeUsd: 0.02 }], T0);
  assert.equal(fees.swaps, 3);
  assert.equal(fees.known, 2);
  assert.equal(fees.platform, 0.75);
  assert.ok(Math.abs(fees.network - 0.03) < 1e-12);
  assert.ok(Math.abs(fees.total - 0.78) < 1e-12);
});

test("hold labels and range starts", () => {
  assert.equal(holdLabel(null), "—");
  assert.equal(holdLabel(42_000), "42s");
  assert.equal(holdLabel(12 * MIN), "12m");
  assert.equal(holdLabel(3 * HOUR + 20 * MIN), "3h 20m");
  assert.equal(holdLabel(2 * HOUR), "2h");
  assert.equal(holdLabel(52 * HOUR), "2d 4h");
  assert.equal(rangeStart("all", T0), 0);
  assert.equal(rangeStart("7d", T0), T0 - 7 * 86_400_000);
});
