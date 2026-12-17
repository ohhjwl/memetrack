import { test } from "node:test";
import assert from "node:assert/strict";
import { money, pnl } from "./utils.ts";
import { compact } from "./coin-page-core.ts";

test("money never prints NaN or Infinity", () => {
  assert.equal(money(NaN), "—");
  assert.equal(money(Infinity), "—");
  assert.equal(money(-Infinity), "—");
  assert.equal(pnl(NaN), "—");
});

test("money rolls up a unit instead of showing 1000K / 1000M", () => {
  assert.equal(money(999_999.5), "$1.00M");
  assert.equal(money(999_999_999.99), "$1.00B");
  assert.equal(money(999.6), "$1.0K");
  assert.equal(money(999_960), "$1.00M");
  assert.equal(money(999_949), "$999.9K");
});

test("money keeps its usual shape", () => {
  assert.equal(money(0), "$0.00");
  assert.equal(money(0.5), "$0.50");
  assert.equal(money(12), "$12");
  assert.equal(money(1_234), "$1.2K");
  assert.equal(money(2_500_000), "$2.50M");
  assert.equal(money(-5), "-$5");
  assert.equal(money(3.2e9), "$3.20B");
});

test("a tiny loss is $0.00, not -$0.00", () => {
  assert.equal(money(-0.0004), "$0.00");
  assert.equal(pnl(-0.001), "+$0.00");
  assert.equal(pnl(-12.5), "-$12.50");
  assert.equal(pnl(0), "+$0.00");
});

test("compact rolls up too", () => {
  assert.equal(compact(999_999.5), "$1.00M");
  assert.equal(compact(12_300_000), "$12.3M");
  assert.equal(compact(0), "—");
});

test("usdShort rolls up and has no -$0", async () => {
  const { usdShort } = await import("./chain-core.ts");
  assert.equal(usdShort(999_999), "$1.0M");
  assert.equal(usdShort(999_999_999), "$1.0B");
  assert.equal(usdShort(1_500), "$1.5K");
  assert.equal(usdShort(25_000), "$25K");
  assert.equal(usdShort(-0.2), "$0");
  assert.equal(usdShort(-1_200_000), "-$1.2M");
  assert.equal(usdShort(NaN), "—");
});
