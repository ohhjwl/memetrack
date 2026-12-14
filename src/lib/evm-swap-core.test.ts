import { test } from "node:test";
import assert from "node:assert/strict";
import { erc20, explainEvmError, feeEchoed, feePlan, fromUnits, gasWarningPct, NATIVE_TOKEN, quoteView, readUint, routesUrl, shareOf, toUnits } from "./evm-swap-core.ts";

const FEE_WALLET = "0x1234567890123456789012345678901234567890";
const TOKEN = "0x532f27101965dd16442e59d40670faf5ebb142e4";

test("units round trip", () => {
  assert.equal(toUnits("1.5", 18), 1_500_000_000_000_000_000n);
  assert.equal(toUnits("0.000000000000000000123", 18), 0n);
  assert.equal(toUnits("12", 6), 12_000_000n);
  assert.equal(toUnits(0.01, 18), 10_000_000_000_000_000n);
  assert.equal(fromUnits(1_500_000_000_000_000_000n, 18), 1.5);
  assert.throws(() => toUnits("1e5", 18));
});

test("share of a balance sells all with no dust at 100%", () => {
  assert.equal(shareOf(1001n, 1), 1001n);
  assert.equal(shareOf(1000n, 0.5), 500n);
  assert.equal(shareOf(1000n, 0), 0n);
});

test("fee plan needs a real wallet and a rate", () => {
  assert.deepEqual(feePlan(50, FEE_WALLET), { bps: 50, receiver: FEE_WALLET });
  assert.equal(feePlan(50, ""), null);
  assert.equal(feePlan(0, FEE_WALLET), null);
  assert.equal(feePlan(50, "notanaddress"), null);
});

test("route URL charges the fee in the native coin on both sides", () => {
  const fee = feePlan(50, FEE_WALLET);
  const buy = new URL(routesUrl({ kyberChain: "base", side: "buy", token: TOKEN, amountIn: 10n ** 16n, fee }));
  assert.equal(buy.pathname, "/base/api/v1/routes");
  assert.equal(buy.searchParams.get("tokenIn"), NATIVE_TOKEN);
  assert.equal(buy.searchParams.get("tokenOut"), TOKEN);
  assert.equal(buy.searchParams.get("chargeFeeBy"), "currency_in");
  assert.equal(buy.searchParams.get("feeAmount"), "50");
  assert.equal(buy.searchParams.get("isInBps"), "true");
  assert.equal(buy.searchParams.get("feeReceiver"), FEE_WALLET);
  const sell = new URL(routesUrl({ kyberChain: "bsc", side: "sell", token: TOKEN, amountIn: 5n, fee }));
  assert.equal(sell.searchParams.get("tokenIn"), TOKEN);
  assert.equal(sell.searchParams.get("tokenOut"), NATIVE_TOKEN);
  assert.equal(sell.searchParams.get("chargeFeeBy"), "currency_out");
  const free = new URL(routesUrl({ kyberChain: "bsc", side: "sell", token: TOKEN, amountIn: 5n, fee: null }));
  assert.equal(free.searchParams.get("feeAmount"), null);
});

test("fee echo check", () => {
  const fee = feePlan(50, FEE_WALLET);
  const base = { tokenIn: NATIVE_TOKEN, amountIn: "1", tokenOut: TOKEN, amountOut: "2" };
  assert.equal(feeEchoed({ ...base, extraFee: { feeAmount: "50", feeReceiver: FEE_WALLET.toUpperCase().replace("0X", "0x"), isInBps: true, chargeFeeBy: "currency_in" } }, fee), true);
  assert.equal(feeEchoed(base, fee), false);
  assert.equal(feeEchoed({ ...base, extraFee: { feeAmount: "10", feeReceiver: FEE_WALLET } }, fee), false);
});

test("quote view", () => {
  const view = quoteView(
    {
      tokenIn: NATIVE_TOKEN,
      amountIn: "10000000000000000",
      tokenOut: TOKEN,
      amountOut: "123450000000000000000",
      amountInUsd: "40",
      amountOutUsd: "39.6",
      gasUsd: "0.02",
      route: [[{ exchange: "uniswapv3" }, { exchange: "aerodrome" }], [{ exchange: "uniswapv3" }]],
    },
    18,
    100,
  );
  assert.equal(view.out, 123.45);
  assert.ok(Math.abs(view.minOut - 122.2155) < 1e-9);
  assert.ok(Math.abs(view.impactPct - 1) < 1e-9);
  assert.deepEqual(view.venues, ["uniswapv3", "aerodrome"]);
});

test("erc20 calldata", () => {
  assert.equal(erc20.balanceOf(FEE_WALLET), `0x70a08231000000000000000000000000${FEE_WALLET.slice(2)}`);
  assert.equal(erc20.approve(FEE_WALLET, 1n).slice(-1), "1");
  assert.equal(erc20.approve(FEE_WALLET, 1n).length, 2 + 8 + 64 + 64);
  assert.equal(readUint("0x0000000000000000000000000000000000000000000000000000000000000012"), 18n);
  assert.equal(readUint("0x"), 0n);
});

test("errors in plain words", () => {
  assert.equal(explainEvmError({ code: 4001, message: "User rejected the request." }).title, "Cancelled");
  assert.equal(explainEvmError(new Error("4008 route not found")).title, "No route");
  assert.equal(explainEvmError(new Error("insufficient funds for gas * price + value")).title, "Not enough balance");
  assert.equal(explainEvmError(new Error("Return amount is not enough")).title, "Price moved");
});

test("gas warning when the network fee is a real share of the trade", () => {
  assert.equal(gasWarningPct(0.5, 100), null);
  assert.equal(gasWarningPct(0, 100), null);
  assert.equal(gasWarningPct(3, 0), null);
  assert.equal(Math.round(gasWarningPct(3, 20) as number), 15);
  assert.ok((gasWarningPct(12, 10) as number) > 100);
});
