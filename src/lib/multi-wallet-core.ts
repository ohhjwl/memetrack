/**
 * Combined portfolio across several wallets: pure rules shared by the browser and tests.
 * Type-only imports, so node --test can load it directly.
 */
import type { WalletHolding } from "./wallet-tracker-core";

/** One wallet's balances as read from the chain (or why it couldn't be read). */
export type WalletSnapshot = {
  address: string;
  sol: number;
  solUsd: number;
  holdings: WalletHolding[];
  unpriced: number;
  checkedAt: number;
  error?: string;
};

/** A swap logged for a wallet (the live-fills shape, only what cost basis needs). */
export type CostFill = { time: number; side: "buy" | "sell"; wallet: string; tokenId: string; price: number; usd: number };

export type CoinSplit = { address: string; qty: number; usd: number };

export type CombinedCoin = {
  mint: string;
  symbol: string;
  name: string;
  image?: string;
  price: number;
  marketCap: number;
  liquidity: number;
  pair: string;
  change24: number;
  qty: number;
  usd: number;
  /** Dollar move over 24h, from each coin's 24h % change. */
  change24Usd: number;
  /** Open P&L on the part with a known cost; null when no cost is known. */
  openPnl: number | null;
  /** Cost of the part with a known cost. */
  cost: number;
  /** Which wallets hold it, biggest first. */
  wallets: CoinSplit[];
};

export type WalletTotal = {
  address: string;
  usd: number;
  sol: number;
  coins: number;
  /** Share of the combined total, 0..1. */
  share: number;
  /** Counted in the totals (read fine and not switched off). */
  included: boolean;
  error?: string;
};

export type CombinedPortfolio = {
  totalUsd: number;
  sol: number;
  solUsd: number;
  solValue: number;
  coinsUsd: number;
  change24Usd: number;
  /** 24h change as a % of the value 24h ago. */
  change24Pct: number;
  openPnl: number;
  /** Cost behind `openPnl`. */
  openCost: number;
  /** Coins that have a known cost (bought through swaps the desk knows about). */
  costKnown: number;
  coins: CombinedCoin[];
  wallets: WalletTotal[];
  unpriced: number;
  /** Wallets included and read. */
  counted: number;
  /** Oldest read time among counted wallets. */
  checkedAt: number;
};

/**
 * Open cost per wallet + coin from swaps, by average cost (the same walk as the P&L calendar).
 * Key: `${wallet}|${tokenId}`. A sell that takes almost everything closes the position.
 */
export function openCosts(fills: CostFill[]) {
  const books = new Map<string, { qty: number; cost: number }>();
  for (const fill of [...fills].sort((a, b) => a.time - b.time)) {
    if (!(fill.price > 0) || !(fill.usd > 0)) continue;
    const key = `${fill.wallet}|${fill.tokenId}`;
    const book = books.get(key) ?? { qty: 0, cost: 0 };
    const units = fill.usd / fill.price;
    if (fill.side === "buy") {
      book.qty += units;
      book.cost += fill.usd;
    } else if (book.qty > 0) {
      const matched = Math.min(units, book.qty);
      if (matched >= book.qty * 0.995) {
        book.qty = 0;
        book.cost = 0;
      } else {
        book.cost -= (book.cost / book.qty) * matched;
        book.qty -= matched;
      }
    }
    books.set(key, book);
  }
  return books;
}

const fin = (n: unknown) => (Number.isFinite(Number(n)) ? Number(n) : 0);

/**
 * Merge wallets into one portfolio. `excluded` wallets are listed (with their own value)
 * but left out of the totals and the coin list. Wallets that failed to read count as 0.
 */
export function combineWallets(
  snapshots: WalletSnapshot[],
  options: { excluded?: Iterable<string>; fills?: CostFill[] } = {},
): CombinedPortfolio {
  const excluded = new Set(options.excluded ?? []);
  const costs = openCosts(options.fills ?? []);
  const seen = new Set<string>();
  const coins = new Map<string, CombinedCoin>();
  const wallets: WalletTotal[] = [];
  let sol = 0;
  let solUsd = 0;
  let unpriced = 0;
  let counted = 0;
  let checkedAt = 0;

  for (const snap of snapshots) {
    if (!snap?.address || seen.has(snap.address)) continue;
    seen.add(snap.address);
    const ok = !snap.error;
    const price = fin(snap.solUsd);
    if (price > 0) solUsd = price;
    const holdings = ok ? (snap.holdings ?? []) : [];
    const own = fin(snap.sol) * price + holdings.reduce((sum, row) => sum + fin(row.usd), 0);
    wallets.push({ address: snap.address, usd: ok ? own : 0, sol: ok ? fin(snap.sol) : 0, coins: holdings.length, share: 0, included: ok && !excluded.has(snap.address), error: snap.error });
    if (!ok || excluded.has(snap.address)) continue;
    counted += 1;
    checkedAt = checkedAt ? Math.min(checkedAt, snap.checkedAt) : snap.checkedAt;
    sol += fin(snap.sol);
    unpriced += fin(snap.unpriced);
    for (const row of holdings) {
      if (!row?.mint || !(row.qty > 0)) continue;
      const usd = fin(row.usd);
      const coin =
        coins.get(row.mint) ??
        ({
          mint: row.mint,
          symbol: row.symbol,
          name: row.name,
          image: row.image,
          price: fin(row.price),
          marketCap: fin(row.marketCap),
          liquidity: fin(row.liquidity),
          pair: row.pair,
          change24: fin(row.change24),
          qty: 0,
          usd: 0,
          change24Usd: 0,
          openPnl: null,
          cost: 0,
          wallets: [],
        } satisfies CombinedCoin);
      coin.qty += row.qty;
      coin.usd += usd;
      coin.wallets.push({ address: snap.address, qty: row.qty, usd });
      const book = costs.get(`${snap.address}|solana:${row.mint}`);
      if (book && book.qty > 0 && coin.price > 0) {
        const matched = Math.min(row.qty, book.qty);
        const avg = book.cost / book.qty;
        coin.cost += avg * matched;
        coin.openPnl = (coin.openPnl ?? 0) + (coin.price - avg) * matched;
      }
      coins.set(row.mint, coin);
    }
  }

  const list = [...coins.values()];
  for (const coin of list) {
    coin.wallets.sort((a, b) => b.usd - a.usd || b.qty - a.qty);
    // Value 24h ago = now / (1 + change). Capped so a broken -100% doesn't divide by zero.
    const change = Math.max(-0.99, coin.change24 / 100);
    coin.change24Usd = coin.usd - coin.usd / (1 + change);
  }
  list.sort((a, b) => b.usd - a.usd || b.qty - a.qty);

  const solValue = sol * solUsd;
  const coinsUsd = list.reduce((sum, coin) => sum + coin.usd, 0);
  const totalUsd = solValue + coinsUsd;
  const change24Usd = list.reduce((sum, coin) => sum + coin.change24Usd, 0);
  const before = totalUsd - change24Usd;
  const withCost = list.filter((coin) => coin.openPnl != null);
  for (const wallet of wallets) wallet.share = totalUsd > 0 && wallet.included ? wallet.usd / totalUsd : 0;

  return {
    totalUsd,
    sol,
    solUsd,
    solValue,
    coinsUsd,
    change24Usd,
    change24Pct: before > 0 ? (change24Usd / before) * 100 : 0,
    openPnl: withCost.reduce((sum, coin) => sum + (coin.openPnl ?? 0), 0),
    openCost: withCost.reduce((sum, coin) => sum + coin.cost, 0),
    costKnown: withCost.length,
    coins: list,
    wallets,
    unpriced,
    counted,
    checkedAt,
  };
}

/** Saved wallets plus a connected one that isn't saved yet, deduped, capped. */
export function walletsToRead(saved: { address: string }[], connected: string | null, cap = 8) {
  const out: string[] = [];
  for (const address of [...saved.map((row) => row.address), connected ?? ""]) {
    if (address && !out.includes(address)) out.push(address);
  }
  return out.slice(0, cap);
}

/** Read the device's excluded list (`mt-combined-wallets`). */
export function parseExcluded(raw: string | null): string[] {
  try {
    const value = JSON.parse(raw || "{}") as { excluded?: unknown };
    return Array.isArray(value?.excluded) ? value.excluded.filter((item): item is string => typeof item === "string").slice(0, 50) : [];
  } catch {
    return [];
  }
}

/** CSV of the combined holdings, one row per coin per wallet. */
export function holdingsCsv(portfolio: CombinedPortfolio, label: (address: string) => string) {
  const esc = (text: string) => (/[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
  const rows = ["wallet,address,coin,mint,amount,price_usd,value_usd"];
  for (const wallet of portfolio.wallets) {
    if (!wallet.included || wallet.sol <= 0) continue;
    rows.push([esc(label(wallet.address)), wallet.address, "SOL", "SOL", wallet.sol, portfolio.solUsd, wallet.sol * portfolio.solUsd].join(","));
  }
  for (const coin of portfolio.coins) {
    for (const split of coin.wallets) {
      rows.push([esc(label(split.address)), split.address, esc(coin.symbol), coin.mint, split.qty, coin.price, split.usd].join(","));
    }
  }
  return rows.join("\n");
}
