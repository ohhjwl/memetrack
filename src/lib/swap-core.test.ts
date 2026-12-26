import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AUTO_SLIPPAGE,
  autoSlippageBps,
  customErrorCode,
  effectiveSlippage,
  explainSwapError,
  fillFromTx,
  impactLevel,
  nextPriority,
  nextSlippage,
  parsePrioritySol,
  parseSlippagePercent,
  priorityFeeParam,
  priorityLabel,
  quoteView,
  readPriority,
  readSlippage,
  slippageLabel,
  stepStates,
  walletProblem,
  writePriority,
} from "./swap-core.ts";

const SOL = "So11111111111111111111111111111111111111112";

test("slippage setting reads old values, auto, and junk", () => {
  assert.equal(readSlippage(null), AUTO_SLIPPAGE);
  assert.equal(readSlippage("auto"), AUTO_SLIPPAGE);
  assert.equal(readSlippage("0"), AUTO_SLIPPAGE);
  assert.equal(readSlippage("150"), 150);
  assert.equal(readSlippage("300"), 300);
  assert.equal(readSlippage("99999"), 5000);
  assert.equal(readSlippage("3"), 10);
  assert.equal(readSlippage("abc"), AUTO_SLIPPAGE);
  assert.equal(slippageLabel(0), "Auto");
  assert.equal(slippageLabel(150), "1.5%");
  assert.equal(slippageLabel(1000), "10%");
  assert.equal(parseSlippagePercent("2.5%"), 250);
  assert.equal(parseSlippagePercent("0"), null);
  assert.equal(parseSlippagePercent("80"), 5000);
});

test("auto slippage grows with thin pools, size, speed and youth, within 1-15%", () => {
  const deep = autoSlippageBps({ liquidityUsd: 5_000_000, sizeUsd: 50 });
  const thin = autoSlippageBps({ liquidityUsd: 15_000, sizeUsd: 50 });
  const thinBig = autoSlippageBps({ liquidityUsd: 15_000, sizeUsd: 1_500 });
  const fast = autoSlippageBps({ liquidityUsd: 15_000, sizeUsd: 50, change5m: -20 });
  const fresh = autoSlippageBps({ liquidityUsd: 15_000, sizeUsd: 50, ageHours: 0.2 });
  assert.equal(deep, 150);
  assert.ok(thin > deep);
  assert.ok(thinBig > thin);
  assert.ok(fast > thin);
  assert.ok(fresh > thin);
  assert.equal(autoSlippageBps({ liquidityUsd: 1_000, sizeUsd: 100_000, change5m: 300, ageHours: 0 }), 1500);
  assert.ok(autoSlippageBps({ liquidityUsd: 0, sizeUsd: 0 }) >= 100);
  assert.equal(effectiveSlippage(300, { liquidityUsd: 1, sizeUsd: 1 }), 300);
  assert.equal(effectiveSlippage(0, { liquidityUsd: 5_000_000, sizeUsd: 50 }), 150);
});

test("retry with more slippage doubles, at least 3%, at most 50%", () => {
  assert.equal(nextSlippage(50), 300);
  assert.equal(nextSlippage(300), 600);
  assert.equal(nextSlippage(4000), 5000);
});

test("priority setting reads old lamport values and presets", () => {
  assert.equal(readPriority(null), "auto");
  assert.equal(readPriority("0"), "off");
  assert.equal(readPriority("turbo"), "turbo");
  assert.equal(readPriority("200000"), 200_000);
  assert.equal(readPriority("999999999"), 10_000_000);
  assert.equal(readPriority("-5"), "auto");
  assert.equal(writePriority("fast"), "fast");
  assert.equal(writePriority(50_000), "50000");
  assert.equal(priorityLabel(1_000_000), "0.001 SOL");
  assert.equal(priorityLabel("turbo"), "Turbo");
  assert.equal(parsePrioritySol("0.002 SOL"), 2_000_000);
  assert.equal(parsePrioritySol("x"), null);
});

test("priority becomes Jupiter's prioritizationFeeLamports", () => {
  assert.equal(priorityFeeParam("off"), undefined);
  assert.equal(priorityFeeParam(0), undefined);
  assert.equal(priorityFeeParam(250_000), 250_000);
  assert.deepEqual(priorityFeeParam("auto"), { priorityLevelWithMaxLamports: { priorityLevel: "medium", maxLamports: 500_000 } });
  assert.deepEqual(priorityFeeParam("fast"), { priorityLevelWithMaxLamports: { priorityLevel: "high", maxLamports: 2_000_000 } });
  assert.deepEqual(priorityFeeParam("turbo"), { priorityLevelWithMaxLamports: { priorityLevel: "veryHigh", maxLamports: 5_000_000 } });
  assert.equal(nextPriority("off"), "fast");
  assert.equal(nextPriority("fast"), "turbo");
  assert.equal(nextPriority("turbo"), "turbo");
  assert.equal(nextPriority(50_000), "fast");
});

test("custom program error codes are found in chain errors and logs", () => {
  assert.equal(customErrorCode('{"InstructionError":[3,{"Custom":6001}]}'), 6001);
  assert.equal(customErrorCode("Program failed: custom program error: 0x1771"), 6001);
  assert.equal(customErrorCode("custom program error: 0x1"), 1);
  assert.equal(customErrorCode("nothing"), null);
});

test("failures read as plain English with the right fix", () => {
  const cancel = explainSwapError("sign", new Error("User rejected the request."));
  assert.equal(cancel.title, "You cancelled in your wallet");
  assert.equal(cancel.fix, "none");
  assert.match(cancel.detail, /Nothing was swapped/);

  const slipChain = explainSwapError("chain", { InstructionError: [3, { Custom: 6001 }] }, { slippageBps: 300 });
  assert.equal(slipChain.title, "Price moved past your 3% slippage");
  assert.equal(slipChain.fix, "slippage");
  assert.match(slipChain.detail, /network fee/);

  const slipSim = explainSwapError("send", new Error("Simulation failed. custom program error: 0x1771"));
  assert.equal(slipSim.fix, "slippage");

  const poor = explainSwapError("send", new Error("Attempt to debit an account but found no record of a prior credit."));
  assert.equal(poor.title, "Not enough SOL");
  assert.equal(poor.fix, "sol");
  assert.equal(explainSwapError("chain", { InstructionError: [2, { Custom: 1 }] }).fix, "sol");

  const expired = explainSwapError("send", new Error("Blockhash not found"));
  assert.equal(expired.fix, "priority");

  assert.equal(explainSwapError("quote", "COULD_NOT_FIND_ANY_ROUTE").title, "No route for this coin right now");
  assert.equal(explainSwapError("quote", "TOKEN_NOT_TRADABLE").fix, "none");
  assert.equal(explainSwapError("quote", "HTTP 429").fix, "retry");
  assert.equal(explainSwapError("quote", "Jupiter did not answer").title, "Couldn't reach Jupiter");
  assert.equal(explainSwapError("wallet", "That browser wallet is not the one you selected.").title, "Wrong wallet in the browser");
  assert.equal(explainSwapError("wallet", "no-wallet").fix, "wallet");
  const odd = explainSwapError("chain", { InstructionError: [0, "InvalidAccountData"] });
  assert.equal(odd.title, "The swap failed on chain");
});

test("status steps follow the swap and mark where it broke", () => {
  assert.deepEqual(stepStates("quote"), ["active", "todo", "todo", "todo"]);
  assert.deepEqual(stepStates("send"), ["done", "done", "active", "todo"]);
  assert.deepEqual(stepStates("done"), ["done", "done", "done", "done"]);
  assert.deepEqual(stepStates("failed", "sign"), ["done", "error", "todo", "todo"]);
  assert.deepEqual(stepStates("failed", "confirm"), ["done", "done", "done", "error"]);
  assert.deepEqual(stepStates("unknown", "confirm"), ["done", "done", "done", "active"]);
});

test("quote view reads out, minimum, impact and route", () => {
  const view = quoteView(
    {
      outAmount: "123450000",
      otherAmountThreshold: "119746500",
      priceImpactPct: "0.0123",
      slippageBps: 300,
      routePlan: [{ swapInfo: { label: "Raydium" } }, { swapInfo: { label: "Raydium" } }, { swapInfo: { label: "Meteora DLMM" } }],
    },
    6,
  );
  assert.ok(view);
  assert.equal(view.out, 123.45);
  assert.equal(view.minOut, 119.7465);
  assert.equal(Number(view.impactPct.toFixed(2)), 1.23);
  assert.deepEqual(view.route, ["Raydium", "Meteora DLMM"]);
  assert.equal(quoteView({ outAmount: "0" }, 6), null);
  assert.equal(impactLevel(0.5), "ok");
  assert.equal(impactLevel(4), "warn");
  assert.equal(impactLevel(12), "high");
});

test("fill read from a landed buy and sell", () => {
  const owner = "Owner1111111111111111111111111111111111111";
  const mint = "Mint11111111111111111111111111111111111111";
  const buy = fillFromTx(
    {
      meta: {
        fee: 5_000,
        preBalances: [1_000_000_000, 0],
        postBalances: [894_995_000, 0],
        preTokenBalances: [],
        postTokenBalances: [{ owner, mint, uiTokenAmount: { amount: "2500000000", decimals: 6 } }],
      },
      transaction: { message: { accountKeys: [{ pubkey: owner }, "Other"] } },
    },
    owner,
    mint,
    SOL,
  );
  assert.deepEqual(buy, { token: 2500, sol: -0.105, networkFee: 0.000005 });

  const sell = fillFromTx(
    {
      meta: {
        fee: 5_000,
        preBalances: [100_000_000],
        postBalances: [299_995_000],
        preTokenBalances: [{ owner, mint, uiTokenAmount: { amount: "2500000000", decimals: 6 } }],
        postTokenBalances: [{ owner, mint, uiTokenAmount: { amount: "0", decimals: 6 } }],
      },
      transaction: { message: { accountKeys: [owner] } },
    },
    owner,
    mint,
    SOL,
  );
  assert.deepEqual(sell, { token: -2500, sol: 0.2, networkFee: 0.000005 });
  assert.equal(fillFromTx(null, owner, mint, SOL), null);
});

test("a swap refused before signing says so and offers no retry", () => {
  const err = explainSwapError("build", "MemeTrack stopped this transaction before signing: The transaction sends SOL somewhere other than your own wrapped SOL account.");
  assert.equal(err.title, "MemeTrack stopped this swap");
  assert.equal(err.fix, "none");
  assert.match(err.detail, /sends SOL somewhere other/);
  assert.match(err.detail, /Nothing was swapped/);
});

test("a launch the wallet didn't sign keeps the wallet's own error", () => {
  assert.equal(walletProblem(Object.assign(new Error("User rejected the request."), { code: 4001 })), "You cancelled in your wallet. Nothing was spent.");
  assert.match(walletProblem(Object.assign(new Error("Unexpected error"), { code: -32603 })), /It said: "Unexpected error \(-32603\)"/);
  assert.match(walletProblem({ code: -32603, message: "Unexpected error" }), /Unexpected error \(-32603\)/);
  assert.match(walletProblem(undefined), /gave no reason/);
});
