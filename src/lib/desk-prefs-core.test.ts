import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DESK_PREFS, cleanDeskPrefs, parseDeskPrefs, shownTabs } from "./desk-prefs-core.ts";

test("junk reads as the defaults", () => {
  for (const raw of [null, "", "{", "[]", "5", '"x"']) assert.deepEqual(parseDeskPrefs(raw), DEFAULT_DESK_PREFS);
});

test("unknown values are dropped and numbers clamped", () => {
  const prefs = cleanDeskPrefs({ start: "nope", hiddenTabs: ["learn", "ghost", "discover"], autoStop: 400, autoTake: -3, bigBuyUsd: "250", ticker: false, hiddenColumns: ["age", 4] });
  assert.equal(prefs.start, "discover");
  assert.deepEqual(prefs.hiddenTabs, ["learn"], "the desk itself can't be hidden");
  assert.equal(prefs.autoStop, 95);
  assert.equal(prefs.autoTake, 0);
  assert.equal(prefs.bigBuyUsd, 250);
  assert.equal(prefs.ticker, false);
  assert.deepEqual(prefs.hiddenColumns, ["age"]);
});

test("tab bar hides account tabs when signed out and keeps the open one", () => {
  const ids = (open?: string, signedIn = false) => shownTabs({ hiddenTabs: ["chain"] }, signedIn, open).map((tab) => tab.id);
  assert.ok(!ids().includes("copy"));
  assert.ok(!ids().includes("chain"));
  assert.ok(ids("chain").includes("chain"));
  assert.ok(ids(undefined, true).includes("copy"));
});
