import { test } from "node:test";
import assert from "node:assert/strict";
import type { Fill, Lot } from "./paper.ts";
import { bookRisk, equityStats, openingFills, positionDetails, spanText } from "./position-detail-core.ts";

const fill = (time: number, side: "buy" | "sell", qty: number, pnl = 0, tokenId = "a"): Fill =>
  ({ id: `${tokenId}${time}`, time, side, tokenId, symbol: "A", name: "A", address: "", chain: "solana", price: 1, usd: qty, qty, pnl, source: "quick" }) as Fill;
const lot = (qty: number, cost: number, tokenId = "a"): Lot => ({ tokenId, symbol: "A", name: "A", address: "", chain: "solana", qty, cost, tpPct: null, slPct: null });

test("a reopened position starts at its own first buy", () => {
  // Bought 10 and sold out, then bought 10, sold 4, bought 2: holding 8.
  const fills = [fill(1, "buy", 10), fill(2, "sell", 10, 50), fill(3, "buy", 10), fill(4, "sell", 4, 7), fill(5, "buy", 2)];
  assert.deepEqual(openingFills(lot(8, 8), fills)?.map((row) => row.time), [5, 4, 3]);
  const [row] = positionDetails([lot(8, 8)], fills, 84, () => 2);
  assert.equal(row.openedAt, 3);
  assert.equal(row.buys, 2);
  assert.equal(row.sells, 1);
  assert.equal(row.banked, 7);
  assert.equal(row.value, 16);
  assert.equal(row.pnl, 8);
  assert.equal(row.pnlPct, 100);
  assert.equal(row.share, 0.16);
});

test("fills that don't reach the first buy give no open date", () => {
  const [row] = positionDetails([lot(8, 8)], [fill(5, "buy", 2)], 0, () => 1);
  assert.equal(row.openedAt, null);
  assert.equal(row.banked, 0);
});

test("no price: held at cost, not at zero", () => {
  const [row] = positionDetails([lot(8, 40)], [], 60, () => 0);
  assert.equal(row.priced, false);
  assert.equal(row.value, 40);
  assert.equal(row.pnl, 0);
  assert.equal(row.share, 0.4);
});

test("book risk", () => {
  const rows = positionDetails([lot(10, 100), lot(10, 100, "b")], [], 100, (id) => (id === "a" ? 20 : 10));
  const risk = bookRisk(rows, 100, { a: { price: 7.5, fraction: 1 } });
  assert.equal(risk.invested, 300);
  assert.equal(risk.investedShare, 0.75);
  assert.equal(risk.withStop, 1);
  assert.equal(risk.stopLossUsd, 125); // 200 now, out at 75
  assert.equal(bookRisk(rows, 100, { a: { price: 10, fraction: 0.5 }, b: { price: 12, fraction: 1 } }).stopLossUsd, 50);
  assert.equal(bookRisk(rows, 100).stopLossUsd, null);
  assert.equal(bookRisk([], 0).cashShare, 0);
});

test("equity stats", () => {
  const stats = equityStats([100, 200, 150, 180, 90].map((v, t) => ({ t: t + 1, v })));
  assert.deepEqual([stats?.high, stats?.low, stats?.drop, Math.round(stats?.dropPct ?? 0)], [200, 90, 110, 55]);
  assert.equal(equityStats([{ t: 1, v: 1 }]), null);
  assert.equal(spanText(90 * 60_000), "2h");
});
