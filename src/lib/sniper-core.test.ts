import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanSnipeRule,
  defaultSnipeRule,
  judgeSafety,
  needsLive,
  planSnipe,
  ruleSummary,
  screenLaunch,
  snipeExits,
  usageOf,
  utcDayStart,
  type SnipeLaunch,
  type SnipeRule,
} from "./sniper-core.ts";

const NOW = Date.UTC(2026, 11, 3, 18, 0, 0);

function rule(patch: Partial<SnipeRule> = {}): SnipeRule {
  return { ...defaultSnipeRule("paper"), liveWatch: false, maxInsiderPct: 0, id: "r1", createdAt: 0, ...patch };
}

function launch(patch: Partial<SnipeLaunch> = {}): SnipeLaunch {
  return {
    id: "solana:Coin111111111111111111111111111111111111",
    chain: "solana",
    address: "Coin111111111111111111111111111111111111",
    symbol: "COIN",
    price: 0.0001,
    liquidity: 12_000,
    marketCap: 60_000,
    dex: "pumpswap",
    created: NOW - 3 * 60_000,
    buys5: 40,
    ...patch,
  };
}

const ctx = { spentToday: 0, lastHour: 0, open: 0, cash: 10_000, solUsd: 200 };

test("a daily cap is mandatory and must cover one buy", () => {
  assert.equal(cleanSnipeRule({ ...defaultSnipeRule("paper"), dailyCap: 0 }).ok, false);
  assert.equal(cleanSnipeRule({ ...defaultSnipeRule("paper"), amount: 100, dailyCap: 50 }).ok, false);
  assert.equal(cleanSnipeRule({ ...defaultSnipeRule("wallet"), amount: 0.001 }).ok, false);
  const ok = cleanSnipeRule({ ...defaultSnipeRule("wallet"), amount: 0.05, dailyCap: 999 });
  assert.ok(ok.ok);
  // Caps are clamped so a typo can't empty a wallet.
  assert.equal(ok.ok && ok.rule.dailyCap, 50);
});

test("rule input is cleaned: steps, labels, venue", () => {
  const out = cleanSnipeRule({ ...defaultSnipeRule("paper"), maxAgeMin: 7, maxPerHour: 99, label: "  <b>Fast</b>   one  ", venue: "moon" });
  assert.ok(out.ok);
  if (!out.ok) return;
  assert.equal(out.rule.maxAgeMin, 10);
  assert.equal(out.rule.maxPerHour, 3);
  assert.equal(out.rule.label, "bFast/b one");
  assert.equal(out.rule.venue, "all");
  assert.equal(cleanSnipeRule({ ...defaultSnipeRule("paper"), minMcap: 100_000, maxMcap: 50_000 }).ok, false);
});

test("screen: age, venue, liquidity, market cap, buyers", () => {
  const r = rule();
  assert.deepEqual(screenLaunch(r, launch(), NOW), { ok: true });
  assert.equal(screenLaunch(r, launch({ created: NOW - 11 * 60_000 }), NOW).ok, false);
  assert.equal(screenLaunch(r, launch({ created: undefined }), NOW).ok, false);
  assert.equal(screenLaunch(rule({ venue: "dex" }), launch(), NOW).ok, false);
  assert.equal(screenLaunch(rule({ venue: "pump" }), launch({ dex: "raydium" }), NOW).ok, false);
  assert.equal(screenLaunch(rule({ venue: "migrated" }), launch({ dex: "pumpfun" }), NOW).ok, false);
  assert.equal(screenLaunch(rule({ venue: "migrated" }), launch({ dex: "pumpswap" }), NOW).ok, true);
  assert.equal(screenLaunch(r, launch({ liquidity: 4_000 }), NOW).ok, false);
  assert.equal(screenLaunch(rule({ maxMcap: 50_000 }), launch(), NOW).ok, false);
  assert.equal(screenLaunch(r, launch({ buys5: 3 }), NOW).ok, false);
  assert.equal(screenLaunch(r, launch({ chain: "base" }), NOW).ok, false);
});

test("safety waits for a report and for the launch check", () => {
  const r = rule({ minScore: 60, deepCheck: true });
  assert.equal(judgeSafety(r, null), "wait");
  assert.equal(judgeSafety(r, { score: null, flags: [], deepDone: true }), "wait");
  assert.equal(judgeSafety(r, { score: 80, flags: [], deepDone: false }), "wait");
  assert.deepEqual(judgeSafety(r, { score: 80, flags: [], deepDone: true }), { ok: true });
  // Without the deep check the coin goes as soon as RugCheck answers.
  assert.deepEqual(judgeSafety(rule({ deepCheck: false }), { score: 80, flags: [], deepDone: false }), { ok: true });
});

test("safety blocks low scores and bad flags", () => {
  const r = rule({ minScore: 60, deepCheck: true });
  const low = judgeSafety(r, { score: 55, flags: [], deepDone: true });
  assert.ok(low !== "wait" && !low.ok && /55 under 60/.test(low.reason));
  const bundled = judgeSafety(r, { score: 90, flags: ["Bundled launch"], deepDone: true });
  assert.ok(bundled !== "wait" && !bundled.ok && /bundled/.test(bundled.reason));
  // Launch-check flags only block when the deep check is on; freeze authority always does.
  assert.deepEqual(judgeSafety(rule({ deepCheck: false }), { score: 90, flags: ["Bundled launch"], deepDone: false }), { ok: true });
  const frozen = judgeSafety(rule({ deepCheck: false, minScore: 0 }), { score: 30, flags: ["Freeze on"], deepDone: false });
  assert.ok(frozen !== "wait" && !frozen.ok);
});

test("live rug watch waits for a read, then blocks dev sells, dumps and heavy insiders", () => {
  const r = rule({ minScore: 0, deepCheck: false, liveWatch: true, maxInsiderPct: 30 });
  assert.equal(judgeSafety(r, { score: 80, flags: [], deepDone: false }), "wait");
  assert.deepEqual(judgeSafety(r, { score: 80, flags: [], deepDone: false, liveDone: true, insiderPct: 12 }), { ok: true });
  const selling = judgeSafety(r, { score: 80, flags: ["Dev selling"], deepDone: false, liveDone: true, insiderPct: 5 });
  assert.ok(selling !== "wait" && !selling.ok && /dev selling/.test(selling.reason));
  const dumping = judgeSafety(r, { score: 80, flags: ["Bundle dumping"], deepDone: false, liveDone: true, insiderPct: 5 });
  assert.ok(dumping !== "wait" && !dumping.ok);
  const heavy = judgeSafety(r, { score: 80, flags: [], deepDone: false, liveDone: true, insiderPct: 41 });
  assert.ok(heavy !== "wait" && !heavy.ok && /41%, over 30%/.test(heavy.reason));
  // Off: live flags don't block and nothing waits for the watch.
  const off = rule({ minScore: 0, deepCheck: false, liveWatch: false, maxInsiderPct: 0 });
  assert.deepEqual(judgeSafety(off, { score: 80, flags: ["Dev selling"], deepDone: false }), { ok: true });
  assert.equal(needsLive(off), false);
});

test("plan: daily cap trims the last buy, then stops", () => {
  const r = rule({ amount: 50, dailyCap: 120 });
  assert.deepEqual(planSnipe(r, ctx), { ok: true, size: 50, usd: 50 });
  assert.deepEqual(planSnipe(r, { ...ctx, spentToday: 100 }), { ok: true, size: 20, usd: 20 });
  const done = planSnipe(r, { ...ctx, spentToday: 118 });
  assert.ok(!done.ok && done.reason === "daily limit reached");
});

test("plan: hourly limit, max open, paper cash, paused", () => {
  const r = rule({ amount: 50, maxPerHour: 3, maxOpen: 2 });
  assert.equal(planSnipe(r, { ...ctx, lastHour: 3 }).ok, false);
  assert.equal(planSnipe(r, { ...ctx, open: 2 }).ok, false);
  assert.deepEqual(planSnipe(r, { ...ctx, cash: 30 }), { ok: true, size: 30, usd: 30 });
  assert.equal(planSnipe(r, { ...ctx, cash: 3 }).ok, false);
  assert.equal(planSnipe(rule({ enabled: false }), ctx).ok, false);
});

test("plan: wallet sizes in SOL and prices in dollars", () => {
  const r = rule({ mode: "wallet", amount: 0.05, dailyCap: 0.12 });
  assert.deepEqual(planSnipe(r, { ...ctx, cash: Infinity }), { ok: true, size: 0.05, usd: 10 });
  assert.deepEqual(planSnipe(r, { ...ctx, cash: Infinity, spentToday: 0.1 }), { ok: true, size: 0.02, usd: 4 });
  assert.equal(planSnipe(r, { ...ctx, cash: Infinity, spentToday: 0.115 }).ok, false);
});

test("usage counts today's spend, the last hour and open coins", () => {
  const r = rule({ amount: 50 });
  const day = utcDayStart(NOW);
  const buys = [
    { ruleId: "r1", status: "filled" as const, usd: 50, sol: 0, createdAt: NOW - 10 * 60_000, tokenId: "a" },
    { ruleId: "r1", status: "filled" as const, usd: 40, sol: 0, createdAt: NOW - 2 * 3_600_000, tokenId: "b" },
    { ruleId: "r1", status: "filled" as const, usd: 50, sol: 0, createdAt: day - 60_000, tokenId: "c" },
    { ruleId: "r1", status: "skipped" as const, usd: 0, sol: 0, createdAt: NOW, tokenId: "d" },
    { ruleId: "r2", status: "filled" as const, usd: 50, sol: 0, createdAt: NOW, tokenId: "e" },
  ];
  assert.deepEqual(usageOf(r, buys, new Set(["a", "c"]), NOW), { spentToday: 90, lastHour: 1, open: 2 });
  const w = rule({ id: "w", mode: "wallet" });
  const wb = [{ ruleId: "w", status: "pending" as const, usd: 10, sol: 0.05, createdAt: NOW - 1000, tokenId: "x" }];
  assert.deepEqual(usageOf(w, wb, new Set(), NOW), { spentToday: 0.05, lastHour: 1, open: 1 });
});

test("exits and summary", () => {
  assert.deepEqual(snipeExits({ stopLossPct: 40, takeProfitPct: 100 }, 1), { stop: 0.6, take: 2 });
  assert.deepEqual(snipeExits({ stopLossPct: 0, takeProfitPct: 0 }, 1), { stop: 0, take: 0 });
  assert.match(ruleSummary(rule()), /\$50 a buy · \$500\/day · safety 60\+ · launch check · under 10m/);
});
