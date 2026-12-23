/**
 * The chains the desk tracks, and everything that differs between them: names, the native coin,
 * explorer links, the GeckoTerminal network, the GoPlus chain id (safety on EVM chains) and the
 * KyberSwap route name (wallet swaps on EVM chains). Pure, so tests and the server can use it.
 *
 * DexScreener chain ids are the keys ("solana", "ethereum", "base", "bsc", "arbitrum",
 * "avalanche"). Adding an EVM chain is one entry here: trending, the chain menu, safety, candles,
 * paper trading, orders, the public API and wallet swaps all read this catalog.
 */

export type EvmChainId = "ethereum" | "base" | "bsc" | "arbitrum" | "avalanche";
export type ChainId = "solana" | EvmChainId;

export type ChainMeta = {
  id: ChainId;
  /** Full name, for menus and headings. */
  label: string;
  /** Short chip text on coin rows. */
  short: string;
  /** Native coin the chain pays gas in, and that wallet buys spend. */
  native: string;
  /** Full name of the native coin (wallet "add network" prompt). */
  nativeName: string;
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
  /** Public JSON-RPC for reads before the wallet is on this network. Empty on Solana. */
  rpc: string;
  /** Roughly how often a block lands, for receipt polling. */
  blockMs: number;
  /** Wallet buy presets, in the native coin. */
  buyPresets: number[];
  /**
   * How many of this chain's coins the main (All chains) list always keeps, from the chain's
   * GeckoTerminal trending pools. 0 = no extra lookup: the chain's coins show in All only when
   * DexScreener lists them, and in full once the chain is picked in the menu. Every chain with a
   * floor costs one GeckoTerminal call per trending refresh, so only the busiest meme chains get one.
   */
  trendingFloor: number;
  explorer: { name: string; token: (address: string) => string; tx: (hash: string) => string; account: (address: string) => string };
  /** Chip colours (Tailwind classes) so the chain reads at a glance. */
  tone: string;
};

function scan(name: string, host: string): ChainMeta["explorer"] {
  return {
    name,
    token: (address) => `https://${host}/token/${address}`,
    tx: (hash) => `https://${host}/tx/${hash}`,
    account: (address) => `https://${host}/address/${address}`,
  };
}

export const CHAINS: Record<ChainId, ChainMeta> = {
  solana: {
    id: "solana",
    label: "Solana",
    short: "SOL",
    native: "SOL",
    nativeName: "Solana",
    nativeProduct: "SOL-USD",
    evmId: null,
    gecko: "solana",
    goplus: null,
    kyber: null,
    rpc: "",
    blockMs: 400,
    buyPresets: [0.05, 0.1, 0.5, 1],
    trendingFloor: 0,
    explorer: {
      name: "Solscan",
      token: (address) => `https://solscan.io/token/${address}`,
      tx: (hash) => `https://solscan.io/tx/${hash}`,
      account: (address) => `https://solscan.io/account/${address}`,
    },
    tone: "bg-[#9945ff]/15 text-[#c49bff] ring-[#9945ff]/30",
  },
  ethereum: {
    id: "ethereum",
    label: "Ethereum",
    short: "ETH",
    native: "ETH",
    nativeName: "Ether",
    nativeProduct: "ETH-USD",
    evmId: 1,
    gecko: "eth",
    goplus: "1",
    kyber: "ethereum",
    rpc: "https://ethereum-rpc.publicnode.com",
    blockMs: 4000,
    // Mainnet gas runs a few dollars a swap, so the smallest preset is bigger than on L2s.
    buyPresets: [0.01, 0.05, 0.1, 0.5],
    trendingFloor: 12,
    explorer: scan("Etherscan", "etherscan.io"),
    tone: "bg-[#8a92b2]/15 text-[#c3c9e0] ring-[#8a92b2]/35",
  },
  base: {
    id: "base",
    label: "Base",
    short: "BASE",
    native: "ETH",
    nativeName: "Ether",
    nativeProduct: "ETH-USD",
    evmId: 8453,
    gecko: "base",
    goplus: "8453",
    kyber: "base",
    rpc: "https://mainnet.base.org",
    blockMs: 1500,
    buyPresets: [0.005, 0.01, 0.05, 0.1],
    trendingFloor: 14,
    explorer: scan("Basescan", "basescan.org"),
    tone: "bg-[#0052ff]/15 text-[#7fa6ff] ring-[#0052ff]/35",
  },
  bsc: {
    id: "bsc",
    label: "BNB Chain",
    short: "BNB",
    native: "BNB",
    nativeName: "BNB",
    nativeProduct: "BNB-USD",
    evmId: 56,
    gecko: "bsc",
    goplus: "56",
    kyber: "bsc",
    rpc: "https://bsc-dataseed.bnbchain.org",
    blockMs: 2500,
    buyPresets: [0.02, 0.05, 0.1, 0.5],
    trendingFloor: 14,
    explorer: scan("BscScan", "bscscan.com"),
    tone: "bg-[#f0b90b]/15 text-[#f3cc54] ring-[#f0b90b]/30",
  },
  arbitrum: {
    id: "arbitrum",
    label: "Arbitrum",
    short: "ARB",
    native: "ETH",
    nativeName: "Ether",
    nativeProduct: "ETH-USD",
    evmId: 42161,
    gecko: "arbitrum",
    goplus: "42161",
    kyber: "arbitrum",
    rpc: "https://arb1.arbitrum.io/rpc",
    blockMs: 1000,
    buyPresets: [0.005, 0.01, 0.05, 0.1],
    trendingFloor: 0,
    explorer: scan("Arbiscan", "arbiscan.io"),
    tone: "bg-[#28a0f0]/15 text-[#8ccdf7] ring-[#28a0f0]/35",
  },
  avalanche: {
    id: "avalanche",
    label: "Avalanche",
    short: "AVAX",
    native: "AVAX",
    nativeName: "Avalanche",
    nativeProduct: "AVAX-USD",
    evmId: 43114,
    gecko: "avax",
    goplus: "43114",
    kyber: "avalanche",
    rpc: "https://api.avax.network/ext/bc/C/rpc",
    blockMs: 1500,
    buyPresets: [0.5, 1, 5, 10],
    trendingFloor: 0,
    explorer: scan("Snowtrace", "snowtrace.io"),
    tone: "bg-[#e84142]/15 text-[#f39192] ring-[#e84142]/35",
  },
};

/** Desk chains in menu order. */
export const DESK_CHAINS: ChainId[] = ["solana", "ethereum", "base", "bsc", "arbitrum", "avalanche"];

/** EVM chains the desk tracks (safety from GoPlus, swaps through KyberSwap). */
export const EVM_CHAINS: EvmChainId[] = ["ethereum", "base", "bsc", "arbitrum", "avalanche"];

/** EVM chains the main (All chains) list keeps a floor of, from GeckoTerminal trending pools. */
export const FLOOR_CHAINS: EvmChainId[] = EVM_CHAINS.filter((chain) => CHAINS[chain].trendingFloor > 0);

/** Floor per chain for `balanceByChain` on the main list. */
export const TRENDING_FLOORS: Record<string, number> = Object.fromEntries(FLOOR_CHAINS.map((chain) => [chain, CHAINS[chain].trendingFloor]));

/** Every chain id the server accepts for paper fills, orders and the public API. */
export const KNOWN_CHAINS: readonly ChainId[] = DESK_CHAINS;

export function isDeskChain(chain: string): chain is ChainId {
  return Object.prototype.hasOwnProperty.call(CHAINS, chain);
}

export function isEvmChain(chain: string): chain is EvmChainId {
  return isDeskChain(chain) && chain !== "solana";
}

export function chainMeta(chain: string): ChainMeta | null {
  return isDeskChain(chain) ? CHAINS[chain] : null;
}

/** The EVM chain with this EIP-155 id, if the desk knows it. */
export function chainByEvmId(id: number): EvmChainId | null {
  return EVM_CHAINS.find((chain) => CHAINS[chain].evmId === id) ?? null;
}

/** Menu label for any DexScreener chain id, including ones the desk doesn't list. */
export function chainLabel(chain: string): string {
  const meta = chainMeta(chain);
  if (meta) return meta.label;
  if (chain === "paper") return "Paper coin made on MemeTrack";
  return chain ? chain.charAt(0).toUpperCase() + chain.slice(1) : "Unknown";
}

export function chainShort(chain: string): string {
  return chainMeta(chain)?.short ?? (chain === "paper" ? "PAPER" : chain.slice(0, 4).toUpperCase());
}

/** Explorer page for a coin, on its own chain. */
export function explorerToken(chain: string, address: string): string {
  const meta = chainMeta(chain);
  if (meta) return meta.explorer.token(address);
  return `https://dexscreener.com/${encodeURIComponent(chain)}/${encodeURIComponent(address)}`;
}

export function explorerTx(chain: string, hash: string): string {
  return (chainMeta(chain) ?? CHAINS.solana).explorer.tx(hash);
}

export function explorerName(chain: string): string {
  return chainMeta(chain)?.explorer.name ?? "Explorer";
}

const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export function isEvmAddress(value: string): boolean {
  return EVM_ADDRESS.test(value.trim());
}

/**
 * Wrapped natives, stablecoins and majors that show up as the "base token" of busy pools.
 * They are not memecoins, so the EVM lists leave them out. Lower-case addresses.
 */
export const NOT_MEMES: Record<EvmChainId, Set<string>> = {
  ethereum: new Set([
    "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2", // WETH
    "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", // USDC
    "0xdac17f958d2ee523a2206206994597c13d831ec7", // USDT
    "0x6b175474e89094c44da98b954eedeac495271d0f", // DAI
    "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599", // WBTC
    "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf", // cbBTC
    "0xae7ab96520de3a18e5e111b5eaab095312d7fe84", // stETH
    "0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0", // wstETH
    "0x4c9edd5852cd905f086c759e8383e09bff1e68b3", // USDe
  ]),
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
  arbitrum: new Set([
    "0x82af49447d8a07e3bd95bd0d56f35241523fbab1", // WETH
    "0xaf88d065e77c8cc2239327c5edb3a432268e5831", // USDC
    "0xff970a61a04b1ca14834a43f5de4533ebddb5cc8", // USDC.e
    "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9", // USDT
    "0xda10009cbd5d07dd0cecc66161fc93d7c9000da1", // DAI
    "0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f", // WBTC
    "0x912ce59144191c1204e64559fe8253a0e49e6548", // ARB
    "0x5979d7b546e38e414f7e9822514be443a4800529", // wstETH
  ]),
  avalanche: new Set([
    "0xb31f66aa3c1e785363f0875a1b74e27b85fd66c7", // WAVAX
    "0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e", // USDC
    "0xa7d7079b0fead91f3e65f86e8915cb59c1a4c664", // USDC.e
    "0x9702230a8ea53601f5cd2dc00fdbc13d4df4a8c7", // USDT
    "0xc7198437980c041c805a1edcba50c1ce5db95118", // USDT.e
    "0x49d5c2bdffac6ce2bfdb6640f4f80f226bc10bab", // WETH.e
    "0x152b9d0fdc40c096757f570a51e494bd4b943e50", // BTC.b
    "0x2b2c81e08f1af8835a78bb2a90ae924ace0ea4be", // sAVAX
  ]),
};

const STABLE_SYMBOLS = new Set([
  "WETH", "WBNB", "WAVAX", "USDC", "USDC.E", "USDT", "USDT.E", "USDBC", "DAI", "BUSD", "FDUSD", "USDE", "USDS",
  "WBTC", "CBBTC", "BTCB", "BTC.B", "CBETH", "STETH", "WSTETH", "SAVAX", "WETH.E", "ETH", "BNB", "AVAX", "ARB", "SOL", "WSOL",
]);

/** True when a coin on an EVM chain is a meme candidate (not a wrapped native, stablecoin or major). */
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
  if (coin.chain !== "base" && coin.chain !== "bsc") return true;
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
 * of each listed chain that has coins (one number for all, or a floor per chain). Order is by
 * volume. Input is not changed.
 */
export function balanceByChain<T extends { chain: string; volume: number; id: string }>(
  rows: T[],
  overall: number,
  perChain: number | Record<string, number>,
  chains: string[],
): T[] {
  const sorted = [...rows].sort((a, b) => b.volume - a.volume);
  const keep = new Map<string, T>();
  for (const row of sorted.slice(0, overall)) keep.set(row.id, row);
  for (const chain of chains) {
    const floor = typeof perChain === "number" ? perChain : (perChain[chain] ?? 0);
    const have = [...keep.values()].filter((row) => row.chain === chain).length;
    if (have >= floor) continue;
    let need = floor - have;
    for (const row of sorted) {
      if (need <= 0) break;
      if (row.chain !== chain || keep.has(row.id)) continue;
      keep.set(row.id, row);
      need -= 1;
    }
  }
  return [...keep.values()].sort((a, b) => b.volume - a.volume);
}
