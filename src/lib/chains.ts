/**
 * The chains the desk tracks, and everything that differs between them: names, the native coin,
 * explorer links, the GeckoTerminal network, the GoPlus chain id (safety on EVM chains) and the
 * KyberSwap route name (wallet swaps on EVM chains). Pure, so tests and the server can use it.
 *
 * DexScreener chain ids are the keys ("solana", "base", "bsc"). Ethereum stays readable because
 * old paper fills and searches can still carry it, but it is not a desk chain.
 */

export type ChainId = "solana" | "base" | "bsc";

export type ChainMeta = {
  id: ChainId;
  /** Full name, for menus and headings. */
  label: string;
  /** Short chip text on coin rows. */
  short: string;
  /** Native coin the chain pays gas in, and that wallet buys spend. */
  native: string;
  /** Coinbase product for the native coin's USD price. */
  nativeProduct: string;
  /** EVM chain id (EIP-155), for wallets. Null on Solana. */
  evmId: number | null;
  /** GeckoTerminal network name (candles, trending pools). */
  gecko: string;
  /** GoPlus token security chain id. Null on Solana (RugCheck covers it). */
  goplus: string | null;
  /** KyberSwap aggregator chain name. Null on Solana (Jupiter covers it). */
  kyber: string | null;
  explorer: { name: string; token: (address: string) => string; tx: (hash: string) => string; account: (address: string) => string };
  /** Chip colours (Tailwind classes) so the chain reads at a glance. */
  tone: string;
};

export const CHAINS: Record<ChainId, ChainMeta> = {
  solana: {
    id: "solana",
    label: "Solana",
    short: "SOL",
    native: "SOL",
    nativeProduct: "SOL-USD",
    evmId: null,
    gecko: "solana",
    goplus: null,
    kyber: null,
    explorer: {
      name: "Solscan",
      token: (address) => `https://solscan.io/token/${address}`,
      tx: (hash) => `https://solscan.io/tx/${hash}`,
      account: (address) => `https://solscan.io/account/${address}`,
    },
    tone: "bg-[#9945ff]/15 text-[#c49bff] ring-[#9945ff]/30",
  },
  base: {
    id: "base",
    label: "Base",
    short: "BASE",
    native: "ETH",
    nativeProduct: "ETH-USD",
    evmId: 8453,
    gecko: "base",
    goplus: "8453",
    kyber: "base",
    explorer: {
      name: "Basescan",
      token: (address) => `https://basescan.org/token/${address}`,
      tx: (hash) => `https://basescan.org/tx/${hash}`,
      account: (address) => `https://basescan.org/address/${address}`,
    },
    tone: "bg-[#0052ff]/15 text-[#7fa6ff] ring-[#0052ff]/35",
  },
  bsc: {
    id: "bsc",
    label: "BNB Chain",
    short: "BNB",
    native: "BNB",
    nativeProduct: "BNB-USD",
    evmId: 56,
    gecko: "bsc",
    goplus: "56",
    kyber: "bsc",
    explorer: {
      name: "BscScan",
      token: (address) => `https://bscscan.com/token/${address}`,
      tx: (hash) => `https://bscscan.com/tx/${hash}`,
      account: (address) => `https://bscscan.com/address/${address}`,
    },
    tone: "bg-[#f0b90b]/15 text-[#f3cc54] ring-[#f0b90b]/30",
  },
};

/** Desk chains in menu order. */
export const DESK_CHAINS: ChainId[] = ["solana", "base", "bsc"];

/** EVM chains the desk tracks (safety from GoPlus, swaps through KyberSwap). */
export const EVM_CHAINS: ChainId[] = ["base", "bsc"];

export function isDeskChain(chain: string): chain is ChainId {
  return chain === "solana" || chain === "base" || chain === "bsc";
}

export function isEvmChain(chain: string): chain is "base" | "bsc" {
  return chain === "base" || chain === "bsc";
}

export function chainMeta(chain: string): ChainMeta | null {
  return isDeskChain(chain) ? CHAINS[chain] : null;
}

/** Menu label for any DexScreener chain id, including ones the desk doesn't list. */
export function chainLabel(chain: string): string {
  const meta = chainMeta(chain);
  if (meta) return meta.label;
  if (chain === "ethereum") return "Ethereum";
  return chain ? chain.charAt(0).toUpperCase() + chain.slice(1) : "Unknown";
}

export function chainShort(chain: string): string {
  return chainMeta(chain)?.short ?? (chain === "ethereum" ? "ETH" : chain.slice(0, 4).toUpperCase());
}

/** Explorer page for a coin, on its own chain. */
export function explorerToken(chain: string, address: string): string {
  const meta = chainMeta(chain);
  if (meta) return meta.explorer.token(address);
  if (chain === "ethereum") return `https://etherscan.io/token/${address}`;
  return `https://dexscreener.com/${encodeURIComponent(chain)}/${encodeURIComponent(address)}`;
}

export function explorerTx(chain: string, hash: string): string {
  return (chainMeta(chain) ?? CHAINS.solana).explorer.tx(hash);
}

export function explorerName(chain: string): string {
  return chainMeta(chain)?.explorer.name ?? (chain === "ethereum" ? "Etherscan" : "Explorer");
}

const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export function isEvmAddress(value: string): boolean {
  return EVM_ADDRESS.test(value.trim());
}

/**
 * Wrapped natives, stablecoins and majors that show up as the "base token" of busy pools.
 * They are not memecoins, so the Base and BNB lists leave them out. Lower-case addresses.
 */
export const NOT_MEMES: Record<"base" | "bsc", Set<string>> = {
  base: new Set([
    "0x4200000000000000000000000000000000000006", // WETH
    "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", // USDC
    "0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca", // USDbC
    "0x50c5725949a6f0c72e6c4a641f24049a917db0cb", // DAI
    "0xfde4c96c8593536e31f229ea8f37b2ada2699bb2", // USDT
    "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf", // cbBTC
    "0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec22", // cbETH
    "0xc1cba3fcea344f92d9239c08c0568f6f2f0ee452", // wstETH
  ]),
  bsc: new Set([
    "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c", // WBNB
    "0x55d398326f99059ff775485246999027b3197955", // USDT
    "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d", // USDC
    "0xe9e7cea3dedca5984780bafc599bd69add087d56", // BUSD
    "0x1af3f329e8be154074d8769d1ffa4ee058b1dbc3", // DAI
    "0x7130d2a12b9bcbfae4f2634d864a1ee1ce3ead9c", // BTCB
    "0x2170ed0880ac9a755fd29b2688956bd959f933f8", // ETH
    "0xc5f0f7b66764f6ec8c8dff7ba683102295e16409", // FDUSD
  ]),
};

const STABLE_SYMBOLS = new Set(["WETH", "WBNB", "USDC", "USDT", "USDBC", "DAI", "BUSD", "FDUSD", "CBBTC", "BTCB", "CBETH", "WSTETH", "ETH", "BNB", "SOL", "WSOL"]);

/** True when a coin on Base or BNB is a meme candidate (not a wrapped native, stablecoin or major). */
export function isMemeCandidate(chain: string, address: string, symbol = ""): boolean {
  if (!isEvmChain(chain)) return true;
  if (NOT_MEMES[chain].has(address.toLowerCase())) return false;
  return !STABLE_SYMBOLS.has(symbol.toUpperCase());
}

/**
 * Words in a coin's name that mark a project or tokenized asset rather than a memecoin:
 * tokenized stocks ("NVIDIA Corporation"), governance and protocol tokens, wrapped or staked assets.
 */
const NOT_MEME_NAME = /\b(corporation|corp|inc|incorporated|holdings|ltd|plc|class [ab]|etf|tokenized|xstock|governance|protocol|network|finance|staked|wrapped|bridged|liquid staking)\b/i;

/** Tokenized stock tickers: an upper-case ticker with a lower-case issuer suffix (NVDAc, TSLAx, AAPLon). */
const STOCK_TICKER = /^[A-Z]{1,5}(c|x|on|b)$/;

/** Established Base / BNB memes that are allowed past the size rule below. Upper-case symbols. */
export const KNOWN_EVM_MEMES = new Set(["BRETT", "TOSHI", "DEGEN", "KEYCAT", "SKI", "BENJI", "MIGGLES", "DOGINME", "MFER", "BABYDOGE", "FLOKI", "CAT", "TST", "BROCCOLI", "MUBARAK", "4"]);

const DAY_MS = 86_400_000;

/**
 * True when a Base or BNB coin reads like a memecoin, for the trending lists. Leaves out tokenized
 * stocks, governance / protocol / network tokens, and big established tokens (market cap $100M+
 * and pool older than 60 days, or $500M+ with no pool age) unless they are known memes.
 * Solana coins always pass. `created` is the pool's creation time in ms.
 */
export function looksLikeMeme(
  coin: { chain: string; name?: string; symbol?: string; marketCap?: number; created?: number | null },
  now = Date.now(),
): boolean {
  if (!isEvmChain(coin.chain)) return true;
  const name = coin.name ?? "";
  const symbol = (coin.symbol ?? "").trim();
  if (NOT_MEME_NAME.test(name)) return false;
  if (STOCK_TICKER.test(symbol)) return false;
  if (KNOWN_EVM_MEMES.has(symbol.toUpperCase())) return true;
  const mc = coin.marketCap ?? 0;
  const ageDays = coin.created ? (now - coin.created) / DAY_MS : null;
  if (ageDays === null) return mc < 500_000_000;
  return !(mc >= 100_000_000 && ageDays > 60);
}

/** "base_0xabc…" (GeckoTerminal relationship id) → "0xabc…" when it belongs to that network. */
export function geckoTokenAddress(id: string | undefined, network: string): string | null {
  if (!id) return null;
  const prefix = `${network}_`;
  return id.startsWith(prefix) ? id.slice(prefix.length) : null;
}

/**
 * Keeps one list from being all one chain: the top `overall` by volume, plus at least `perChain`
 * of each listed chain that has coins. Order is by volume. Input is not changed.
 */
export function balanceByChain<T extends { chain: string; volume: number; id: string }>(rows: T[], overall: number, perChain: number, chains: string[]): T[] {
  const sorted = [...rows].sort((a, b) => b.volume - a.volume);
  const keep = new Map<string, T>();
  for (const row of sorted.slice(0, overall)) keep.set(row.id, row);
  for (const chain of chains) {
    const have = [...keep.values()].filter((row) => row.chain === chain).length;
    if (have >= perChain) continue;
    let need = perChain - have;
    for (const row of sorted) {
      if (need <= 0) break;
      if (row.chain !== chain || keep.has(row.id)) continue;
      keep.set(row.id, row);
      need -= 1;
    }
  }
  return [...keep.values()].sort((a, b) => b.volume - a.volume);
}
