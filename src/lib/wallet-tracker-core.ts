/**
 * Wallet tracker: pure helpers shared by the browser and the server.
 * No imports, so node --test can load it directly.
 */

export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";

/** Mints that count as "money" in a swap, not as the coin being traded. */
const QUOTES = new Set([SOL_MINT, USDC_MINT, USDT_MINT]);
const STABLES = new Set([USDC_MINT, USDT_MINT]);

/** Ignore SOL moves smaller than this (fees, rent, priority tips). */
const SOL_DUST = 0.002;

export const MAX_FOLLOWS = 25;

export function isWalletAddress(value: string) {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value.trim());
}

export function cleanLabel(value: unknown) {
  return String(value ?? "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 24);
}

export type WalletTrade = {
  /** Transaction signature. */
  id: string;
  time: number;
  side: "buy" | "sell";
  mint: string;
  /** Coin amount bought or sold. */
  qty: number;
  /** SOL paid (buy) or received (sell). 0 when the swap used USDC/USDT. */
  sol: number;
  /** Stablecoin paid or received, when the swap used USDC/USDT. */
  stable: number;
  /** Filled in by the server from live prices. */
  symbol: string;
  name: string;
  image?: string;
  usd: number;
  price: number;
  marketCap: number;
  liquidity: number;
  pair: string;
};

export type WalletHolding = {
  mint: string;
  qty: number;
  symbol: string;
  name: string;
  image?: string;
  price: number;
  usd: number;
  marketCap: number;
  liquidity: number;
  change24: number;
  pair: string;
};

export type WalletProfile = {
  address: string;
  sol: number;
  solUsd: number;
  /** Value of everything priced, SOL included. */
  totalUsd: number;
  holdings: WalletHolding[];
  /** Token accounts that had no market price (dust, NFTs, dead coins). */
  unpriced: number;
  trades: WalletTrade[];
  /** Signature to pass as `before` for older trades, or "" at the end. */
  more: string;
  checkedAt: number;
};

export type FollowedWallet = {
  address: string;
  label: string;
  alertBuys: boolean;
  /** Only alert on buys worth at least this many dollars. 0 = every buy. */
  minUsd: number;
};

// ------------------------------------------------------------ parsing

type TokenBal = { accountIndex?: number; mint?: string; owner?: string; uiTokenAmount?: { uiAmount?: number | null; uiAmountString?: string } };
type Key = string | { pubkey?: string };

/** The jsonParsed shape of getTransaction, only the parts we read. */
export type ParsedTx = {
  blockTime?: number | null;
  meta?: {
    err?: unknown;
    fee?: number;
    preBalances?: number[];
    postBalances?: number[];
    preTokenBalances?: TokenBal[];
    postTokenBalances?: TokenBal[];
  } | null;
  transaction?: { message?: { accountKeys?: Key[] } };
};

function amount(row: TokenBal) {
  const ui = row.uiTokenAmount;
  const n = ui?.uiAmount ?? Number(ui?.uiAmountString);
  return Number.isFinite(n) ? Number(n) : 0;
}

/** Net change per mint of the tokens `owner` holds, across the transaction. */
export function tokenDeltas(tx: ParsedTx, owner: string) {
  const map = new Map<string, number>();
  const add = (rows: TokenBal[] | undefined, sign: 1 | -1) => {
    for (const row of rows ?? []) {
      if (row.owner !== owner || !row.mint) continue;
      map.set(row.mint, (map.get(row.mint) ?? 0) + sign * amount(row));
    }
  };
  add(tx.meta?.preTokenBalances, -1);
  add(tx.meta?.postTokenBalances, 1);
  return map;
}

/** What `owner` holds of `mint` after the transaction (copy trading reads a sell's share from it). */
export function postAmount(tx: ParsedTx, owner: string, mint: string) {
  let total = 0;
  for (const row of tx.meta?.postTokenBalances ?? []) if (row.owner === owner && row.mint === mint) total += amount(row);
  return total;
}

/** Change in the owner's native SOL, with the network fee added back when the owner paid it. */
export function solDelta(tx: ParsedTx, owner: string) {
  const keys = tx.transaction?.message?.accountKeys ?? [];
  const index = keys.findIndex((key) => (typeof key === "string" ? key : key?.pubkey) === owner);
  if (index < 0) return 0;
  const pre = tx.meta?.preBalances?.[index] ?? 0;
  const post = tx.meta?.postBalances?.[index] ?? 0;
  const fee = index === 0 ? (tx.meta?.fee ?? 0) : 0;
  return (post - pre + fee) / 1e9;
}

/**
 * Read one transaction as a swap by `owner`. Returns null for anything that is
 * not a swap (transfers in or out, airdrops, failed transactions, NFT moves).
 *
 * Buy  = a coin went up while SOL / wSOL / USDC / USDT went down.
 * Sell = a coin went down while one of those went up.
 * A coin-for-coin swap reads as a buy of the coin received.
 */
export function parseSwap(tx: ParsedTx | null | undefined, owner: string, signature: string, now = Date.now()) {
  if (!tx || tx.meta?.err) return null;
  const tokens = tokenDeltas(tx, owner);
  const sol = solDelta(tx, owner) + (tokens.get(SOL_MINT) ?? 0);
  let stable = 0;
  for (const mint of STABLES) stable += tokens.get(mint) ?? 0;

  const coins = [...tokens.entries()].filter(([mint, delta]) => !QUOTES.has(mint) && Math.abs(delta) > 0);
  if (coins.length === 0) return null;
  const up = coins.filter(([, delta]) => delta > 0).sort((a, b) => b[1] - a[1]);
  const down = coins.filter(([, delta]) => delta < 0).sort((a, b) => a[1] - b[1]);

  const paidSol = sol < -SOL_DUST ? -sol : 0;
  const gotSol = sol > SOL_DUST ? sol : 0;
  const paidStable = stable < -0.01 ? -stable : 0;
  const gotStable = stable > 0.01 ? stable : 0;
  const time = (tx.blockTime ?? Math.floor(now / 1000)) * 1000;

  if (up.length && (paidSol || paidStable || down.length)) {
    return { id: signature, time, side: "buy" as const, mint: up[0][0], qty: up[0][1], sol: paidSol, stable: paidStable, left: postAmount(tx, owner, up[0][0]) };
  }
  if (down.length && (gotSol || gotStable)) {
    return { id: signature, time, side: "sell" as const, mint: down[0][0], qty: -down[0][1], sol: gotSol, stable: gotStable, left: postAmount(tx, owner, down[0][0]) };
  }
  return null;
}

export type RawSwap = NonNullable<ReturnType<typeof parseSwap>>;

/** Dollar size of a swap: what was paid or received, else the coin amount at today's price. */
export function swapUsd(swap: Pick<RawSwap, "sol" | "stable" | "qty">, solUsd: number, coinPrice: number) {
  if (swap.stable > 0) return swap.stable;
  if (swap.sol > 0 && solUsd > 0) return swap.sol * solUsd;
  return coinPrice > 0 ? swap.qty * coinPrice : 0;
}

/** Should a follower with this rule hear about this buy? */
export function buyPassesAlert(follow: Pick<FollowedWallet, "alertBuys" | "minUsd">, usd: number) {
  if (!follow.alertBuys) return false;
  if (follow.minUsd > 0) return usd >= follow.minUsd;
  return true;
}

/** Order holdings by value, unpriced last, then by amount. */
export function sortHoldings<T extends { usd: number; qty: number }>(rows: T[]) {
  return [...rows].sort((a, b) => b.usd - a.usd || b.qty - a.qty);
}

export function compactNumber(n: number) {
  const v = Math.abs(n);
  if (v >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  if (v >= 100) return n.toFixed(0);
  if (v >= 1) return n.toFixed(2);
  if (v === 0) return "0";
  return n.toPrecision(3);
}

export function solText(n: number) {
  if (n >= 100) return n.toFixed(0);
  if (n >= 1) return n.toFixed(2);
  return n.toFixed(3);
}

/** Text of a wallet-buy alert. */
export function buyAlertText(input: { label: string; address: string; symbol: string; sol: number; stable: number; usd: number; marketCap: number }) {
  const who = input.label || `${input.address.slice(0, 4)}…${input.address.slice(-4)}`;
  const paid = input.sol > 0 ? `${solText(input.sol)} SOL` : input.stable > 0 ? `$${compactNumber(input.stable)}` : "";
  const parts = [paid && input.usd > 0 && input.sol > 0 ? `${paid} (~$${compactNumber(input.usd)})` : paid || (input.usd > 0 ? `~$${compactNumber(input.usd)}` : "")];
  if (input.marketCap > 0) parts.push(`MC $${compactNumber(input.marketCap)}`);
  return { title: `${who} bought ${input.symbol}`, body: parts.filter(Boolean).join(" · ") || "New buy" };
}
