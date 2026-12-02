import { useEffect, useSyncExternalStore } from "react";
import { createServerFn } from "@tanstack/react-start";
import {
  buildStats,
  diffLiquidity,
  mergeEvents,
  parsePools,
  parseTrades,
  pickTradePools,
  poolEvents,
  type ChainEvent,
  type ChainStats,
  type EpochInfo,
  type GeckoPools,
  type GeckoTrades,
  type LiqSeen,
  type PerfSample,
  type PoolSnap,
  type PrioFee,
} from "@/lib/chain-core";

/**
 * Chain tracker data. One "round" reads GeckoTerminal's trending Solana pools,
 * the trades over $500 of a few of them (rotating, to stay inside Gecko's free
 * rate limit), and the newest pools, then diffs pool liquidity against the last
 * round. The server runs rounds for everyone with a short shared cache; if the
 * server function fails the browser runs them itself.
 */

const GECKO = "https://api.geckoterminal.com/api/v2/networks/solana";
const TRADE_POOLS_PER_ROUND = 3;
const TRENDING_EVERY_MS = 30_000;

async function getJson<T>(url: string, timeoutMs = 8000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

type RoundState = {
  round: number;
  trending: { at: number; pools: PoolSnap[] };
  seen: Map<string, LiqSeen>;
  events: ChainEvent[];
  at: number;
};

function freshState(): RoundState {
  return { round: 0, trending: { at: 0, pools: [] }, seen: new Map(), events: [], at: 0 };
}

/** One round. `newPools` lets the server reuse the launch feed's cached list. */
async function runRound(state: RoundState, newPools: () => Promise<PoolSnap[]>): Promise<RoundState> {
  const now = Date.now();
  let trending = state.trending;
  if (now - trending.at >= TRENDING_EVERY_MS || trending.pools.length === 0) {
    try {
      const body = await getJson<GeckoPools>(`${GECKO}/trending_pools?include=base_token&page=1`);
      const pools = parsePools(body);
      if (pools.length) trending = { at: now, pools };
    } catch {
      /* keep the last list */
    }
  }
  const picks = pickTradePools(trending.pools, state.round, TRADE_POOLS_PER_ROUND);
  const [fresh, ...tradeLists] = await Promise.all([
    newPools().catch(() => [] as PoolSnap[]),
    ...picks.map((pool) =>
      getJson<GeckoTrades>(`${GECKO}/pools/${pool.pair}/trades?trade_volume_in_usd_greater_than=500`)
        .then((body) => parseTrades(body, pool))
        .catch(() => [] as ChainEvent[]),
    ),
  ]);
  if (trending.pools.length === 0 && fresh.length === 0) throw new Error("Chain data is not answering");
  // Trending pools are only re-read every 30 s; diff them only when they were.
  const diffPools = trending.at === now ? [...trending.pools, ...fresh] : fresh;
  const liq = diffLiquidity(state.seen, diffPools, now);
  const events = mergeEvents([state.events, poolEvents(fresh, now), liq.events, ...tradeLists], now);
  return { round: state.round + 1, trending, seen: liq.seen, events, at: now };
}

export type ChainFeed = { events: ChainEvent[]; at: number; pools: PoolSnap[] };

/* ---------- server ---------- */

const FEED_TTL_MS = 15_000;
let serverState: RoundState = freshState();
let serverPending: Promise<RoundState> | null = null;

export const loadChainFeed = createServerFn({ method: "GET" }).handler(async (): Promise<ChainFeed> => {
  if (Date.now() - serverState.at >= FEED_TTL_MS) {
    if (!serverPending) {
      serverPending = runRound(serverState, async () => {
        const { sharedLaunches } = await import("./launches");
        const { rows } = await sharedLaunches();
        return rows.map(launchToSnap);
      })
        .then((next) => (serverState = next))
        .finally(() => {
          serverPending = null;
        });
    }
    try {
      await serverPending;
    } catch (error) {
      if (!serverState.at || Date.now() - serverState.at > 120_000) throw error;
    }
  }
  return { events: serverState.events, at: serverState.at, pools: serverState.trending.pools };
});

type LaunchLike = {
  address: string;
  symbol: string;
  name: string;
  image?: string;
  pair: string;
  dex: string;
  price: number;
  marketCap: number;
  liquidity: number;
  volume: number;
  created?: number;
};

function launchToSnap(row: LaunchLike): PoolSnap {
  return {
    address: row.address,
    symbol: row.symbol,
    name: row.name,
    image: row.image,
    pair: row.pair,
    dex: row.dex,
    price: row.price,
    marketCap: row.marketCap,
    liquidity: row.liquidity,
    volume24: row.volume,
    created: row.created,
  };
}

const STATS_TTL_MS = 15_000;
let statsCache: ChainStats | null = null;

export const loadChainStats = createServerFn({ method: "GET" }).handler(async (): Promise<ChainStats> => {
  if (statsCache && Date.now() - statsCache.at < STATS_TTL_MS) return statsCache;
  const { rpc, solPriceUsd } = await import("./payments/solana.server");
  const [perf, epoch, fees, sol] = await Promise.allSettled([
    rpc<PerfSample[]>("getRecentPerformanceSamples", [5]),
    rpc<EpochInfo>("getEpochInfo", []),
    rpc<PrioFee[]>("getRecentPrioritizationFees", [[]]),
    solPriceUsd(),
  ]);
  if (perf.status === "rejected" && epoch.status === "rejected") {
    if (statsCache) return statsCache;
    throw new Error("Solana RPC did not answer");
  }
  statsCache = buildStats({
    perf: perf.status === "fulfilled" ? perf.value : [],
    epoch: epoch.status === "fulfilled" ? epoch.value : null,
    fees: fees.status === "fulfilled" ? fees.value : [],
    solUsd: sol.status === "fulfilled" ? sol.value : (statsCache?.solUsd ?? 0),
  });
  return statsCache;
});

/* ---------- browser fallback ---------- */

let browserState: RoundState = freshState();

async function browserFeed(): Promise<ChainFeed> {
  browserState = await runRound(browserState, async () =>
    parsePools(await getJson<GeckoPools>(`${GECKO}/new_pools?include=base_token&page=1`)),
  );
  return { events: browserState.events, at: browserState.at, pools: browserState.trending.pools };
}

async function browserRpc<T>(method: string, params: unknown[]): Promise<T> {
  for (const url of ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"]) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      const body = (await res.json()) as { result?: T; error?: unknown };
      if (res.ok && !body.error) return body.result as T;
    } catch {
      /* next */
    }
  }
  throw new Error("Solana RPC did not answer");
}

async function browserStats(): Promise<ChainStats> {
  const [perf, epoch, fees, sol] = await Promise.allSettled([
    browserRpc<PerfSample[]>("getRecentPerformanceSamples", [5]),
    browserRpc<EpochInfo>("getEpochInfo", []),
    browserRpc<PrioFee[]>("getRecentPrioritizationFees", [[]]),
    import("./jupiter").then((m) => m.solPriceUsd()),
  ]);
  if (perf.status === "rejected" && epoch.status === "rejected") throw new Error("Solana RPC did not answer");
  return buildStats({
    perf: perf.status === "fulfilled" ? perf.value : [],
    epoch: epoch.status === "fulfilled" ? epoch.value : null,
    fees: fees.status === "fulfilled" ? fees.value : [],
    solUsd: sol.status === "fulfilled" ? sol.value : 0,
  });
}

/* ---------- shared browser store: one poller, however many views show it ---------- */

export const CHAIN_POLL_MS = 15_000;
const STATS_POLL_MS = 20_000;
const CACHE_KEY = "mt-chain-cache";

export type ChainState = {
  events: ChainEvent[];
  pools: PoolSnap[];
  /** Event id → when this browser first saw it (drives the arrival highlight). */
  arrived: Record<string, number>;
  stats: ChainStats | null;
  updatedAt: number | null;
  loading: boolean;
  error: string | null;
  statsError: string | null;
};

function readCache(): ChainEvent[] {
  try {
    const raw = JSON.parse(sessionStorage.getItem(CACHE_KEY) ?? "[]") as unknown;
    return Array.isArray(raw) ? mergeEvents([raw.filter((e): e is ChainEvent => !!e && typeof e.id === "string" && !!e.token)]) : [];
  } catch {
    return [];
  }
}

let state: ChainState = { events: [], pools: [], arrived: {}, stats: null, updatedAt: null, loading: true, error: null, statsError: null };
const listeners = new Set<() => void>();
let users = 0;
let feedTimer: ReturnType<typeof setTimeout> | null = null;
let statsTimer: ReturnType<typeof setTimeout> | null = null;
let primed = false;

function set(patch: Partial<ChainState>) {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}

function applyFeed(feed: ChainFeed) {
  const now = Date.now();
  const first = state.updatedAt == null && state.events.length === 0;
  const events = mergeEvents([state.events, feed.events], now);
  const arrived: Record<string, number> = {};
  for (const event of events) arrived[event.id] = state.arrived[event.id] ?? (first ? 0 : now);
  set({ events, pools: feed.pools.length ? feed.pools : state.pools, arrived, updatedAt: feed.at || now, loading: false, error: null });
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify(events.slice(0, 150)));
  } catch {
    /* storage full: fine */
  }
}

async function tickFeed() {
  feedTimer = null;
  if (users === 0) return;
  if (document.visibilityState !== "hidden") {
    try {
      let feed: ChainFeed;
      try {
        feed = await loadChainFeed();
      } catch {
        feed = await browserFeed();
      }
      applyFeed(feed);
    } catch (error) {
      set({ loading: false, error: error instanceof Error ? error.message : "Could not load chain activity" });
    }
  }
  if (users > 0 && !feedTimer) feedTimer = setTimeout(tickFeed, CHAIN_POLL_MS);
}

async function tickStats() {
  statsTimer = null;
  if (users === 0) return;
  if (document.visibilityState !== "hidden") {
    try {
      let stats: ChainStats;
      try {
        stats = await loadChainStats();
      } catch {
        stats = await browserStats();
      }
      set({ stats, statsError: null });
    } catch (error) {
      set({ statsError: error instanceof Error ? error.message : "Network stats unavailable" });
    }
  }
  if (users > 0 && !statsTimer) statsTimer = setTimeout(tickStats, STATS_POLL_MS);
}

function onVisible() {
  if (document.visibilityState !== "visible" || users === 0) return;
  if (feedTimer) {
    clearTimeout(feedTimer);
    void tickFeed();
  }
  if (statsTimer) {
    clearTimeout(statsTimer);
    void tickStats();
  }
}

function start() {
  users += 1;
  if (users > 1) return;
  if (!primed) {
    primed = true;
    const cached = readCache();
    if (cached.length) set({ events: cached, arrived: Object.fromEntries(cached.map((e) => [e.id, 0])) });
  }
  document.addEventListener("visibilitychange", onVisible);
  void tickFeed();
  void tickStats();
}

function stop() {
  users = Math.max(0, users - 1);
  if (users > 0) return;
  if (feedTimer) clearTimeout(feedTimer);
  if (statsTimer) clearTimeout(statsTimer);
  feedTimer = statsTimer = null;
  document.removeEventListener("visibilitychange", onVisible);
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const SERVER_SNAPSHOT: ChainState = state;

/** Live chain activity + network stats. Polls while at least one mounted user is `active`. */
export function useChain(active = true): ChainState {
  useEffect(() => {
    if (!active) return;
    start();
    return stop;
  }, [active]);
  return useSyncExternalStore(subscribe, () => state, () => SERVER_SNAPSHOT);
}

/** New rows stay highlighted this long. */
export const FRESH_MS = 8_000;
