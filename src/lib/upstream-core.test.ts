import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FAIL_OPEN_MS,
  FAIL_STREAK_OPEN,
  backoffMs,
  isCooling,
  isRetryable,
  memoPlan,
  record,
  retryAfterMs,
  sourceOf,
  summarize,
  takeToken,
  worst,
  type SourceState,
} from "./upstream-core.ts";

test("sourceOf maps hosts to sources", () => {
  assert.equal(sourceOf("https://api.dexscreener.com/tokens/v1/solana/x"), "dexscreener");
  assert.equal(sourceOf("https://api.geckoterminal.com/api/v2/networks/solana/new_pools"), "geckoterminal");
  assert.equal(sourceOf("https://lite-api.jup.ag/price/v3"), "jupiter");
  assert.equal(sourceOf("https://api.mainnet-beta.solana.com"), "solana-rpc");
  assert.equal(sourceOf("https://solana-rpc.publicnode.com"), "solana-rpc");
  assert.equal(sourceOf("https://base-rpc.publicnode.com"), "evm-rpc");
  assert.equal(sourceOf("https://bsc-rpc.publicnode.com"), "evm-rpc");
  assert.equal(sourceOf("https://mainnet.base.org"), "evm-rpc");
  assert.equal(sourceOf("https://bsc-dataseed.bnbchain.org"), "evm-rpc");
  assert.equal(sourceOf("https://mainnet.helius-rpc.com/?api-key=x"), "solana-rpc");
  assert.equal(sourceOf("https://data.solanatracker.io/v2/pnl"), "solanatracker");
  assert.equal(sourceOf("https://api.rugcheck.xyz/v1/tokens/x/report"), "rugcheck");
  assert.equal(sourceOf("https://api.stripe.com/v1/x"), "other");
  assert.equal(sourceOf("not a url"), "other");
});

test("retryAfterMs reads seconds and dates, clamps", () => {
  const now = Date.parse("2026-12-03T12:00:00Z");
  assert.equal(retryAfterMs("5", now), 5000);
  assert.equal(retryAfterMs("0", now), 1000);
  assert.equal(retryAfterMs("100000", now), 300_000);
  assert.equal(retryAfterMs("Thu, 03 Dec 2026 12:00:30 GMT", now), 30_000);
  assert.equal(retryAfterMs("soon", now), null);
  assert.equal(retryAfterMs(null, now), null);
  assert.equal(retryAfterMs("", now), null);
});

test("backoffMs grows, jitters inside the ceiling, caps", () => {
  assert.equal(backoffMs(0, 0), 200);
  assert.equal(backoffMs(0, 0.999999), 400);
  assert.equal(backoffMs(2, 0), 800);
  assert.equal(backoffMs(20, 1), 8000);
});

test("only throttling and gateway errors are retried", () => {
  for (const status of [408, 429, 502, 503, 504]) assert.ok(isRetryable(status));
  for (const status of [400, 401, 403, 404, 500]) assert.ok(!isRetryable(status));
});

test("takeToken lets a burst through then paces", () => {
  const spec = { perSecond: 2, burst: 3 };
  let bucket;
  const waits: number[] = [];
  for (let i = 0; i < 5; i += 1) {
    const out = takeToken(bucket, spec, 1000);
    bucket = out.bucket;
    waits.push(out.waitMs);
  }
  assert.deepEqual(waits, [0, 0, 0, 500, 1000]);
  // Two seconds later the queue has drained and refilled a bit.
  const later = takeToken(bucket, spec, 4000);
  assert.equal(later.waitMs, 0);
});

test("a 429 cools the source, using Retry-After when given", () => {
  const state = record(undefined, { at: 1000, ok: false, ms: 50, status: 429 }, 20_000);
  assert.ok(isCooling(state, 20_000));
  assert.ok(!isCooling(state, 21_001));
  assert.equal(state.limited, 1);
});

test("429s without Retry-After back off 5s, 10s, 20s… up to a minute", () => {
  let state: SourceState | undefined;
  const lens: number[] = [];
  for (let i = 0; i < 6; i += 1) {
    state = record(state, { at: 0, ok: false, ms: 1, status: 429 });
    lens.push(state.coolUntil);
  }
  assert.deepEqual(lens, [5000, 10_000, 20_000, 40_000, 60_000, 60_000]);
  state = record(state, { at: 100_000, ok: true, ms: 1, status: 200 });
  assert.equal(state.limitedStreak, 0);
});

test("a run of outages opens the circuit; 404s don't", () => {
  let state: SourceState | undefined;
  for (let i = 0; i < FAIL_STREAK_OPEN - 1; i += 1) state = record(state, { at: 10, ok: false, ms: 1, status: 503 });
  assert.ok(!isCooling(state, 11));
  state = record(state, { at: 10, ok: false, ms: 1, status: 0 });
  assert.ok(isCooling(state, 11));
  assert.ok(!isCooling(state, 10 + FAIL_OPEN_MS + 1));

  let notFound: SourceState | undefined;
  for (let i = 0; i < 10; i += 1) notFound = record(notFound, { at: 10, ok: false, ms: 1, status: 404 });
  assert.ok(!isCooling(notFound, 11));
});

test("summarize gives up / slow / limited / down / unknown", () => {
  const now = 1_000_000;
  assert.equal(summarize(undefined, now).health, "unknown");

  let up: SourceState | undefined;
  for (let i = 0; i < 10; i += 1) up = record(up, { at: now - i, ok: true, ms: 200 + i, status: 200 });
  const sUp = summarize(up, now);
  assert.equal(sUp.health, "up");
  assert.equal(sUp.okRate, 1);
  assert.equal(sUp.p50, 204);

  let slow: SourceState | undefined;
  for (let i = 0; i < 5; i += 1) slow = record(slow, { at: now, ok: true, ms: 4000, status: 200 });
  assert.equal(summarize(slow, now).health, "slow");

  let limited = record(up, { at: now, ok: false, ms: 10, status: 429 });
  assert.equal(summarize(limited, now).health, "limited");
  limited = record(limited, { at: now, ok: true, ms: 10, status: 200 });
  // Cooldown is still running but the last call worked (it came from before the 429): not "limited".
  assert.notEqual(summarize(limited, now).health, "limited");

  let down = up;
  for (let i = 0; i < 3; i += 1) down = record(down, { at: now, ok: false, ms: 10, status: 0 });
  assert.equal(summarize(down, now).health, "down");

  // Old results fall out of the window.
  assert.equal(summarize(up, now + 11 * 60_000).health, "unknown");
});

test("worst picks the most serious verdict", () => {
  assert.equal(worst(["up", "slow", "unknown"]), "slow");
  assert.equal(worst(["up", "down", "limited"]), "down");
  assert.equal(worst(["unknown"]), "unknown");
  assert.equal(worst([]), "unknown");
});

test("memoPlan: fresh, stale fallback, or refresh", () => {
  assert.equal(memoPlan({ at: 100, value: 1 }, 150, 100, 1000), "fresh");
  assert.equal(memoPlan({ at: 100, value: 1 }, 500, 100, 1000), "refresh-with-fallback");
  assert.equal(memoPlan({ at: 100, value: 1 }, 5000, 100, 1000), "refresh");
  assert.equal(memoPlan(undefined, 5000, 100, 1000), "refresh");
});
