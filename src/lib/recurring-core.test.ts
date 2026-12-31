import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_PROMPT_MS,
  amountText,
  awaitingRun,
  cleanNewRecurring,
  monthlySpend,
  nextAfter,
  occurrence,
  promptUntil,
  recurringProblem,
  scheduleText,
  shouldPause,
  validTz,
} from "./recurring-core.ts";

const WALLET = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const at = (iso: string) => Date.parse(iso);
const iso = (ms: number) => new Date(ms).toISOString();
const NY = "America/New_York";

test("daily buys keep their local time across both DST changes", () => {
  // 9 AM New York is 14:00 UTC in winter, 13:00 UTC in summer (change on 2027-03-14).
  const spring = at("2027-03-13T14:00:00Z");
  assert.equal(iso(occurrence(spring, "day", NY, 1)), "2027-03-14T13:00:00.000Z");
  assert.equal(iso(occurrence(spring, "week", NY, 1)), "2027-03-20T13:00:00.000Z");
  const autumn = at("2027-11-06T13:00:00Z");
  assert.equal(iso(occurrence(autumn, "day", NY, 1)), "2027-11-07T14:00:00.000Z");
  // 2:30 AM doesn't exist on the spring change day: still that day, never lost.
  const gap = at("2027-03-13T07:30:00Z");
  const k1 = occurrence(gap, "day", NY, 1);
  assert.ok(k1 > gap && k1 < occurrence(gap, "day", NY, 2));
  assert.equal(iso(occurrence(gap, "day", NY, 2)), "2027-03-15T06:30:00.000Z");
});

test("monthly buys clamp to short months and come back to the 31st", () => {
  const start = at("2027-01-31T12:00:00Z");
  assert.equal(iso(occurrence(start, "month", "UTC", 1)), "2027-02-28T12:00:00.000Z");
  assert.equal(iso(occurrence(start, "month", "UTC", 2)), "2027-03-31T12:00:00.000Z");
  assert.equal(iso(occurrence(start, "month", "UTC", 12)), "2028-01-31T12:00:00.000Z");
});

test("nextAfter is strictly later and skips everything already past", () => {
  const start = at("2027-01-01T10:00:00Z");
  assert.equal(nextAfter(start, "day", "UTC", start - 1), start);
  assert.equal(iso(nextAfter(start, "day", "UTC", start)), "2027-01-02T10:00:00.000Z");
  assert.equal(iso(nextAfter(start, "4h", "UTC", at("2027-01-05T10:30:00Z"))), "2027-01-05T14:00:00.000Z");
  assert.equal(iso(nextAfter(start, "2weeks", "UTC", at("2027-01-15T10:00:00Z"))), "2027-01-29T10:00:00.000Z");
  for (const every of ["4h", "day", "week", "2weeks", "month"] as const) {
    for (let day = 0; day < 800; day += 13) {
      const after = start + day * 86_400_000 + 1234;
      const next = nextAfter(start, every, NY, after);
      assert.ok(next > after, `${every} ${day}`);
      assert.ok(next - after <= 31 * 86_400_000 + 3_600_000, `${every} ${day} too far`);
    }
  }
});

test("approvals stay open until the next buy, a day at most", () => {
  const startAt = at("2027-01-01T10:00:00Z");
  assert.equal(promptUntil({ startAt, every: "4h", tz: "UTC" }, startAt + 60_000), startAt + 4 * 3_600_000);
  assert.equal(promptUntil({ startAt, every: "week", tz: "UTC" }, startAt), startAt + MAX_PROMPT_MS);
});

test("cleanNewRecurring validates and clamps", () => {
  const good = { mode: "wallet", wallet: WALLET, chain: "solana", address: MINT, symbol: "<b>BONK", sol: 0.12345678, usd: 50, every: "week", tz: NY, maxBuys: 9999 };
  const plan = cleanNewRecurring(good)!;
  assert.equal(plan.tokenId, `solana:${MINT}`);
  assert.equal(plan.symbol, "bBONK");
  assert.equal(plan.sol, 0.123457);
  assert.equal(plan.usd, 0);
  assert.equal(plan.maxBuys, 365);
  assert.equal(plan.startAt, null);
  assert.equal(cleanNewRecurring({ ...good, wallet: "nope" }), null);
  assert.equal(cleanNewRecurring({ ...good, chain: "base" }), null);
  assert.equal(cleanNewRecurring({ ...good, every: "minute" }), null);
  assert.equal(cleanNewRecurring({ ...good, mode: "paper", chain: "paper" }), null);
  assert.equal(cleanNewRecurring({ ...good, mode: "paper", wallet: "" })?.wallet, null);
  assert.equal(validTz("Mars/Base"), "UTC");
});

test("problems", () => {
  const ok = { mode: "paper" as const, usd: 5, sol: 0, startAt: null };
  assert.equal(recurringProblem(ok, 1e12), "");
  assert.match(recurringProblem({ ...ok, usd: 4 }, 1e12), /Minimum is \$5/);
  assert.match(recurringProblem({ ...ok, mode: "wallet", sol: 0.001 }, 1e12), /0\.01 SOL/);
  assert.match(recurringProblem({ ...ok, startAt: 1e12 - 120_000 }, 1e12), /future/);
  assert.match(recurringProblem({ ...ok, startAt: 1e12 + 400 * 86_400_000 }, 1e12), /year/);
});

test("three misses or failures in a row pause a plan; a skip or a fill resets it", () => {
  assert.equal(shouldPause(["missed", "failed", "missed"]), true);
  assert.equal(shouldPause(["missed", "missed"]), false);
  assert.equal(shouldPause(["missed", "skipped", "missed", "missed"]), false);
  assert.equal(shouldPause(["missed", "missed", "filled"]), false);
});

test("text and totals", () => {
  const startAt = at("2027-01-04T14:00:00Z"); // a Monday
  assert.equal(scheduleText({ every: "week", startAt, tz: NY }, "en-US").replace(/\s/g, " "), "every week on Monday at 9:00 AM");
  assert.equal(amountText({ mode: "paper", usd: 1500, sol: 0 }), "$1,500");
  assert.equal(amountText({ mode: "wallet", usd: 0, sol: 0.1 }), "0.1 SOL");
  assert.equal(monthlySpend({ mode: "paper", usd: 10, sol: 0, every: "day", maxBuys: null }), 300);
  assert.equal(monthlySpend({ mode: "paper", usd: 10, sol: 0, every: "day", maxBuys: 4 }), 40);
  assert.equal(awaitingRun({ mode: "wallet", status: "due", promptUntil: 5 }, 6), false);
  assert.equal(awaitingRun({ mode: "wallet", status: "due", promptUntil: 7 }, 6), true);
});
