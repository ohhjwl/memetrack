import { test } from "node:test";
import assert from "node:assert/strict";
import { dayKey, fillDays, funnel, pct, retention, shortDay, weekChange } from "./growth-core.ts";

const NOW = Date.parse("2026-12-10T15:00:00Z");

test("fill days zero-fills oldest first", () => {
  const s = fillDays([{ day: "2026-12-10", n: "3" }, { day: "2026-12-08T00:00:00.000Z", n: 2 }, { day: "2026-11-01", n: 9 }], 3, NOW);
  assert.deepEqual(s, [
    { day: "2026-12-08", value: 2 },
    { day: "2026-12-09", value: 0 },
    { day: "2026-12-10", value: 3 },
  ]);
  assert.equal(dayKey(NOW), "2026-12-10");
});

test("percent and funnel", () => {
  assert.equal(pct(1, 3), 33.3);
  assert.equal(pct(1, 0), 0);
  const f = funnel([
    { id: "a", label: "Signed up", count: 200 },
    { id: "b", label: "Paper trade", count: 120 },
    { id: "c", label: "Paid", count: 6 },
  ]);
  assert.deepEqual(f.map((s) => [s.ofPrev, s.ofAll]), [[100, 100], [60, 60], [5, 3]]);
  assert.deepEqual(funnel([]), []);
});

test("retention and week change", () => {
  assert.deepEqual(retention(40, 10), { cohort: 40, kept: 10, pct: 25 });
  assert.equal(weekChange(14, 10), "+40% vs last week");
  assert.equal(weekChange(8, 10), "-20% vs last week");
  assert.equal(weekChange(3, 0), "");
  assert.equal(weekChange(0, 0), "");
  assert.equal(shortDay("2026-12-09"), "12/9");
});
