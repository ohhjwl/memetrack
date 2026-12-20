import { test } from "node:test";
import assert from "node:assert/strict";
import { seasonGuide } from "./season-guide-core.ts";
import type { ContestMine } from "./contest-core.ts";

const mine = (over: Partial<ContestMine>): ContestMine => ({ rank: 4, pnl: 0, returnPct: 0, trades: 0, sells: 0, hidden: false, block: null, ...over });

test("a trader with no trades has every step open and starts at enter", () => {
  const guide = seasonGuide(null);
  assert.equal(guide.done, 0);
  assert.equal(guide.next, "enter");
  assert.equal(guide.eligible, false);
  assert.equal(guide.steps[1].progress, "0 of 3");
});

test("progress counts closed trades up to the minimum", () => {
  const guide = seasonGuide(mine({ trades: 5, sells: 2, pnl: 30 }));
  assert.deepEqual(guide.steps.map((step) => step.done), [true, false, true, true]);
  assert.equal(guide.next, "close");
  assert.equal(guide.steps[1].progress, "2 of 3");
  assert.equal(seasonGuide(mine({ trades: 9, sells: 7, pnl: 1 })).steps[1].progress, "3 of 3");
});

test("all done means eligible; being down or hidden opens a step", () => {
  assert.equal(seasonGuide(mine({ trades: 6, sells: 3, pnl: 120 })).eligible, true);
  assert.equal(seasonGuide(mine({ trades: 6, sells: 3, pnl: -5 })).next, "profit");
  const hidden = seasonGuide(mine({ trades: 6, sells: 3, pnl: 50, hidden: true }));
  assert.equal(hidden.next, "visible");
  assert.equal(hidden.eligible, false);
});

test("the minimum is a parameter", () => {
  assert.equal(seasonGuide(mine({ trades: 2, sells: 2, pnl: 1 }), 2).steps[1].done, true);
});

test("every step done but a prize block (new account) is not eligible", () => {
  const guide = seasonGuide(mine({ trades: 6, sells: 3, pnl: 120, block: "new_account" }));
  assert.equal(guide.done, 4);
  assert.equal(guide.eligible, false);
});
