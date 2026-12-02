import test from "node:test";
import assert from "node:assert/strict";
import { historyFills, mergeWalletFills, solUsdFor, statusText, swapValueUsd, utcDay, type StoredSwap } from "./wallet-history-core.ts";
import { walletClosed } from "./pnl-calendar-core.ts";

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 10, 10, 12);
const SIG = (n: number) => `${"5".repeat(80)}${n}`;
const WALLET = "7".repeat(44);

const swap = (over: Partial<StoredSwap>): StoredSwap => ({
  signature: SIG(1),
  time: T0,
  side: "buy",
  mint: "Mint111111111111111111111111111111111111111",
  qty: 1000,
  sol: 1,
  stable: 0,
  symbol: "MEME",
  ...over,
});

test("utcDay uses the UTC calendar day", () => {
  assert.equal(utcDay(Date.UTC(2026, 0, 5, 23, 59)), "2026-01-05");
});

test("solUsdFor: exact day, then earlier, then later, then fallback", () => {
  const prices = new Map([
    ["2026-11-10", 150],
    ["2026-11-01", 120],
  ]);
  assert.equal(solUsdFor(prices, T0, 999), 150);
  assert.equal(solUsdFor(prices, T0 - 5 * DAY, 999), 120);
  assert.equal(solUsdFor(prices, T0 - 12 * DAY, 999), 120);
  assert.equal(solUsdFor(prices, T0 + 30 * DAY, 999), 999);
});

test("swapValueUsd: stables as-is, SOL at the day's price, coin-for-coin is 0", () => {
  const prices = new Map([["2026-11-10", 150]]);
  assert.equal(swapValueUsd({ sol: 0, stable: 42, time: T0 }, prices, 1), 42);
  assert.equal(swapValueUsd({ sol: 2, stable: 0, time: T0 }, prices, 1), 300);
  assert.equal(swapValueUsd({ sol: 0, stable: 0, time: T0 }, prices, 1), 0);
});

test("historyFills prices each swap and drops unvalued ones", () => {
  const prices = new Map([
    ["2026-11-10", 100],
    ["2026-11-12", 200],
  ]);
  const fills = historyFills(
    WALLET,
    [
      swap({ signature: SIG(1), side: "buy", qty: 1000, sol: 1 }),
      swap({ signature: SIG(2), side: "sell", qty: 1000, sol: 1, time: T0 + 2 * DAY }),
      swap({ signature: SIG(3), side: "buy", qty: 5, sol: 0, stable: 0 }),
    ],
    prices,
    50,
  );
  assert.equal(fills.length, 2);
  assert.equal(fills[0].side, "sell");
  assert.equal(fills[0].usd, 200);
  assert.equal(fills[0].price, 0.2);
  assert.equal(fills[0].tokenId, "solana:Mint111111111111111111111111111111111111111");
  assert.equal(fills[1].usd, 100);
  // Same SOL back, but SOL doubled: a $100 dollar gain on the calendar.
  const closed = walletClosed(fills);
  assert.equal(closed.length, 1);
  assert.ok(Math.abs(closed[0].pnl - 100) < 1e-9);
});

test("mergeWalletFills: chain copy wins, fresh device fills stay, stale ones of read wallets go", () => {
  const now = T0 + DAY;
  const chain = [{ signature: SIG(1), wallet: WALLET, time: T0, src: "chain" }];
  const local = [
    { signature: SIG(1), wallet: WALLET, time: T0, src: "device" },
    { signature: SIG(2), wallet: WALLET, time: now - 60_000, src: "device" },
    { signature: SIG(3), wallet: WALLET, time: now - DAY, src: "device" },
    { signature: SIG(4), wallet: "other", time: now - DAY, src: "device" },
  ];
  const merged = mergeWalletFills(local, chain, new Set([WALLET]), now);
  assert.deepEqual(
    merged.map((fill) => `${fill.signature.slice(-1)}:${fill.src}`).sort(),
    ["1:chain", "2:device", "4:device"],
  );
  // Without the wallet marked as read, nothing of the device is dropped but the duplicate.
  assert.equal(mergeWalletFills(local, chain, new Set(), now).length, 4);
});

test("statusText", () => {
  assert.equal(statusText(undefined), "Not read yet");
  assert.match(statusText({ done: false, capped: false, txSeen: 1200, swaps: 3, error: "" }), /Reading history… 1,200 transactions, 3 swaps/);
  assert.equal(statusText({ done: true, capped: false, txSeen: 10, swaps: 1, error: "" }), "Full history read, 1 swap");
  assert.match(statusText({ done: true, capped: true, txSeen: 20000, swaps: 9, error: "" }), /Latest 20,000/);
  assert.match(statusText({ done: false, capped: false, txSeen: 0, swaps: 0, error: "Solana RPC is busy" }), /Paused/);
});
