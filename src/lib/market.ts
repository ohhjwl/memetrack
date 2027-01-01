import { coinLinks, type CoinLinks, type RawLinks } from "./x-links-core.ts";
import { upstreamFetch } from "@/lib/upstream";
import { fromGoPlus, pickGoPlus, type GoPlusResponse } from "@/lib/evm-safety-core";
import { balanceByChain, FLOOR_CHAINS, TRENDING_FLOORS, KNOWN_CHAINS, CHAINS as CHAIN_META, geckoTokenAddress, isMemeCandidate, looksLikeMeme, type EvmChainId } from "@/lib/chains";

export type WindowKey = "m5" | "h1" | "h6" | "h24";

export type Token = {
  id: string;
  chain: string;
  address: string;
  pair: string;
  symbol: string;
  name: string;
  image?: string;
  header?: string;
  price: number;
  change: Record<WindowKey, number>;
  volume: number;
  /** USD traded per window, when the source gives it (DexScreener pairs do). */
  volumes?: Record<WindowKey, number>;
  /** Buys and sells per window, when the source gives them (DexScreener pairs do). */
  trades?: Record<WindowKey, { buys: number; sells: number }>;
  liquidity: number;
  marketCap: number;
  url: string;
  dex: string;
  created?: number;
  buys24: number;
  sells24: number;
  buys5: number;
  sells5: number;
  description?: string;
  /** The coin's own pages, as its team listed them on DexScreener. */
  links?: CoinLinks;
};

export type Major = { symbol: string; price: number; change: number };

export type RugReport = {
  label: "Good" | "Risky" | "Bad" | "Unknown";
  score: number | null;
  locked: number | null;
  holders: { address: string; pct: number }[];
  totalHolders: number | null;
  risks: string[];
  mintOn: boolean | null;
  freezeOn: boolean | null;
  /** Fields below feed the safety score (src/lib/safety.ts). Optional so older cached reports still parse. */
  normalised?: number | null;
  dangers?: string[];
  warnings?: string[];
  /** Top holders with pools, lockers and other known program accounts removed. */
  wallets?: { address: string; pct: number; insider: boolean }[];
  insiders?: number | null;
  creator?: string | null;
  devPct?: number | null;
  devLaunches?: number | null;
  rugged?: boolean;
  /** Wallet (owner) → % of supply over RugCheck's top holders. Lets launch checks see who still holds. */
  owners?: { owner: string; pct: number }[];
  /** EVM chains (GoPlus): buy and sell tax in %, null when unknown. */
  tax?: { buy: number | null; sell: number | null };
  /** EVM chains (GoPlus): sells fail. */
  honeypot?: boolean;
};

export class RugFetchError extends Error {
  status: number;
  constructor(status: number) {
    super(`Rug check failed (${status})`);
    this.status = status;
  }
}

type DexPair = {
  chainId: string;
  dexId: string;
  url: string;
  pairAddress: string;
  baseToken: { address: string; name: string; symbol: string };
  priceUsd?: string;
  volume?: Partial<Record<WindowKey, number>>;
  priceChange?: Partial<Record<WindowKey, number>>;
  liquidity?: { usd?: number };
  marketCap?: number;
  fdv?: number;
  pairCreatedAt?: number;
  info?: { imageUrl?: string; header?: string } & RawLinks;
  txns?: Partial<Record<WindowKey, { buys?: number; sells?: number }>>;
};

type FeedMeta = {
  chainId?: string;
  tokenAddress?: string;
  description?: string;
  header?: string;
};

const CHAINS: readonly string[] = KNOWN_CHAINS;

function num(value: unknown) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function sides(pair: DexPair, window: WindowKey) {
  return { buys: num(pair.txns?.[window]?.buys), sells: num(pair.txns?.[window]?.sells) };
}

function toToken(pair: DexPair, meta?: FeedMeta): Token | null {
  const price = num(pair.priceUsd);
  if (!pair.baseToken?.address || price <= 0) return null;
  return {
    id: `${pair.chainId}:${pair.baseToken.address}`,
    chain: pair.chainId,
    address: pair.baseToken.address,
    pair: pair.pairAddress,
    symbol: pair.baseToken.symbol || "?",
    name: pair.baseToken.name || pair.baseToken.symbol || "Unknown",
    image: pair.info?.imageUrl,
    header: pair.info?.header || meta?.header,
    price,
    change: {
      m5: num(pair.priceChange?.m5),
      h1: num(pair.priceChange?.h1),
      h6: num(pair.priceChange?.h6),
      h24: num(pair.priceChange?.h24),
    },
    volume: num(pair.volume?.h24),
    volumes: { m5: num(pair.volume?.m5), h1: num(pair.volume?.h1), h6: num(pair.volume?.h6), h24: num(pair.volume?.h24) },
    trades: pair.txns ? { m5: sides(pair, "m5"), h1: sides(pair, "h1"), h6: sides(pair, "h6"), h24: sides(pair, "h24") } : undefined,
    liquidity: num(pair.liquidity?.usd),
    marketCap: num(pair.marketCap) || num(pair.fdv),
    url: pair.url,
    dex: pair.dexId,
    created: pair.pairCreatedAt,
    buys24: pair.txns?.h24?.buys ?? 0,
    sells24: pair.txns?.h24?.sells ?? 0,
    buys5: pair.txns?.m5?.buys ?? 0,
    sells5: pair.txns?.m5?.sells ?? 0,
    description: meta?.description,
    links: coinLinks(pair.info),
  };
}

function bestByToken(pairs: DexPair[]) {
  const map = new Map<string, DexPair>();
  for (const pair of pairs) {
    const address = pair.baseToken?.address;
    if (!address) continue;
    const key = `${pair.chainId}:${address}`;
    const prev = map.get(key);
    if (!prev || num(pair.liquidity?.usd) > num(prev.liquidity?.usd)) map.set(key, pair);
  }
  return [...map.values()];
}

async function getJson<T>(url: string): Promise<T> {
  const res = await upstreamFetch(url, { timeoutMs: 8000 });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return (await res.json()) as T;
}

type GeckoPools = { data?: { relationships?: { base_token?: { data?: { id?: string } } } }[] };

/**
 * Coins in the busiest pools on a chain right now (GeckoTerminal trending pools). DexScreener's
 * boosts are mostly Solana, so this is what keeps Ethereum, Base and BNB coins on the desk. Never throws.
 */
export async function geckoTrendingCoins(chain: EvmChainId, limit = 30): Promise<string[]> {
  const network = CHAIN_META[chain].gecko;
  try {
    const body = await getJson<GeckoPools>(`https://api.geckoterminal.com/api/v2/networks/${network}/trending_pools?page=1`);
    const out: string[] = [];
    for (const pool of body.data ?? []) {
      const address = geckoTokenAddress(pool.relationships?.base_token?.data?.id, network);
      if (!address || !isMemeCandidate(chain, address) || out.includes(address)) continue;
      out.push(address);
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return [];
  }
}

export async function loadTrending(): Promise<Token[]> {
  const [boosts, profiles, ...evm] = await Promise.all([
    getJson<FeedMeta[]>("https://api.dexscreener.com/token-boosts/top/v1"),
    getJson<FeedMeta[]>("https://api.dexscreener.com/token-profiles/latest/v1"),
    ...FLOOR_CHAINS.map((chain) => geckoTrendingCoins(chain)),
  ]);
  const meta = new Map<string, FeedMeta>();
  for (const item of [...boosts, ...profiles]) {
    if (!item.chainId || !item.tokenAddress) continue;
    const key = `${item.chainId}:${item.tokenAddress}`;
    const prev = meta.get(key);
    meta.set(key, {
      ...prev,
      ...item,
      description: item.description || prev?.description,
      header: item.header || prev?.header,
    });
  }

  const byChain = new Map<string, string[]>();
  for (const item of meta.values()) {
    if (!item.chainId || !item.tokenAddress) continue;
    if (!CHAINS.includes(item.chainId)) continue;
    const list = byChain.get(item.chainId) ?? [];
    if (!list.includes(item.tokenAddress) && list.length < 30) list.push(item.tokenAddress);
    byChain.set(item.chainId, list);
  }
  // Ethereum, Base and BNB: boosted coins first, then the chain's trending pools, 30 per lookup.
  FLOOR_CHAINS.forEach((chain, index) => {
    const list = byChain.get(chain) ?? [];
    for (const address of evm[index] ?? []) {
      if (list.length >= 30) break;
      if (!list.some((have) => have.toLowerCase() === address.toLowerCase())) list.push(address);
    }
    if (list.length) byChain.set(chain, list);
  });

  const batches = await Promise.all(
    [...byChain.entries()].map(async ([chain, addresses]) => {
      try {
        return await getJson<DexPair[]>(
          `https://api.dexscreener.com/tokens/v1/${chain}/${addresses.join(",")}`,
        );
      } catch {
        return [];
      }
    }),
  );

  const tokens = bestByToken(batches.flat())
    .map((pair) => toToken(pair, meta.get(`${pair.chainId}:${pair.baseToken.address}`)))
    .filter((token): token is Token => token !== null && isMemeCandidate(token.chain, token.address, token.symbol) && looksLikeMeme(token));

  // Top 48 by volume, plus a floor of each busy EVM chain (12 Ethereum, 14 Base, 14 BNB) so those
  // chains always have a list.
  return balanceByChain(tokens, 48, TRENDING_FLOORS, FLOOR_CHAINS);
}

/**
 * A fuller list for one EVM chain (when the desk's chain menu is on an EVM chain): the chain's
 * trending pools, pages 1 and 2, priced on DexScreener. Up to 40 coins, by volume.
 */
export async function loadChainTrending(chain: EvmChainId): Promise<Token[]> {
  const network = CHAIN_META[chain].gecko;
  const pages = await Promise.all(
    [1, 2].map((page) =>
      getJson<GeckoPools>(`https://api.geckoterminal.com/api/v2/networks/${network}/trending_pools?page=${page}`).catch(() => ({ data: [] }) as GeckoPools),
    ),
  );
  const addresses: string[] = [];
  for (const body of pages) {
    for (const pool of body.data ?? []) {
      const address = geckoTokenAddress(pool.relationships?.base_token?.data?.id, network);
      if (address && isMemeCandidate(chain, address) && !addresses.includes(address)) addresses.push(address);
    }
  }
  const chunks: string[][] = [];
  for (let i = 0; i < Math.min(addresses.length, 60); i += 30) chunks.push(addresses.slice(i, i + 30));
  const batches = await Promise.all(
    chunks.map((chunk) => getJson<DexPair[]>(`https://api.dexscreener.com/tokens/v1/${chain}/${chunk.join(",")}`).catch(() => [] as DexPair[])),
  );
  return bestByToken(batches.flat().filter((pair) => pair.chainId === chain))
    .map((pair) => toToken(pair))
    .filter((token): token is Token => token !== null && isMemeCandidate(token.chain, token.address, token.symbol) && looksLikeMeme(token))
    .sort((a, b) => b.volume - a.volume)
    .slice(0, 40);
}

export async function searchTokens(query: string): Promise<Token[]> {
  const data = await getJson<{ pairs?: DexPair[] }>(
    `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(query)}`,
  );
  return bestByToken(data.pairs ?? [])
    .map((pair) => toToken(pair))
    .filter((token): token is Token => token !== null)
    .slice(0, 8);
}

/** Every coin a DexScreener search returns (up to ~30 pairs), best pair per coin, on the desk's chains. */
export async function searchAllTokens(query: string, init?: RequestInit): Promise<Token[]> {
  const res = await fetch(`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(query)}`, init);
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  const data = (await res.json()) as { pairs?: DexPair[] };
  return bestByToken((data.pairs ?? []).filter((pair) => CHAINS.includes(pair.chainId as (typeof CHAINS)[number])))
    .map((pair) => toToken(pair))
    .filter((token): token is Token => token !== null);
}

/** One pair, fresh from DexScreener. Used by the open chart to keep price and market cap live. */
export async function loadPairLive(chain: string, pair: string): Promise<Token | null> {
  if (!chain || !pair) return null;
  if (chain === "paper") return (await (await import("@/lib/paper-coins")).loadPaperTokens([pair]))[0] ?? null;
  const data = await getJson<{ pairs?: DexPair[] | null; pair?: DexPair | null }>(
    `https://api.dexscreener.com/latest/dex/pairs/${encodeURIComponent(chain)}/${encodeURIComponent(pair)}`,
  );
  const row = data.pairs?.[0] ?? data.pair ?? null;
  return row ? toToken(row) : null;
}

/** A coin by its token address (best pool by liquidity), fresh from DexScreener. Used by the public API. */
export async function loadTokenLive(chain: string, address: string): Promise<Token | null> {
  if (!chain || !address) return null;
  const pairs = await getJson<DexPair[] | null>(
    `https://api.dexscreener.com/tokens/v1/${encodeURIComponent(chain)}/${encodeURIComponent(address)}`,
  );
  const best = bestByToken(Array.isArray(pairs) ? pairs : []).find((pair) =>
    address.startsWith("0x") ? pair.baseToken.address.toLowerCase() === address.toLowerCase() : pair.baseToken.address === address,
  );
  return best ? toToken(best) : null;
}

export async function loadMajors(): Promise<Major[]> {
  const products = [
    ["SOL", "SOL-USD"],
    ["ETH", "ETH-USD"],
    ["BTC", "BTC-USD"],
  ] as const;
  const rows = await Promise.all(
    products.map(async ([symbol, product]) => {
      try {
        const stats = await getJson<{ last?: string; open?: string }>(
          `https://api.exchange.coinbase.com/products/${product}/stats`,
        );
        const price = num(stats.last);
        const open = num(stats.open);
        return { symbol, price, change: open ? ((price - open) / open) * 100 : 0 };
      } catch {
        return { symbol, price: 0, change: 0 };
      }
    }),
  );
  return rows.filter((row) => row.price > 0);
}

export type Perp = {
  symbol: string;
  name: string;
  group: "chain" | "stock";
  price: number;
  change: number;
};

const CHAIN_PERPS = [
  ["BTC", "Bitcoin", "BTC-USD"],
  ["SOL", "Solana", "SOL-USD"],
  ["ETH", "Ethereum", "ETH-USD"],
  ["BNB", "BNB", "BNB-USD"],
] as const;

export async function loadPerps(): Promise<Perp[]> {
  const chains = await Promise.all(
    CHAIN_PERPS.map(async ([symbol, name, product]) => {
      try {
        const stats = await getJson<{ last?: string; open?: string }>(
          `https://api.exchange.coinbase.com/products/${product}/stats`,
        );
        const price = num(stats.last);
        const open = num(stats.open);
        return { symbol, name, group: "chain" as const, price, change: open ? ((price - open) / open) * 100 : 0 };
      } catch {
        return { symbol, name, group: "chain" as const, price: 0, change: 0 };
      }
    }),
  );
  return chains.filter((row) => row.price > 0);
}

function flag(value: unknown): boolean | null {
  if (value === undefined) return null;
  if (value === null || value === "") return false;
  return true;
}

type RugRaw = {
  score?: number;
  score_normalised?: number;
  totalHolders?: number;
  topHolders?: { address?: string; owner?: string; pct?: number; insider?: boolean }[];
  markets?: { pubkey?: string; lp?: { lpLockedPct?: number } }[];
  risks?: { level?: string; name?: string; description?: string }[];
  token?: { mintAuthority?: string | null; freezeAuthority?: string | null; supply?: number; decimals?: number };
  creator?: string | null;
  creatorBalance?: number | null;
  creatorTokens?: unknown[] | null;
  graphInsidersDetected?: number | null;
  knownAccounts?: Record<string, { name?: string; type?: string }> | null;
  rugged?: boolean;
};

const EMPTY_RUG: RugReport = {
  label: "Unknown",
  score: null,
  locked: null,
  holders: [],
  totalHolders: null,
  risks: [],
  mintOn: null,
  freezeOn: null,
};

/** Fetches the RugCheck report. Throws RugFetchError so callers can back off on 429. */
export async function fetchRug(address: string): Promise<RugReport> {
  const res = await upstreamFetch(`https://api.rugcheck.xyz/v1/tokens/${address}/report`, { timeoutMs: 8000 });
  if (!res.ok) throw new RugFetchError(res.status);
  return parseRug((await res.json()) as RugRaw);
}

/** EVM safety (Ethereum, Base, BNB, Arbitrum, Avalanche) from GoPlus token security (free, no key), in RugCheck's report shape. */
export async function fetchEvmSafety(chain: EvmChainId, address: string): Promise<RugReport> {
  const id = CHAIN_META[chain].goplus;
  const res = await upstreamFetch(`https://api.gopluslabs.io/api/v1/token_security/${id}?contract_addresses=${encodeURIComponent(address.toLowerCase())}`, { timeoutMs: 8000 });
  if (!res.ok) throw new RugFetchError(res.status);
  const body = (await res.json()) as GoPlusResponse;
  // GoPlus answers 200 with its own code: 1 is OK, 4029 is "too many requests".
  if (body.code === 4029) throw new RugFetchError(429);
  if (body.code !== 1) throw new RugFetchError(502);
  return fromGoPlus(pickGoPlus(body, address));
}

export function parseRug(data: RugRaw): RugReport {
  const score = num(data.score_normalised ?? data.score);
  const normalised = num(data.score_normalised);
  const risks = data.risks ?? [];
  const riskName = (risk: { name?: string; description?: string }) => risk.name || risk.description || "";
  const dangers = risks.filter((risk) => risk.level === "danger").map(riskName).filter(Boolean);
  const warnings = risks.filter((risk) => risk.level === "warn").map(riskName).filter(Boolean);
  const dangerCount = dangers.length;
  const lockedRaw = data.markets?.find((market) => typeof market.lp?.lpLockedPct === "number")?.lp?.lpLockedPct;
  const locked = typeof lockedRaw === "number" ? lockedRaw : null;
  // High bar on purpose. Unlocked LP, a single warning, and a middling score stay Good.
  let label: RugReport["label"] = "Good";
  if (normalised >= 88 || dangerCount >= 4) label = "Bad";
  else if (normalised >= 70 || dangerCount >= 2) label = "Risky";
  const top = (data.topHolders ?? []).filter((row) => row.address && typeof row.pct === "number");
  const holders = top.slice(0, 8).map((row) => ({ address: row.address as string, pct: row.pct as number }));

  // Pools, lockers and other program accounts sit in topHolders too. They are not people.
  const programs = new Set<string>();
  for (const market of data.markets ?? []) if (market.pubkey) programs.add(market.pubkey);
  for (const [key, known] of Object.entries(data.knownAccounts ?? {})) {
    if (known?.type && known.type.toUpperCase() !== "CREATOR") programs.add(key);
  }
  const wallets = top
    .filter((row) => !programs.has(row.address as string) && !(row.owner && programs.has(row.owner)))
    .slice(0, 10)
    .map((row) => ({ address: row.address as string, pct: row.pct as number, insider: row.insider === true }));

  const creator = typeof data.creator === "string" && data.creator ? data.creator : null;
  const supply = num(data.token?.supply);
  let devPct: number | null = null;
  if (creator && typeof data.creatorBalance === "number" && supply > 0) {
    devPct = Math.min(100, Math.max(0, (data.creatorBalance / supply) * 100));
  } else if (creator) {
    const held = top.find((row) => row.owner === creator || row.address === creator);
    if (held) devPct = held.pct as number;
  }
  const insiderRows = wallets.filter((row) => row.insider).length;
  const graph = typeof data.graphInsidersDetected === "number" ? data.graphInsidersDetected : null;

  return {
    label,
    score: Number.isFinite(score) ? score : null,
    locked,
    holders,
    totalHolders: typeof data.totalHolders === "number" ? data.totalHolders : null,
    risks: risks.map(riskName).filter(Boolean).slice(0, 4),
    mintOn: flag(data.token?.mintAuthority),
    freezeOn: flag(data.token?.freezeAuthority),
    normalised: typeof data.score_normalised === "number" ? normalised : null,
    dangers,
    warnings,
    wallets,
    insiders: graph != null || data.topHolders ? Math.max(graph ?? 0, insiderRows) : null,
    creator,
    devPct,
    devLaunches: Array.isArray(data.creatorTokens) ? data.creatorTokens.length : null,
    rugged: data.rugged === true,
    owners: ownerShares(top),
  };
}

function ownerShares(rows: { owner?: string; pct?: number }[]) {
  const map = new Map<string, number>();
  for (const row of rows) if (row.owner && typeof row.pct === "number") map.set(row.owner, (map.get(row.owner) ?? 0) + row.pct);
  return [...map.entries()].map(([owner, pct]) => ({ owner, pct }));
}

export async function loadRug(address: string): Promise<RugReport> {
  try {
    return await fetchRug(address);
  } catch {
    return { ...EMPTY_RUG };
  }
}

export function changeOf(token: Token, windowKey: WindowKey) {
  return token.change[windowKey];
}

export function pathPoints(token: Token, windowKey: WindowKey = "h24") {
  const now = token.price;
  const back = (change: number) => {
    const denom = 1 + change / 100;
    return denom > 0.05 ? now / denom : now;
  };
  const all = [
    { label: "24h", v: back(token.change.h24) },
    { label: "6h", v: back(token.change.h6) },
    { label: "1h", v: back(token.change.h1) },
    { label: "5m", v: back(token.change.m5) },
    { label: "Now", v: now },
  ];
  const start = windowKey === "m5" ? 3 : windowKey === "h1" ? 2 : windowKey === "h6" ? 1 : 0;
  return all.slice(start);
}

/**
 * Re-price a set of known tokens in place (DexScreener tokens endpoint, 30 addresses
 * per call). Keeps the feed-only fields (description, header) from the old token,
 * since the pair data doesn't carry them. Tokens that come back empty keep their old row.
 */
export async function refreshTokens(tokens: Token[]): Promise<Token[]> {
  const byChain = new Map<string, string[]>();
  for (const token of tokens) {
    const list = byChain.get(token.chain) ?? [];
    if (!list.includes(token.address)) list.push(token.address);
    byChain.set(token.chain, list);
  }
  const calls: Promise<DexPair[]>[] = [];
  for (const [chain, addresses] of byChain) {
    for (let i = 0; i < addresses.length; i += 30) {
      const chunk = addresses.slice(i, i + 30).join(",");
      calls.push(getJson<DexPair[]>(`https://api.dexscreener.com/tokens/v1/${chain}/${chunk}`).catch(() => []));
    }
  }
  const fresh = new Map<string, Token>();
  for (const pair of bestByToken((await Promise.all(calls)).flat())) {
    const token = toToken(pair);
    if (token) fresh.set(token.id, token);
  }
  return tokens.map((old) => {
    const next = fresh.get(old.id);
    if (!next) return old;
    return {
      ...next,
      image: next.image || old.image,
      header: next.header || old.header,
      description: old.description,
      links: next.links ?? old.links,
    };
  });
}

/**
 * Look up coins by "chain:address" id (DexScreener tokens endpoint, 30 per call,
 * best-liquidity pair per coin). For starred coins that aren't in the trending
 * list. Ids that come back empty are left out. Never throws.
 */
export async function loadTokensByIds(ids: string[]): Promise<Token[]> {
  const byChain = new Map<string, string[]>();
  for (const id of new Set(ids)) {
    const [chain, address] = id.split(":");
    if (!chain || !address) continue;
    const list = byChain.get(chain) ?? [];
    list.push(address);
    byChain.set(chain, list);
  }
  // Coins made on MemeTrack aren't on DexScreener.
  const made = byChain.get("paper") ?? [];
  byChain.delete("paper");
  const madeJob = made.length ? import("@/lib/paper-coins").then((mod) => mod.loadPaperTokens(made)).catch(() => []) : Promise.resolve([]);
  const calls: Promise<DexPair[]>[] = [];
  for (const [chain, addresses] of byChain) {
    for (let i = 0; i < addresses.length; i += 30) {
      const chunk = addresses.slice(i, i + 30).map(encodeURIComponent).join(",");
      calls.push(getJson<DexPair[]>(`https://api.dexscreener.com/tokens/v1/${encodeURIComponent(chain)}/${chunk}`).catch(() => []));
    }
  }
  const out: Token[] = [];
  for (const pair of bestByToken((await Promise.all(calls)).flat())) {
    const token = toToken(pair);
    if (token) out.push(token);
  }
  return [...out, ...(await madeJob)];
}
