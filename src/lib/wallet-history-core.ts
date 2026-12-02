/**
 * Wallet history: pure helpers for turning a wallet's on-chain swaps into fills the P&L calendar,
 * Portfolio and chart can use. No imports, so node --test can load it directly.
 *
 * A swap read from the chain knows exactly how many coins moved and how much SOL or USDC/USDT paid
 * for them. SOL is turned into dollars at the SOL price of the swap's UTC day, so a buy and a sell
 * on the same day compare exactly, and older trades are valued at what SOL was worth then.
 */

/** Stop reading a wallet's history after this many transactions (bots and market makers have millions). */
export const HISTORY_TX_CAP = 20_000;
/** Most swaps sent to the browser per wallet (newest first). */
export const HISTORY_FILL_CAP = 8_000;

export type StoredSwap = {
  signature: string;
  time: number;
  side: "buy" | "sell";
  mint: string;
  qty: number;
  sol: number;
  stable: number;
  symbol: string;
};

/** Same shape as a device live fill, plus where it came from. */
export type HistoryFill = {
  id: string;
  time: number;
  wallet: string;
  tokenId: string;
  symbol: string;
  side: "buy" | "sell";
  price: number;
  usd: number;
  signature: string;
  source: "chain";
};

export type HistoryStatus = {
  address: string;
  done: boolean;
  capped: boolean;
  txSeen: number;
  swaps: number;
  /** Swaps added by this step. */
  added: number;
  /** Another request is reading this wallet right now. */
  busy: boolean;
  error: string;
  updatedAt: number;
};

const pad = (n: number) => String(n).padStart(2, "0");

/** UTC day key "YYYY-MM-DD" of a time in ms. */
export function utcDay(time: number) {
  const date = new Date(time);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/**
 * SOL price for a day: that day, else the closest earlier day within a week, else the closest
 * later day within a week, else the fallback (today's price).
 */
export function solUsdFor(prices: Map<string, number>, time: number, fallback: number) {
  const exact = prices.get(utcDay(time));
  if (exact && exact > 0) return exact;
  for (let back = 1; back <= 7; back += 1) {
    const hit = prices.get(utcDay(time - back * 86_400_000));
    if (hit && hit > 0) return hit;
  }
  for (let ahead = 1; ahead <= 7; ahead += 1) {
    const hit = prices.get(utcDay(time + ahead * 86_400_000));
    if (hit && hit > 0) return hit;
  }
  return fallback;
}

/** Dollar value of a stored swap, or 0 when it can't be valued (a coin-for-coin swap). */
export function swapValueUsd(swap: Pick<StoredSwap, "sol" | "stable" | "time">, prices: Map<string, number>, fallbackSolUsd: number) {
  if (swap.stable > 0) return swap.stable;
  if (swap.sol > 0) {
    const sol = solUsdFor(prices, swap.time, fallbackSolUsd);
    return sol > 0 ? swap.sol * sol : 0;
  }
  return 0;
}

/** Turn stored swaps into fills. Swaps with no dollar value are left out. */
export function historyFills(address: string, swaps: StoredSwap[], prices: Map<string, number>, fallbackSolUsd: number): HistoryFill[] {
  const out: HistoryFill[] = [];
  for (const swap of swaps) {
    if (!(swap.qty > 0)) continue;
    const usd = swapValueUsd(swap, prices, fallbackSolUsd);
    if (!(usd > 0)) continue;
    out.push({
      id: `c:${swap.signature.slice(0, 16)}`,
      time: swap.time,
      wallet: address,
      tokenId: `solana:${swap.mint}`,
      symbol: swap.symbol || `${swap.mint.slice(0, 4)}…`,
      side: swap.side,
      price: usd / swap.qty,
      usd,
      signature: swap.signature,
      source: "chain",
    });
  }
  return out.sort((a, b) => b.time - a.time);
}

type FillLike = { signature: string; wallet: string; time: number };

/** A device fill this old that the chain still doesn't show (failed or dropped swap) is let go. */
export const DEVICE_GRACE_MS = 10 * 60_000;

/**
 * Device fills plus chain fills, newest first. When the chain has a swap the device also logged,
 * the chain copy wins (exact amounts). For a wallet whose history is fully read, a device fill the
 * chain doesn't have is kept only for a few minutes (a swap just sent and not indexed yet), so a
 * failed swap doesn't count forever. Device fills of other wallets are kept as they are.
 */
export function mergeWalletFills<L extends FillLike, C extends FillLike>(
  local: L[],
  chain: C[],
  readWallets: ReadonlySet<string> = new Set(),
  now = Date.now(),
): Array<L | C> {
  const known = new Set(chain.map((fill) => fill.signature));
  const kept = local.filter((fill) => {
    if (fill.signature && known.has(fill.signature)) return false;
    if (readWallets.has(fill.wallet) && now - fill.time > DEVICE_GRACE_MS) return false;
    return true;
  });
  return [...chain, ...kept].sort((a, b) => b.time - a.time);
}

/** Short line about where a wallet's history read is at. */
export function statusText(status: Pick<HistoryStatus, "done" | "capped" | "txSeen" | "swaps" | "error"> | undefined) {
  if (!status) return "Not read yet";
  const tx = status.txSeen.toLocaleString("en-US");
  const swaps = `${status.swaps.toLocaleString("en-US")} swap${status.swaps === 1 ? "" : "s"}`;
  if (status.error && !status.done) return `Paused: ${status.error}`;
  if (!status.done) return `Reading history… ${tx} transactions, ${swaps} so far`;
  if (status.capped) return `Latest ${tx} transactions read, ${swaps}`;
  return `Full history read, ${swaps}`;
}

export function isSignature(value: unknown) {
  return typeof value === "string" && /^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(value);
}
