import { test } from "node:test";
import assert from "node:assert/strict";
import { SOL_MINT, USDC_MINT, buyAlertText, buyPassesAlert, cleanLabel, isWalletAddress, parseSwap, swapUsd, type ParsedTx } from "./wallet-tracker-core.ts";

const OWNER = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const POOL = "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1";
const COIN = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const OTHER = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";

function bal(mint: string, owner: string, ui: number, accountIndex = 1) {
  return { accountIndex, mint, owner, uiTokenAmount: { uiAmount: ui, uiAmountString: String(ui) } };
}

function tx(opts: { solPre?: number; solPost?: number; pre?: ReturnType<typeof bal>[]; post?: ReturnType<typeof bal>[]; err?: unknown; fee?: number }): ParsedTx {
  return {
    blockTime: 1_700_000_000,
    meta: {
      err: opts.err ?? null,
      fee: opts.fee ?? 5000,
      preBalances: [Math.round((opts.solPre ?? 10) * 1e9), 0],
      postBalances: [Math.round((opts.solPost ?? 10) * 1e9) - (opts.fee ?? 5000), 0],
      preTokenBalances: opts.pre ?? [],
      postTokenBalances: opts.post ?? [],
    },
    transaction: { message: { accountKeys: [{ pubkey: OWNER }, { pubkey: POOL }] } },
  };
}

test("SOL into a coin reads as a buy with SOL paid", () => {
  const swap = parseSwap(tx({ solPre: 10, solPost: 8.5, pre: [bal(COIN, POOL, 1e9)], post: [bal(COIN, OWNER, 250_000), bal(COIN, POOL, 1e9 - 250_000)] }), OWNER, "sig1");
  assert.ok(swap);
  assert.equal(swap.side, "buy");
  assert.equal(swap.mint, COIN);
  assert.equal(swap.qty, 250_000);
  assert.ok(Math.abs(swap.sol - 1.5) < 1e-9);
  assert.equal(swap.time, 1_700_000_000_000);
});

test("coin into SOL reads as a sell with SOL received", () => {
  const swap = parseSwap(tx({ solPre: 1, solPost: 3, pre: [bal(COIN, OWNER, 1000)], post: [bal(COIN, OWNER, 0)] }), OWNER, "sig2");
  assert.ok(swap);
  assert.equal(swap.side, "sell");
  assert.equal(swap.qty, 1000);
  assert.ok(Math.abs(swap.sol - 2) < 1e-9);
});

test("USDC into a coin is a buy paid in stablecoin", () => {
  const swap = parseSwap(tx({ pre: [bal(USDC_MINT, OWNER, 500)], post: [bal(USDC_MINT, OWNER, 300), bal(COIN, OWNER, 42)] }), OWNER, "sig3");
  assert.ok(swap);
  assert.equal(swap.side, "buy");
  assert.equal(swap.stable, 200);
  assert.equal(swap.sol, 0);
  assert.equal(swapUsd(swap, 150, 1), 200);
});

test("wrapped SOL counts as SOL", () => {
  const swap = parseSwap(tx({ pre: [bal(SOL_MINT, OWNER, 2)], post: [bal(SOL_MINT, OWNER, 0.5), bal(COIN, OWNER, 10)] }), OWNER, "sig4");
  assert.ok(swap);
  assert.equal(swap.side, "buy");
  assert.ok(Math.abs(swap.sol - 1.5) < 1e-9);
});

test("a coin arriving with no payment (transfer, airdrop) is not a trade", () => {
  assert.equal(parseSwap(tx({ post: [bal(COIN, OWNER, 1000)] }), OWNER, "sig5"), null);
  // Only the account-rent sized SOL change: still not a buy.
  assert.equal(parseSwap(tx({ solPre: 1, solPost: 0.998, post: [bal(COIN, OWNER, 1000)] }), OWNER, "sig5b"), null);
});

test("coin for coin reads as a buy of the coin received", () => {
  const swap = parseSwap(tx({ pre: [bal(OTHER, OWNER, 50)], post: [bal(OTHER, OWNER, 0), bal(COIN, OWNER, 9)] }), OWNER, "sig6");
  assert.ok(swap);
  assert.equal(swap.side, "buy");
  assert.equal(swap.mint, COIN);
});

test("failed transactions and other owners are ignored", () => {
  assert.equal(parseSwap(tx({ err: { InstructionError: [0, "x"] }, solPre: 10, solPost: 9, post: [bal(COIN, OWNER, 5)] }), OWNER, "sig7"), null);
  assert.equal(parseSwap(tx({ solPre: 10, solPost: 9, post: [bal(COIN, POOL, 5)] }), OWNER, "sig8"), null);
  assert.equal(parseSwap(null, OWNER, "sig9"), null);
});

test("swapUsd prices SOL buys at the SOL price", () => {
  assert.equal(swapUsd({ sol: 2, stable: 0, qty: 100 }, 150, 0), 300);
  assert.equal(swapUsd({ sol: 0, stable: 0, qty: 100 }, 150, 0.5), 50);
});

test("alert rule respects the minimum size", () => {
  assert.equal(buyPassesAlert({ alertBuys: true, minUsd: 0 }, 1), true);
  assert.equal(buyPassesAlert({ alertBuys: true, minUsd: 500 }, 499), false);
  assert.equal(buyPassesAlert({ alertBuys: true, minUsd: 500 }, 500), true);
  assert.equal(buyPassesAlert({ alertBuys: false, minUsd: 0 }, 1e6), false);
});

test("alert text names the wallet, coin, size and MC", () => {
  const text = buyAlertText({ label: "Whale", address: OWNER, symbol: "BONK", sol: 2.5, stable: 0, usd: 375, marketCap: 1_200_000 });
  assert.equal(text.title, "Whale bought BONK");
  assert.equal(text.body, "2.50 SOL (~$375) · MC $1.20M");
  const anon = buyAlertText({ label: "", address: OWNER, symbol: "X", sol: 0, stable: 0, usd: 0, marketCap: 0 });
  assert.equal(anon.title, "7xKX…gAsU bought X");
  assert.equal(anon.body, "New buy");
});

test("address and label checks", () => {
  assert.equal(isWalletAddress(OWNER), true);
  assert.equal(isWalletAddress("0x1234"), false);
  assert.equal(cleanLabel("  <b>Smart   money</b> wallet that is long  "), "bSmart money/b wallet th");
});
