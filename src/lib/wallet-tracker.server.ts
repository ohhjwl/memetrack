/**
 * Wallet tracker, server side: read any Solana wallet's coins and recent
 * swaps from the chain, priced with DexScreener. Read-only, no keys.
 */
import { rpc, solPriceUsd } from "@/lib/payments/solana.server";
import { TX_READ } from "@/lib/solana-rpc-core";
import { cacheSet } from "@/lib/bounded-cache";
import type { WalletSnapshot } from "@/lib/multi-wallet-core";
import {
  SOL_MINT,
  parseSwap,
  sortHoldings,
  swapUsd,
  type ParsedTx,
  type RawSwap,
  type WalletHolding,
  type WalletProfile,
  type WalletTrade,
} from "./wallet-tracker-core";
import { TOKEN_2022_PROGRAM as TOKEN_2022, TOKEN_PROGRAM } from "@/lib/solana-programs";
import { upstreamFetch } from "@/lib/upstream";

/** How many coins we price per lookup. Big wallets hold thousands of dust tokens. */
const PRICE_CAP = 90;

export type Meta = {
  symbol: string;
  name: string;
  image?: string;
  price: number;
  marketCap: number;
  liquidity: number;
  change24: number;
  pair: string;
  dex?: string;
};

type Pair = {
  chainId?: string;
  dexId?: string;
  pairAddress?: string;
  baseToken?: { address?: string; symbol?: string; name?: string };
  priceUsd?: string;
  marketCap?: number;
  fdv?: number;
  liquidity?: { usd?: number };
  priceChange?: { h24?: number };
  info?: { imageUrl?: string };
};

const num = (value: unknown) => {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
};

// Short-lived caches. Serverless instances are reused between requests, so
// these spare DexScreener and the RPC when many people look at the same wallet.
const metaCache = new Map<string, { at: number; meta: Meta | null }>();
const txCache = new Map<string, RawSwap | null>();
let solCache = { at: 0, usd: 0 };

export async function solUsd() {
  if (Date.now() - solCache.at < 60_000 && solCache.usd > 0) return solCache.usd;
  const usd = await solPriceUsd().catch(() => 0);
  if (usd > 0) solCache = { at: Date.now(), usd };
  return usd || solCache.usd;
}

/** Live price, market cap and name for Solana mints (best-liquidity pair each). */
export async function coinMeta(mints: string[]): Promise<Map<string, Meta>> {
  const out = new Map<string, Meta>();
  const want: string[] = [];
  for (const mint of new Set(mints)) {
    const hit = metaCache.get(mint);
    if (hit && Date.now() - hit.at < 45_000) {
      if (hit.meta) out.set(mint, hit.meta);
    } else want.push(mint);
  }
  const jobs: Promise<Pair[]>[] = [];
  for (let i = 0; i < want.length; i += 30) {
    const chunk = want.slice(i, i + 30).join(",");
    jobs.push(
      upstreamFetch(`https://api.dexscreener.com/tokens/v1/solana/${chunk}`)
        .then((res) => (res.ok ? (res.json() as Promise<Pair[]>) : []))
        .catch(() => []),
    );
  }
  const best = new Map<string, Pair>();
  for (const pair of (await Promise.all(jobs)).flat()) {
    const address = pair?.baseToken?.address;
    if (!address || pair.chainId !== "solana") continue;
    const prev = best.get(address);
    if (!prev || num(pair.liquidity?.usd) > num(prev.liquidity?.usd)) best.set(address, pair);
  }
  const now = Date.now();
  for (const mint of want) {
    const pair = best.get(mint);
    const meta: Meta | null =
      pair && num(pair.priceUsd) > 0
        ? {
            symbol: pair.baseToken?.symbol || mint.slice(0, 4),
            name: pair.baseToken?.name || "Token",
            image: pair.info?.imageUrl,
            price: num(pair.priceUsd),
            marketCap: num(pair.marketCap) || num(pair.fdv),
            liquidity: num(pair.liquidity?.usd),
            change24: num(pair.priceChange?.h24),
            pair: pair.pairAddress || "",
            dex: pair.dexId,
          }
        : null;
    cacheSet(metaCache, mint, { at: now, meta });
    if (meta) out.set(mint, meta);
  }
  if (metaCache.size > 3000) metaCache.clear();
  return out;
}

type Sig = { signature: string; blockTime?: number | null; err?: unknown };

/** `recent`: a frequent check for new trades, which doesn't need history older than a day. */
export async function signatures(address: string, opts: { limit: number; before?: string; until?: string; recent?: boolean }) {
  const config: Record<string, unknown> = { limit: opts.limit, commitment: "confirmed" };
  if (opts.before) config.before = opts.before;
  if (opts.until) config.until = opts.until;
  const rows = await rpc<Sig[]>("getSignaturesForAddress", [address, config], { recent: opts.recent });
  return Array.isArray(rows) ? rows : [];
}

/** Parse signatures into swaps, a few at a time so public RPCs don't rate-limit us. */
export async function swapsFor(address: string, sigs: Sig[], concurrency = 5): Promise<RawSwap[]> {
  const out: (RawSwap | null)[] = new Array(sigs.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < sigs.length) {
      const i = next++;
      const row = sigs[i];
      if (!row?.signature || row.err) continue;
      const key = `${address}:${row.signature}`;
      if (txCache.has(key)) {
        out[i] = txCache.get(key) ?? null;
        continue;
      }
      try {
        const tx = await rpc<ParsedTx | null>("getTransaction", [
          row.signature,
          TX_READ,
        ]);
        const swap = parseSwap(tx, address, row.signature);
        if (tx) cacheSet(txCache, key, swap);
        out[i] = swap;
      } catch {
        /* skip this one */
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, sigs.length) }, worker));
  if (txCache.size > 5000) txCache.clear();
  return out.filter((row): row is RawSwap => row != null);
}

export function priceSwaps(swaps: RawSwap[], meta: Map<string, Meta>, sol: number): WalletTrade[] {
  return swaps.map((swap) => {
    const info = meta.get(swap.mint);
    const coinPrice = info?.price ?? 0;
    return {
      ...swap,
      symbol: info?.symbol || `${swap.mint.slice(0, 4)}…`,
      name: info?.name || "Unknown coin",
      image: info?.image,
      usd: swapUsd(swap, sol, coinPrice),
      price: coinPrice,
      marketCap: info?.marketCap ?? 0,
      liquidity: info?.liquidity ?? 0,
      pair: info?.pair ?? "",
    };
  });
}

/** Recent swaps for a wallet, newest first. */
export async function recentTrades(address: string, opts: { limit: number; before?: string }) {
  // If full history can't be reached, the last day is still worth showing.
  const sigs = await signatures(address, opts).catch(() => signatures(address, { ...opts, recent: true }));
  const swaps = await swapsFor(address, sigs);
  const [meta, sol] = await Promise.all([coinMeta(swaps.map((swap) => swap.mint)), solUsd()]);
  return {
    trades: priceSwaps(swaps, meta, sol),
    more: sigs.length >= opts.limit ? (sigs[sigs.length - 1]?.signature ?? "") : "",
  };
}

type TokenAccount = {
  account?: { data?: { parsed?: { info?: { mint?: string; tokenAmount?: { uiAmount?: number | null; uiAmountString?: string } } } } };
};

async function tokenAccounts(address: string, program: string) {
  const res = await rpc<{ value?: TokenAccount[] }>("getTokenAccountsByOwner", [
    address,
    { programId: program },
    { encoding: "jsonParsed", commitment: "confirmed" },
  ]);
  return res?.value ?? [];
}

export async function holdings(address: string) {
  const [lamports, classic, t22] = await Promise.all([
    rpc<{ value?: number }>("getBalance", [address, { commitment: "confirmed" }]).then((res) => num(res?.value) / 1e9),
    tokenAccounts(address, TOKEN_PROGRAM),
    tokenAccounts(address, TOKEN_2022).catch(() => [] as TokenAccount[]),
  ]);
  const qty = new Map<string, number>();
  for (const row of [...classic, ...t22]) {
    const info = row.account?.data?.parsed?.info;
    const mint = info?.mint;
    const amount = num(info?.tokenAmount?.uiAmount ?? info?.tokenAmount?.uiAmountString);
    if (!mint || !(amount > 0)) continue;
    qty.set(mint, (qty.get(mint) ?? 0) + amount);
  }
  // Price the biggest balances first: a rough cut, since amounts across coins don't compare.
  const mints = [...qty.entries()].sort((a, b) => b[1] - a[1]).map(([mint]) => mint);
  const [meta, sol] = await Promise.all([coinMeta(mints.slice(0, PRICE_CAP)), solUsd()]);
  const rows: WalletHolding[] = [];
  let unpriced = 0;
  for (const mint of mints) {
    const info = meta.get(mint);
    if (!info) {
      unpriced += 1;
      continue;
    }
    const amount = qty.get(mint) ?? 0;
    // wSOL sits next to native SOL; fold it in so the SOL line is the real balance.
    if (mint === SOL_MINT) continue;
    rows.push({ mint, qty: amount, ...info, usd: amount * info.price });
  }
  const wsol = qty.get(SOL_MINT) ?? 0;
  return { sol: lamports + wsol, solUsd: sol, holdings: sortHoldings(rows), unpriced };
}

const profileCache = new Map<string, { at: number; profile: WalletProfile }>();

export async function walletProfile(address: string): Promise<WalletProfile> {
  const hit = profileCache.get(address);
  if (hit && Date.now() - hit.at < 20_000) return hit.profile;
  const [held, recent] = await Promise.all([holdings(address), recentTrades(address, { limit: 25 })]);
  const totalUsd = held.sol * held.solUsd + held.holdings.reduce((sum, row) => sum + row.usd, 0);
  const profile: WalletProfile = {
    address,
    sol: held.sol,
    solUsd: held.solUsd,
    totalUsd,
    holdings: held.holdings,
    unpriced: held.unpriced,
    trades: recent.trades,
    more: recent.more,
    checkedAt: Date.now(),
  };
  cacheSet(profileCache, address, { at: Date.now(), profile });
  if (profileCache.size > 500) profileCache.clear();
  return profile;
}

const balanceCache = new Map<string, { at: number; snap: WalletSnapshot }>();

/** SOL and priced coins of one wallet (no trades), cached 20 s. Never throws. */
export async function walletBalance(address: string): Promise<WalletSnapshot> {
  const hit = balanceCache.get(address);
  if (hit && Date.now() - hit.at < 20_000) return hit.snap;
  // A full profile read moments ago already has the balances.
  const profile = profileCache.get(address);
  if (profile && Date.now() - profile.at < 20_000) {
    const { sol, solUsd, holdings: rows, unpriced, checkedAt } = profile.profile;
    return { address, sol, solUsd, holdings: rows, unpriced, checkedAt };
  }
  try {
    const held = await holdings(address);
    const snap: WalletSnapshot = { address, ...held, checkedAt: Date.now() };
    cacheSet(balanceCache, address, { at: Date.now(), snap });
    return snap;
  } catch (error) {
    // Keep showing the last good read for a few minutes rather than a hole in the total.
    if (hit && Date.now() - hit.at < 5 * 60_000) return hit.snap;
    const message = error instanceof Error && /429|rate/i.test(error.message) ? "Solana RPC is busy" : "Couldn't read this wallet";
    return { address, sol: 0, solUsd: 0, holdings: [], unpriced: 0, checkedAt: Date.now(), error: message };
  }
}
