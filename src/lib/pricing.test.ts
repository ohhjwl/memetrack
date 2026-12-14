import { test } from "node:test";
import assert from "node:assert/strict";
import { PLANS, TERMS, effectivePlan, isPlanId, isTermId, moneyExact, periodPrice } from "./pricing.ts";

test("term discounts", () => {
  const byId = Object.fromEntries(TERMS.map((t) => [t.id, t]));
  assert.equal(periodPrice(10, byId.month), 10);
  assert.equal(periodPrice(10, byId.quarter), 27);
  assert.equal(periodPrice(10, byId.half), 51);
  assert.equal(periodPrice(10, byId.year), 96);
  // never more than paying monthly
  for (const plan of PLANS) for (const term of TERMS) assert.ok(periodPrice(plan.monthly, term) <= plan.monthly * term.months + 1e-9);
});

test("prices round to cents", () => {
  for (const plan of PLANS) for (const term of TERMS) {
    const p = periodPrice(plan.monthly, term);
    assert.equal(Math.round(p * 100) / 100, p);
  }
});

test("ids", () => {
  assert.equal(isPlanId("desk"), true);
  assert.equal(isPlanId("pro"), false);
  assert.equal(isTermId("year"), true);
  assert.equal(isTermId("week"), false);
});

test("a free plan is free", () => {
  assert.ok(PLANS.every((p) => p.monthly > 0), "every listed plan costs something");
  assert.equal(effectivePlan("free", false), "free");
});

test("money text", () => {
  assert.equal(moneyExact(27), "$27");
  assert.equal(moneyExact(26.5), "$26.50");
});
