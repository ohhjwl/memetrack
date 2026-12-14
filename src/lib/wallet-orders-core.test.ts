import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BUY_PROMPT_MS,
  MAX_REARMS,
  SELL_PROMPT_MS,
  awaitingApproval,
  cleanNewWalletOrder,
  hitNote,
  sellRaw,
  stepOrder,
  trailTrigger,
  walletOrderLabel,
  walletOrderProblem,
} from "./wallet-orders-core.ts";

const WALLET = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const NOW = 1_800_000_000_000;

const base = {
  status: "armed" as const,
  side: "sell" as const,
  above: false,
  triggerPrice: 1,
  trailPct: null,
  peakPrice: null,
  promptUntil: null,
  rearms: 0,
  expiresAt: null,
};

test("labels", () => {
  assert.equal(walletOrderLabel({ side: "sell", kind: "stop", trailPct: null }), "Stop loss");
  assert.equal(walletOrderLabel({ side: "sell", kind: "stop", trailPct: 10 }), "Trailing stop");
  assert.equal(walletOrderLabel({ side: "sell", kind: "limit", trailPct: null }), "Take profit");
  assert.equal(walletOrderLabel({ side: "buy", kind: "stop", trailPct: null }), "Breakout buy");
  assert.equal(walletOrderLabel({ side: "buy", kind: "limit", trailPct: null }), "Limit buy");
});

test("stop loss triggers at or below, not above", () => {
  assert.deepEqual(stepOrder(base, 1.2, NOW), { type: "none" });
  assert.deepEqual(stepOrder(base, 1, NOW), { type: "trigger", price: 1, promptUntil: NOW + SELL_PROMPT_MS });
  assert.equal(stepOrder(base, 0.5, NOW).type, "trigger");
  assert.deepEqual(stepOrder(base, 0, NOW), { type: "none" });
});

test("take profit and breakout trigger above; buys get the short prompt", () => {
  assert.equal(stepOrder({ ...base, above: true }, 0.9, NOW).type, "none");
  assert.equal(stepOrder({ ...base, above: true }, 1.1, NOW).type, "trigger");
  const buy = stepOrder({ ...base, side: "buy", above: true }, 1.1, NOW);
  assert.deepEqual(buy, { type: "trigger", price: 1.1, promptUntil: NOW + BUY_PROMPT_MS });
});

test("armed order past expiry expires", () => {
  assert.deepEqual(stepOrder({ ...base, expiresAt: NOW - 1 }, 0.5, NOW), { type: "expire" });
});

test("trailing stop follows the peak up and fires on the pullback", () => {
  const t = { ...base, triggerPrice: 0.9, trailPct: 10, peakPrice: 1 };
  // New high: trigger moves up.
  assert.deepEqual(stepOrder(t, 2, NOW), { type: "trail", peak: 2, trigger: trailTrigger(2, 10) });
  // Small dip, above trigger: nothing.
  assert.deepEqual(stepOrder({ ...t, peakPrice: 2 }, 1.85, NOW), { type: "none" });
  // 10% off the peak: fires.
  assert.equal(stepOrder({ ...t, peakPrice: 2 }, 1.8, NOW).type, "trigger");
  assert.equal(trailTrigger(2, 10), 1.8);
  assert.equal(trailTrigger(0, 10), 0);
});

test("unanswered sell re-arms until the limit, then is missed", () => {
  const hit = { ...base, status: "triggered" as const, promptUntil: NOW - 1 };
  assert.deepEqual(stepOrder({ ...hit, promptUntil: NOW + 1000 }, 0.5, NOW), { type: "none" });
  assert.deepEqual(stepOrder(hit, 0.5, NOW), { type: "rearm" });
  assert.equal(stepOrder({ ...hit, rearms: MAX_REARMS }, 0.5, NOW).type, "miss");
  assert.equal(stepOrder({ ...hit, expiresAt: NOW - 5 }, 0.5, NOW).type, "expire");
});

test("unanswered buy is missed at once", () => {
  assert.deepEqual(stepOrder({ ...base, side: "buy", status: "triggered", promptUntil: NOW - 1 }, 1, NOW), { type: "miss", reason: "not approved in time" });
});

test("finished orders do nothing", () => {
  for (const status of ["filled", "cancelled", "expired", "missed", "failed", "sending"] as const) {
    assert.deepEqual(stepOrder({ ...base, status }, 0.1, NOW), { type: "none" });
  }
});

test("placement problems", () => {
  const stop = { side: "sell" as const, kind: "stop" as const, trailPct: null, sol: 0, fraction: 1 };
  assert.equal(walletOrderProblem(stop, 0.5, 1), "");
  assert.match(walletOrderProblem(stop, 1.5, 1), /below/);
  assert.match(walletOrderProblem({ ...stop, fraction: 0 }, 0.5, 1), /how much/);
  assert.equal(walletOrderProblem({ ...stop, trailPct: 10 }, 0, 1), "");
  const tp = { ...stop, kind: "limit" as const };
  assert.match(walletOrderProblem(tp, 0.5, 1), /above/);
  const buy = { side: "buy" as const, kind: "stop" as const, trailPct: null, sol: 0.1, fraction: 0 };
  assert.equal(walletOrderProblem(buy, 2, 1), "");
  assert.match(walletOrderProblem({ ...buy, sol: 0.001 }, 2, 1), /Minimum/);
  assert.match(walletOrderProblem({ ...buy, kind: "limit" }, 2, 1), /below/);
  assert.match(walletOrderProblem(buy, 2, 0), /live price/);
});

test("cleanNewWalletOrder validates and clamps", () => {
  assert.equal(cleanNewWalletOrder(null), null);
  assert.equal(cleanNewWalletOrder({ wallet: "nope", mint: MINT, side: "sell", kind: "stop", target: 1 }), null);
  assert.equal(cleanNewWalletOrder({ wallet: WALLET, mint: MINT, side: "hold", kind: "stop", target: 1 }), null);
  assert.equal(cleanNewWalletOrder({ wallet: WALLET, mint: MINT, side: "sell", kind: "stop", target: 0 }), null);
  const ok = cleanNewWalletOrder({ wallet: WALLET, mint: MINT, symbol: "<b>BONK</b>", side: "sell", kind: "limit", target: 2, fraction: 3, expiresDays: 900, stop: { target: 0.5, metric: "mcap" }, source: "evil" });
  assert.ok(ok);
  assert.equal(ok.tokenId, `solana:${MINT}`);
  assert.equal(ok.symbol, "bBONK/b");
  assert.equal(ok.fraction, 1);
  assert.equal(ok.expiresDays, 90);
  assert.equal(ok.source, "ticket");
  assert.deepEqual(ok.stop, { metric: "mcap", target: 0.5 });
  const trail = cleanNewWalletOrder({ wallet: WALLET, mint: MINT, side: "sell", kind: "stop", trailPct: 12.4, fraction: 0.5 });
  assert.equal(trail?.trailPct, 12);
  assert.equal(trail?.target, 0);
  // Trailing only on stop losses.
  assert.equal(cleanNewWalletOrder({ wallet: WALLET, mint: MINT, side: "buy", kind: "stop", trailPct: 10, target: 1, sol: 0.1 })?.trailPct, null);
  const buy = cleanNewWalletOrder({ wallet: WALLET, mint: MINT, side: "buy", kind: "limit", target: 1, sol: 0.1234567, fraction: 1 });
  assert.equal(buy?.sol, 0.123457);
  assert.equal(buy?.fraction, 0);
  assert.equal(buy?.stop, null);
});

test("sellRaw takes the share of the bag", () => {
  assert.equal(sellRaw("1000000", 1), "1000000");
  assert.equal(sellRaw("1000000", 0.999), "1000000");
  assert.equal(sellRaw("1000000", 0.25), "250000");
  assert.equal(sellRaw("0", 0.5), "0");
  assert.equal(sellRaw("abc", 0.5), "0");
  assert.equal(sellRaw("1000", 0), "0");
});

test("hit note and approval window", () => {
  const note = hitNote({ side: "sell", kind: "stop", trailPct: null, symbol: "BONK", sol: 0, fraction: 0.5, rearms: 1 }, "$0.01");
  assert.match(note.title, /Stop loss hit: BONK \(reminder\)/);
  assert.match(note.body, /sell 50% of your BONK/);
  assert.equal(awaitingApproval({ status: "triggered", promptUntil: NOW + 1 }, NOW), true);
  assert.equal(awaitingApproval({ status: "triggered", promptUntil: NOW - 1 }, NOW), false);
  assert.equal(awaitingApproval({ status: "armed", promptUntil: null }, NOW), false);
});
