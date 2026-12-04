import { test } from "node:test";
import assert from "node:assert/strict";
import { fromGoPlus, ownerRenounced, pickGoPlus } from "./evm-safety-core.ts";

const clean = {
  is_open_source: "1",
  is_proxy: "0",
  is_mintable: "0",
  owner_address: "0x0000000000000000000000000000000000000000",
  is_honeypot: "0",
  cannot_sell_all: "0",
  buy_tax: "0",
  sell_tax: "0",
  transfer_pausable: "0",
  is_blacklisted: "0",
  holder_count: "4342",
  holders: [
    { address: "0x000000000000000000000000000000000000dead", percent: "0.30", is_contract: 0, is_locked: 0 },
    { address: "0xpool", percent: "0.10", is_contract: 1, is_locked: 0 },
    { address: "0xwhale", percent: "0.04", is_contract: 0, is_locked: 0 },
  ],
  lp_holders: [
    { address: "0x000000000000000000000000000000000000dead", percent: "0.95", is_locked: 0 },
    { address: "0xsomeone", percent: "0.05", is_locked: 0 },
  ],
  creator_address: "0xdev",
  creator_percent: "0.01",
};

test("renounced owner", () => {
  assert.ok(ownerRenounced(""));
  assert.ok(ownerRenounced(undefined));
  assert.ok(ownerRenounced("0x0000000000000000000000000000000000000000"));
  assert.ok(!ownerRenounced("0x1234567890123456789012345678901234567890"));
});

test("a clean coin reads Good, with burned LP counted as locked and pools left out of wallets", () => {
  const report = fromGoPlus(clean);
  assert.equal(report.label, "Good");
  assert.equal(report.mintOn, false);
  assert.equal(report.freezeOn, false);
  assert.equal(Math.round(report.locked ?? 0), 95);
  assert.equal(report.totalHolders, 4342);
  assert.deepEqual(report.wallets?.map((row) => row.address), ["0xwhale"]);
  assert.equal(report.devPct, 1);
  assert.deepEqual(report.tax, { buy: 0, sell: 0 });
  assert.equal(report.honeypot, false);
});

test("a honeypot is Bad", () => {
  const report = fromGoPlus({ ...clean, is_honeypot: "1" });
  assert.equal(report.label, "Bad");
  assert.equal(report.honeypot, true);
  assert.ok(report.dangers?.some((name) => name.startsWith("Honeypot")));
});

test("high sell tax and live owner powers are flagged", () => {
  const report = fromGoPlus({ ...clean, owner_address: "0x1234567890123456789012345678901234567890", sell_tax: "0.25", is_mintable: "1", transfer_pausable: "1" });
  assert.equal(report.mintOn, true);
  assert.equal(report.freezeOn, true);
  assert.ok(report.dangers?.includes("Sell tax 25%"));
  assert.notEqual(report.label, "Good");
});

test("owner powers don't count once ownership is renounced", () => {
  const report = fromGoPlus({ ...clean, is_mintable: "1", transfer_pausable: "1" });
  assert.equal(report.mintOn, false);
  assert.equal(report.freezeOn, false);
});

test("empty answer is Unknown, and rows are picked by lower-case address", () => {
  assert.equal(fromGoPlus(null).label, "Unknown");
  const body = { code: 1, result: { "0xabcdef": { holder_count: "5" } } };
  assert.equal(pickGoPlus(body, "0xABCDEF")?.holder_count, "5");
});
