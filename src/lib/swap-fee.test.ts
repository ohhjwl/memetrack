import { test } from "node:test";
import assert from "node:assert/strict";
import { feePercentLabel, parseFeeBps } from "./swap-fee.ts";

test("fee rate defaults to 0.5%", () => {
  assert.equal(parseFeeBps(undefined), 50);
  assert.equal(parseFeeBps(""), 50);
  assert.equal(parseFeeBps("abc"), 50);
});

test("fee rate reads the setting and stays in range", () => {
  assert.equal(parseFeeBps("25"), 25);
  assert.equal(parseFeeBps(" 0 "), 0);
  assert.equal(parseFeeBps("-5"), 0);
  assert.equal(parseFeeBps("5000"), 200);
  assert.equal(parseFeeBps("12.6"), 13);
});

test("fee label", () => {
  assert.equal(feePercentLabel(50), "0.5%");
  assert.equal(feePercentLabel(25), "0.25%");
  assert.equal(feePercentLabel(100), "1%");
  assert.equal(feePercentLabel(5), "0.05%");
});
