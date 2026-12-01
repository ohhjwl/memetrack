import { test } from "node:test";
import assert from "node:assert/strict";
import { applyWatchChange, cleanWatchIds, diffWatch, sameWatch } from "./watchlist-core.ts";

const A = "solana:So11111111111111111111111111111111111111112";
const B = "solana:EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const C = "base:0x4200000000000000000000000000000000000006";

test("cleanWatchIds drops junk and duplicates and keeps order", () => {
  assert.deepEqual(cleanWatchIds([B, "nope", 3, A, B, "solana:short"]), [B, A]);
  assert.deepEqual(cleanWatchIds("x"), []);
  assert.equal(cleanWatchIds([A, B, C], 2).length, 2);
});

test("first sign-in merge keeps the account's stars and adds this device's", () => {
  assert.deepEqual(applyWatchChange([A, B], [B, C], []), [A, B, C]);
});

test("removing on one device and adding on another both survive", () => {
  const afterRemove = applyWatchChange([A, B], [], [A]);
  assert.deepEqual(applyWatchChange(afterRemove, [C], []), [B, C]);
});

test("adds stop at the cap", () => {
  assert.deepEqual(applyWatchChange([A], [B, C], [], 2), [A, B]);
});

test("diffWatch turns a local list into a change", () => {
  assert.deepEqual(diffWatch([A, B], [B, C]), { add: [C], remove: [A] });
  assert.deepEqual(applyWatchChange([A, B], ...Object.values(diffWatch([A, B], [B, C])) as [string[], string[]]), [B, C]);
  assert.ok(sameWatch([A, B], [A, B]));
  assert.ok(!sameWatch([A, B], [B, A]));
});
