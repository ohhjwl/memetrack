import { test } from "node:test";
import assert from "node:assert/strict";
import { LEASE_MS, STALE_MS, leaseCutoff, quietFor, schedulerQuiet } from "./scheduled-run-core.ts";

const NOW = Date.parse("2026-12-10T12:00:00Z");

test("quiet scheduler", () => {
  assert.equal(schedulerQuiet(null, NOW), true);
  assert.equal(schedulerQuiet("garbage", NOW), true);
  assert.equal(schedulerQuiet(new Date(NOW - 30_000).toISOString(), NOW), false);
  assert.equal(schedulerQuiet(new Date(NOW - STALE_MS).toISOString(), NOW), true);
});

test("lease cutoff and quiet time", () => {
  assert.equal(leaseCutoff(NOW), new Date(NOW - LEASE_MS).toISOString());
  assert.equal(quietFor(new Date(NOW - 200_000).toISOString(), NOW), 200);
  assert.equal(quietFor(undefined, NOW), null);
});

test("lease is shorter than the stale window, so a run can't overlap itself", () => {
  assert.ok(LEASE_MS < STALE_MS);
});
