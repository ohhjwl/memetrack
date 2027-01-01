import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanNewOrder, crossed, distancePct, firesAbove, guessMetric, orderLabel, orderProblem, parseAmount, triggerPriceOf } from "./orders-core.ts";

test("direction by side and kind", () => {
  assert.equal(firesAbove("buy", "limit"), false);
  assert.equal(firesAbove("buy", "stop"), true);
  assert.equal(firesAbove("sell", "limit"), true);
  assert.equal(firesAbove("sell", "stop"), false);
  assert.equal(orderLabel({ side: "sell", kind: "stop" }), "Stop loss");
  assert.equal(orderLabel({ side: "sell", kind: "limit" }), "Take profit");
  assert.equal(orderLabel({ side: "buy", kind: "limit" }), "Limit buy");
});

test("parseAmount reads k/m/b and $", () => {
  assert.equal(parseAmount("50k"), 50_000);
  assert.equal(parseAmount("$1.2M"), 1_200_000);
  assert.equal(parseAmount("2b"), 2e9);
  assert.equal(parseAmount("0.00042"), 0.00042);
  assert.equal(parseAmount("abc"), 0);
  assert.equal(parseAmount(""), 0);
});

test("market cap target becomes a price with the same supply", () => {
  // price 0.001, mcap 1m -> supply 1b; 2m mcap -> price 0.002
  assert.equal(triggerPriceOf("mcap", 2_000_000, 0.001, 1_000_000), 0.002);
  assert.equal(triggerPriceOf("price", 0.5, 0.001, 1_000_000), 0.5);
  assert.equal(triggerPriceOf("mcap", 2_000_000, 0, 1_000_000), 0);
  assert.equal(guessMetric(2_000_000, 0.001, 1_000_000), "mcap");
  assert.equal(guessMetric(0.0015, 0.001, 1_000_000), "price");
});

test("crossed and distance", () => {
  assert.equal(crossed({ above: true, triggerPrice: 2 }, 2), true);
  assert.equal(crossed({ above: true, triggerPrice: 2 }, 1.9), false);
  assert.equal(crossed({ above: false, triggerPrice: 1 }, 0.99), true);
  assert.equal(crossed({ above: false, triggerPrice: 1 }, 0), false);
  assert.equal(Math.round(distancePct(1.5, 1)), 50);
});

test("orders must sit on the right side of the price", () => {
  const size = { usd: 100, fraction: 1 };
  assert.equal(orderProblem("sell", "limit", 2, 1, size), "");
  assert.match(orderProblem("sell", "limit", 0.9, 1, size), /above/);
  assert.equal(orderProblem("sell", "stop", 0.7, 1, size), "");
  assert.match(orderProblem("sell", "stop", 1.1, 1, size), /below/);
  assert.equal(orderProblem("buy", "limit", 0.8, 1, size), "");
  assert.match(orderProblem("buy", "stop", 0.8, 1, size), /above/);
  assert.match(orderProblem("buy", "limit", 0.8, 1, { usd: 2, fraction: 0 }), /Minimum/);
  assert.match(orderProblem("sell", "limit", 2, 1, { usd: 0, fraction: 0 }), /how much/);
});

test("cleanNewOrder validates and keeps a bracket only on take profits", () => {
  const base = { chain: "solana", address: "So11111111111111111111111111111111111111112", symbol: "SOL", target: 2, seenPrice: 1, seenMcap: 0 };
  const tp = cleanNewOrder({ ...base, side: "sell", kind: "limit", metric: "price", fraction: 0.5, stop: { metric: "price", target: 0.5 } });
  assert.ok(tp);
  assert.equal(tp.tokenId, `solana:${base.address}`);
  assert.deepEqual(tp.stop, { metric: "price", target: 0.5 });
  assert.equal(tp.usd, 0);
  assert.equal(tp.expiresDays, 30);
  const buy = cleanNewOrder({ ...base, side: "buy", kind: "limit", usd: 50.555, fraction: 1, stop: { target: 1 }, expiresDays: 400 });
  assert.ok(buy);
  assert.equal(buy.stop, null);
  assert.equal(buy.fraction, 0);
  assert.equal(buy.usd, 50.56);
  assert.equal(buy.expiresDays, 90);
  // A trailing stop needs no target, and only a sell stop can trail.
  assert.equal(cleanNewOrder({ ...base, target: 0, side: "sell", kind: "stop", fraction: 1, trailPct: 15 })?.trailPct, 15);
  assert.equal(cleanNewOrder({ ...base, side: "sell", kind: "limit", fraction: 1, trailPct: 15 })?.trailPct, null);
  assert.equal(cleanNewOrder({ ...base, target: 0, side: "sell", kind: "stop", fraction: 1 }), null);
  assert.equal(cleanNewOrder({ ...base, chain: "doge", side: "buy", kind: "limit" }), null);
  assert.equal(cleanNewOrder({ ...base, side: "hold", kind: "limit" }), null);
});
