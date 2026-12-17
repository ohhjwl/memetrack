import assert from "node:assert/strict";
import test from "node:test";
import { tickDirection } from "./tick-core.ts";

test("tickDirection says which way a number moved", () => {
  assert.equal(tickDirection(100, 101), "up");
  assert.equal(tickDirection(100, 99), "down");
});

test("tickDirection stays quiet for the first value, tiny moves and bad numbers", () => {
  assert.equal(tickDirection(undefined, 100), null);
  assert.equal(tickDirection(100, 100), null);
  assert.equal(tickDirection(100, 100.01), null);
  assert.equal(tickDirection(0, 5), null);
  assert.equal(tickDirection(100, 0), null);
  assert.equal(tickDirection(100, Number.NaN), null);
  assert.equal(tickDirection(Number.POSITIVE_INFINITY, 5), null);
});
