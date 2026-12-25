import { test } from "node:test";
import assert from "node:assert/strict";
import { barShare, boardSummary } from "./board-summary-core.ts";

const row = (pnl: number, winRate: number | null = null, trades: number | null = null) => ({ pnl, winRate, trades });

test("board summary", () => {
  const s = boardSummary([row(600, 0.5, 10), row(300, 0.7, 5), row(100), row(-50)])!;
  assert.equal(s.total, 950);
  assert.equal(s.median, 200);
  assert.equal(s.winRate, 0.6);
  assert.equal(s.topShare, 0.6);
  assert.equal(s.trades, 15);
});

test("too few traders, all losing, odd count", () => {
  assert.equal(boardSummary([row(1), row(2)]), null);
  const s = boardSummary([row(-1), row(-2), row(-3)])!;
  assert.equal(s.median, -2);
  assert.equal(s.topShare, null);
  assert.equal(s.winRate, null);
});

test("bar share", () => {
  const rows = [row(200), row(-100)];
  assert.equal(barShare(-100, rows), 0.5);
  assert.equal(barShare(5, []), 0);
});
