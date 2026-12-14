/**
 * Pure rules for wallet swaps on the EVM chains through the KyberSwap aggregator.
 * No I/O, so it is tested with node --test. The browser side is src/lib/evm-swap.ts.
 *
 * Buys spend the chain's native coin (ETH on Base, BNB on BNB Chain); sells receive it. The
 * platform fee is taken in that native coin either way: on the way in for a buy
 * (`chargeFeeBy=currency_in`) and on the way out for a sell (`currency_out`), paid by the
 * KyberSwap router straight to the fee wallet in the same transaction.
 */

export const KYBER_HOST = "https://aggregator-api.kyberswap.com";
/** KyberSwap's placeholder for the native coin. */
export const NATIVE_TOKEN = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
export const KYBER_CLIENT_ID = "memetrack";
/** KyberSwap caps slippage at 20%. */
export const MAX_SLIPPAGE_BPS = 2000;
export const MAX_UINT256 = (1n << 256n) - 1n;

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export function isAddress(value: unknown): value is string {
  return typeof value === "string" && ADDRESS.test(value);
}

/** "1.5" with 18 decimals → 1500000000000000000n. Rounds down past `decimals`. Throws on bad input. */
export function toUnits(amount: string | number, decimals: number): bigint {
  const text = typeof amount === "number" ? amount.toFixed(Math.min(20, Math.max(decimals, 0))) : amount.trim();
  if (!/^\d*\.?\d*$/.test(text) || text === "" || text === ".") throw new Error("Bad amount");
  const [whole, frac = ""] = text.split(".");
  const padded = (frac + "0".repeat(decimals)).slice(0, decimals);
  return BigInt(whole || "0") * 10n ** BigInt(decimals) + BigInt(padded || "0");
}

/** 1500000000000000000n with 18 decimals → 1.5 (a float, for display only). */
export function fromUnits(value: bigint | string, decimals: number): number {
  const big = typeof value === "bigint" ? value : BigInt(value || "0");
  const base = 10n ** BigInt(decimals);
  const whole = big / base;
  const frac = big % base;
  return Number(whole) + Number(frac) / Number(base);
}

/** A share (0–1) of a raw balance, rounded down. 1 sells it all, with no dust left. */
export function shareOf(balance: bigint, share: number): bigint {
  if (!(share > 0)) return 0n;
  if (share >= 1) return balance;
  return (balance * BigInt(Math.round(share * 10_000))) / 10_000n;
}

const pad = (hex: string) => hex.replace(/^0x/, "").toLowerCase().padStart(64, "0");

/** ERC-20 calldata. */
export const erc20 = {
  balanceOf: (owner: string) => `0x70a08231${pad(owner)}`,
  decimals: () => "0x313ce567",
  allowance: (owner: string, spender: string) => `0xdd62ed3e${pad(owner)}${pad(spender)}`,
  approve: (spender: string, amount: bigint) => `0x095ea7b3${pad(spender)}${amount.toString(16).padStart(64, "0")}`,
};

/** A uint256 eth_call answer ("0x…") as a bigint; 0 when empty. */
export function readUint(hex: unknown): bigint {
  if (typeof hex !== "string" || !/^0x[0-9a-fA-F]*$/.test(hex) || hex === "0x") return 0n;
  return BigInt(hex.length > 66 ? `0x${hex.slice(2, 66)}` : hex);
}

export function toHex(value: bigint | number): string {
  return `0x${BigInt(value).toString(16)}`;
}

export type FeePlan = { bps: number; receiver: string } | null;

/** The fee for a swap, or null when there is no fee wallet or the rate is 0. */
export function feePlan(bps: number, receiver: string | undefined | null): FeePlan {
  if (!(bps > 0) || !isAddress(receiver ?? "")) return null;
  return { bps: Math.min(200, Math.round(bps)), receiver: receiver as string };
}

/** The KyberSwap route URL for a buy (native → coin) or sell (coin → native). */
export function routesUrl(input: { kyberChain: string; side: "buy" | "sell"; token: string; amountIn: bigint; fee: FeePlan; origin?: string }): string {
  const params = new URLSearchParams({
    tokenIn: input.side === "buy" ? NATIVE_TOKEN : input.token,
    tokenOut: input.side === "buy" ? input.token : NATIVE_TOKEN,
    amountIn: input.amountIn.toString(),
    gasInclude: "true",
  });
  if (input.fee) {
    params.set("feeAmount", String(input.fee.bps));
    params.set("isInBps", "true");
    // Always in the native coin: taken from what goes in on a buy, from what comes out on a sell.
    params.set("chargeFeeBy", input.side === "buy" ? "currency_in" : "currency_out");
    params.set("feeReceiver", input.fee.receiver);
  }
  if (input.origin && isAddress(input.origin)) params.set("origin", input.origin);
  return `${KYBER_HOST}/${input.kyberChain}/api/v1/routes?${params.toString()}`;
}

export function buildUrl(kyberChain: string): string {
  return `${KYBER_HOST}/${kyberChain}/api/v1/route/build`;
}

export type RouteSummary = {
  tokenIn: string;
  amountIn: string;
  amountInUsd?: string;
  tokenOut: string;
  amountOut: string;
  amountOutUsd?: string;
  gasUsd?: string;
  extraFee?: { feeAmount?: string; chargeFeeBy?: string; isInBps?: boolean; feeReceiver?: string };
  route?: { pool?: string; exchange?: string }[][];
  [key: string]: unknown;
};

export type RoutesBody = { code?: number; message?: string; data?: { routeSummary?: RouteSummary; routerAddress?: string } };
export type BuildBody = { code?: number; message?: string; data?: { data?: string; routerAddress?: string; transactionValue?: string; amountOut?: string; gas?: string } };

/** True when KyberSwap echoed our fee back in the route, so the router will pay it. */
export function feeEchoed(summary: RouteSummary | undefined, fee: FeePlan): boolean {
  if (!fee || !summary?.extraFee) return false;
  const echo = summary.extraFee;
  return String(echo.feeReceiver ?? "").toLowerCase().includes(fee.receiver.toLowerCase()) && Number(echo.feeAmount) === fee.bps;
}

export type EvmQuoteView = {
  amountIn: bigint;
  amountOut: bigint;
  /** What comes out, in human units. */
  out: number;
  /** At least this, after slippage. */
  minOut: number;
  inUsd: number;
  outUsd: number;
  gasUsd: number;
  /** Value lost to the route vs the input, in %, from KyberSwap's USD figures (includes the fee). */
  impactPct: number;
  venues: string[];
};

export function quoteView(summary: RouteSummary, outDecimals: number, slippageBps: number): EvmQuoteView {
  const amountIn = BigInt(summary.amountIn || "0");
  const amountOut = BigInt(summary.amountOut || "0");
  const out = fromUnits(amountOut, outDecimals);
  const inUsd = Number(summary.amountInUsd) || 0;
  const outUsd = Number(summary.amountOutUsd) || 0;
  const venues = [...new Set((summary.route ?? []).flat().map((hop) => hop.exchange).filter((name): name is string => Boolean(name)))];
  return {
    amountIn,
    amountOut,
    out,
    minOut: out * (1 - slippageBps / 10_000),
    inUsd,
    outUsd,
    gasUsd: Number(summary.gasUsd) || 0,
    impactPct: inUsd > 0 && outUsd > 0 ? Math.max(0, ((inUsd - outUsd) / inUsd) * 100) : 0,
    venues,
  };
}

/** Default slippage for a meme swap: 1% for deep pools up to 10% for thin ones. */
export function evmAutoSlippageBps(liquidityUsd: number, sizeUsd: number): number {
  if (!(liquidityUsd > 0)) return 1000;
  const share = sizeUsd > 0 ? sizeUsd / liquidityUsd : 0;
  let bps = liquidityUsd >= 1_000_000 ? 100 : liquidityUsd >= 250_000 ? 200 : liquidityUsd >= 50_000 ? 400 : 800;
  if (share > 0.02) bps += 300;
  else if (share > 0.005) bps += 100;
  return Math.min(MAX_SLIPPAGE_BPS, bps);
}

export type SwapError = { title: string; detail: string };

/** Wallet, KyberSwap or chain errors in plain words. */
export function explainEvmError(error: unknown): SwapError {
  const raw = error as { code?: number | string; message?: string; shortMessage?: string } | null;
  const code = raw?.code;
  const text = String(raw?.shortMessage || raw?.message || error || "").toLowerCase();
  if (code === 4001 || code === "ACTION_REJECTED" || /user rejected|user denied|rejected the request|cancel/.test(text)) {
    return { title: "Cancelled", detail: "Nothing was sent." };
  }
  if (code === 4902 || /unrecognized chain|chain .*not added/.test(text)) return { title: "Network not in wallet", detail: "Add the network in your wallet, then try again." };
  if (/return amount is not enough|slippage|insufficient output|min.*return/.test(text)) return { title: "Price moved", detail: "The price moved past your slippage. Try again or raise slippage." };
  if (/insufficient funds|exceeds balance|not enough (eth|bnb|balance)/.test(text)) return { title: "Not enough balance", detail: "The wallet needs the amount plus a little for gas." };
  if (/4008|route not found|no eligible pool|4010|4011|token.*not found/.test(text)) return { title: "No route", detail: "KyberSwap found no pool for this coin. It may not be tradable yet." };
  if (/transfer_from_failed|transferfrom|honeypot|transfer failed/.test(text)) return { title: "Coin blocked the transfer", detail: "The coin's contract refused the trade. It may be a honeypot or have a trading limit." };
  if (/429|rate limit|too many/.test(text)) return { title: "Busy", detail: "Too many requests right now. Try again in a few seconds." };
  if (/reverted|execution reverted|status 0|failed on chain/.test(text)) return { title: "Failed on chain", detail: "The swap reverted. Nothing was swapped, but gas was used." };
  if (/network|fetch|timeout|timed out/.test(text)) return { title: "Network error", detail: "Couldn't reach the swap service. Check your connection." };
  return { title: "Swap failed", detail: raw?.shortMessage || raw?.message || "Something went wrong." };
}

/**
 * Network fee as a share of the trade, in %, when it is big enough to mention (5%+). Mainnet gas
 * can eat a small buy, so the ticket says so before the wallet asks. Null when it's small or unknown.
 */
export function gasWarningPct(gasUsd: number, tradeUsd: number): number | null {
  if (!(gasUsd > 0) || !(tradeUsd > 0)) return null;
  const pct = (gasUsd / tradeUsd) * 100;
  return pct >= 5 ? pct : null;
}
