import { test } from "node:test";
import assert from "node:assert/strict";
import { change, changeText, enoughData, gradeFlag, outcomeLabel, summarize, type FlagRow } from "./track-record-core.ts";

test("change is a fraction and null on missing data", () => {
  assert.equal(change(100, 50), -0.5);
  assert.equal(change(100, 0), -1);
  assert.equal(change(0, 50), null);
  assert.equal(change(null, 50), null);
  assert.equal(change(100, undefined), null);
});

test("gradeFlag: rugged, dumped, held, unknown", () => {
  assert.equal(gradeFlag({ price: 1, liq: 10_000 }, { price: 0.9, liq: 2_000 }), "rugged");
  assert.equal(gradeFlag({ price: 1, liq: 10_000 }, { price: 0.15, liq: 9_000 }), "rugged");
  assert.equal(gradeFlag({ price: 1, liq: 10_000 }, { price: 0.45, liq: 9_000 }), "dumped");
  assert.equal(gradeFlag({ price: 1, liq: 10_000 }, { price: 1.2, liq: 11_000 }), "held");
  assert.equal(gradeFlag({ price: 1, liq: 10_000 }, null), "unknown");
  assert.equal(gradeFlag({ price: null, liq: null }, { price: 1, liq: 1 }), "unknown");
  // Liquidity alone can grade a flag when the price is missing.
  assert.equal(gradeFlag({ price: null, liq: 10_000 }, { price: null, liq: 1_000 }), "rugged");
});

const row = (kind: string, outcome: string, priceChange: number | null = null): FlagRow => ({ kind, outcome, priceChange });

test("summarize counts only graded flags in the rate", () => {
  const rows = [
    row("dev-sell", "rugged", -0.9),
    row("dev-sell", "held", 0.1),
    row("drain", "dumped", -0.6),
    row("drain", "pending"),
    row("bundle-dump", "unknown"),
  ];
  const summary = summarize(rows);
  assert.equal(summary.flags, 5);
  assert.equal(summary.graded, 3);
  assert.equal(summary.hits, 2);
  assert.equal(summary.rugged, 1);
  assert.equal(summary.rate, 67);
  assert.equal(summary.pending, 1);
  assert.equal(summary.unknown, 1);
  assert.equal(summary.medianChange, -0.6);
  const sell = summary.byKind.find((item) => item.kind === "dev-sell");
  assert.deepEqual([sell?.flags, sell?.graded, sell?.hits, sell?.rate], [2, 2, 1, 50]);
  assert.equal(summary.byKind.find((item) => item.kind === "dev-transfer")?.rate, null);
});

test("empty input and thresholds", () => {
  const summary = summarize([]);
  assert.equal(summary.rate, null);
  assert.equal(summary.medianChange, null);
  assert.equal(enoughData(summary), false);
  assert.equal(enoughData({ graded: 10 }), true);
});

test("labels", () => {
  assert.equal(changeText(-0.623), "-62%");
  assert.equal(changeText(0.08), "+8%");
  assert.equal(changeText(null), "n/a");
  assert.equal(outcomeLabel("pending"), "Checking after 24h");
  assert.equal(outcomeLabel("held"), "Held up");
});

test("outcome labels never call a coin rugged", () => {
  assert.equal(outcomeLabel("rugged"), "Crashed 80%+");
});
