import { test } from "node:test";
import assert from "node:assert/strict";
import { FEED_OVERLAP_MS, feedSince, feedStatusOf, feedText, readFeedCursor, readFeedState, takeFresh } from "./copy-feed-core.ts";
import type { TapeTrade } from "./platform-profile-core.ts";

const NOW = Date.UTC(2026, 11, 23, 3, 0, 0);
const FRESH = 10 * 60_000;
const trade = (ref: string, time: number, side: "buy" | "sell" = "buy"): TapeTrade => ({ ref, time, side, chain: "solana", address: "A".repeat(43), symbol: "X", usd: 100 });

test("cursors: new, the old plain time, saved, junk", () => {
  assert.equal(readFeedCursor(""), null);
  assert.deepEqual(readFeedCursor("1797999999000"), { from: 1797999999000, seen: {} });
  const cursor = { from: NOW, seen: { a: NOW + 5 } };
  assert.deepEqual(readFeedCursor(JSON.stringify(cursor)), cursor);
  for (const junk of ["{", "null", "[]", '{"from":"x"}']) assert.equal(readFeedCursor(junk), null);
});

test("a trade that shows up late is picked up once", () => {
  const start = { from: NOW, seen: {} };
  const first = takeFresh(start, [trade("b", NOW + 60_000)], feedSince(start, NOW + 65_000, FRESH));
  assert.deepEqual(first.fresh.map((t) => t.ref), ["b"]);
  // "a" happened before "b" but only appears now.
  const since = feedSince(first.next, NOW + 95_000, FRESH);
  const second = takeFresh(first.next, [trade("a", NOW + 40_000), trade("b", NOW + 60_000)], since);
  assert.deepEqual(second.fresh.map((t) => t.ref), ["a"]);
  assert.deepEqual(takeFresh(second.next, [trade("a", NOW + 40_000), trade("b", NOW + 60_000)], since).fresh, []);
});

test("nothing from before following started, and nothing stale after a long gap", () => {
  const start = { from: NOW, seen: {} };
  assert.equal(feedSince(start, NOW + 30_000, FRESH), NOW);
  assert.deepEqual(takeFresh(start, [trade("old", NOW - 1), trade("same", NOW)], NOW).fresh, []);
  assert.equal(feedSince(start, NOW + 3 * 3_600_000, FRESH), NOW + 3 * 3_600_000 - FRESH);
});

test("the cursor forgets trades outside the look-back, and never reads them again", () => {
  const cursor = { from: NOW, seen: { old: NOW + 1_000 } };
  const { next } = takeFresh(cursor, [trade("new", NOW + 1_000 + FEED_OVERLAP_MS)], NOW);
  assert.deepEqual(Object.keys(next.seen), ["new"]);
  assert.equal(feedSince(next, NOW + 200_000, FRESH), NOW + 1_000);
  assert.deepEqual(takeFresh(next, [trade("old", NOW + 1_000)], NOW + 1_000).fresh, []);
});

test("feed status", () => {
  assert.deepEqual([200, 401, 403, 429, 503, 400].map(feedStatusOf), ["ok", "bad-key", "bad-key", "limited", "down", "down"]);
  assert.deepEqual(readFeedState(""), { status: "waiting", readAt: null });
  assert.deepEqual(readFeedState('{"status":"limited","readAt":5}'), { status: "limited", readAt: 5 });
  assert.equal(feedText({ status: "ok", readAt: NOW - 20_000 }, NOW).live, true);
  assert.match(feedText({ status: "ok", readAt: NOW - 20_000 }, NOW).detail, /Last read 20s ago/);
  // A good read long ago isn't live.
  assert.equal(feedText({ status: "ok", readAt: NOW - 20 * 60_000 }, NOW).live, false);
  for (const status of ["off", "waiting", "bad-key", "limited", "down"] as const) assert.equal(feedText({ status, readAt: null }, NOW).live, false);
});
