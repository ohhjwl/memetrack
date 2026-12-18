import assert from "node:assert/strict";
import test from "node:test";
import { dayBaseline, glance, pctLabel } from "./portfolio-glance-core.ts";

const H = 60 * 60 * 1000;
const now = 1_800_000_000_000;

test("dayBaseline uses the newest point at least a day old", () => {
  const curve = [
    { t: now - 50 * H, v: 9000 },
    { t: now - 25 * H, v: 10000 },
    { t: now - 2 * H, v: 10500 },
  ];
  assert.equal(dayBaseline(curve, now), 10000);
});

test("dayBaseline falls back to the oldest point on a young history, and needs 5 minutes", () => {
  assert.equal(dayBaseline([{ t: now - 3 * H, v: 10000 }], now), 10000);
  assert.equal(dayBaseline([{ t: now - 60_000, v: 10000 }], now), null);
  assert.equal(dayBaseline([], now), null);
});

test("dayBaseline ignores broken points", () => {
  assert.equal(dayBaseline([{ t: now - 3 * H, v: Number.NaN }, { t: now - 2 * H, v: 0 }], now), null);
});

test("glance reports change, total and a fresh book", () => {
  const g = glance({ equity: 10_500, startCash: 10_000, curve: [{ t: now - 3 * H, v: 10_000 }], openLots: 1, fills: 2, now });
  assert.equal(g.dayChange, 500);
  assert.equal(g.dayPct, 5);
  assert.equal(g.total, 500);
  assert.equal(g.totalPct, 5);
  assert.equal(g.fresh, false);
  const fresh = glance({ equity: 10_000, startCash: 10_000, curve: [], openLots: 0, fills: 0, now });
  assert.equal(fresh.fresh, true);
  assert.equal(fresh.dayChange, null);
  assert.equal(fresh.dayPct, null);
});

test("glance survives a NaN equity", () => {
  assert.equal(glance({ equity: Number.NaN, startCash: 10_000, curve: [], openLots: 0, fills: 0, now }).equity, 0);
});

test("pctLabel signs and rounds", () => {
  assert.equal(pctLabel(2.44), "+2.4%");
  assert.equal(pctLabel(-0.84), "-0.8%");
  assert.equal(pctLabel(0.01), "0.0%");
  assert.equal(pctLabel(null), "");
  assert.equal(pctLabel(Number.NaN), "");
});
