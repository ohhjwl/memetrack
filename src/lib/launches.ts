import { useEffect, useRef, useState } from "react";
import { createServerFn } from "@tanstack/react-start";
import {
  mergeLaunches,
  parseDexPairs,
  parseGecko,
  profileAddresses,
  type DexPairLite,
  type DexProfile,
  type GeckoNewPools,
  type Launch,
} from "@/lib/launches-core";

const GECKO = "https://api.geckoterminal.com/api/v2/networks/solana/new_pools";
const DEX_PROFILES = "https://api.dexscreener.com/token-profiles/latest/v1";
const DEX_TOKENS = "https://api.dexscreener.com/tokens/v1/solana/";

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

async function fromGecko(): Promise<Launch[]> {
  // Two pages = the 40 newest pools across every Solana dex.
  const pages = await Promise.allSettled(
    [1, 2].map((page) => getJson<GeckoNewPools>(`${GECKO}?include=base_token&page=${page}`)),
  );
  return pages.flatMap((page) => (page.status === "fulfilled" ? parseGecko(page.value) : []));
}

async function fromDex(): Promise<Launch[]> {
  const profiles = await getJson<DexProfile[]>(DEX_PROFILES);
  const addresses = profileAddresses(Array.isArray(profiles) ? profiles : []);
  if (addresses.length === 0) return [];
  const pairs = await getJson<DexPairLite[]>(`${DEX_TOKENS}${addresses.join(",")}`);
  return parseDexPairs(Array.isArray(pairs) ? pairs : [], profiles);
}

/** Both sources, merged. Throws only when both fail, so one outage never blanks the feed. */
export async function fetchLaunches(): Promise<Launch[]> {
  const [gecko, dex] = await Promise.allSettled([fromGecko(), fromDex()]);
  if (gecko.status === "rejected" && dex.status === "rejected") throw new Error("Launch sources are not answering");
  const lists = [gecko, dex].flatMap((item) => (item.status === "fulfilled" ? [item.value] : []));
  if (lists.every((list) => list.length === 0) && (gecko.status === "rejected" || dex.status === "rejected")) {
    throw new Error("Launch sources are not answering");
  }
  return mergeLaunches(lists);
}

/* ---------- server: one shared fetch every few seconds for all visitors ---------- */

const SERVER_TTL_MS = 6_000;
let serverCache: { at: number; rows: Launch[] } | null = null;
let serverPending: Promise<Launch[]> | null = null;

/** The shared launch list (6 s cache). Also read by the chain tracker for new pools. */
export async function sharedLaunches(): Promise<{ rows: Launch[]; at: number }> {
  if (serverCache && Date.now() - serverCache.at < SERVER_TTL_MS) return { rows: serverCache.rows, at: serverCache.at };
  if (!serverPending) {
    serverPending = fetchLaunches()
      .then((rows) => {
        serverCache = { at: Date.now(), rows };
        return rows;
      })
      .finally(() => {
        serverPending = null;
      });
  }
  try {
    const rows = await serverPending;
    return { rows, at: serverCache?.at ?? Date.now() };
  } catch (error) {
    // Serve the last good list for a while rather than an error.
    if (serverCache && Date.now() - serverCache.at < 120_000) return { rows: serverCache.rows, at: serverCache.at };
    throw error;
  }
}

export const loadLaunches = createServerFn({ method: "GET" }).handler(() => sharedLaunches());

/* ---------- client hook ---------- */

export const LAUNCH_POLL_MS = 8_000;
/** A row counts as "just in" for this long after it first appears. */
const FRESH_MS = 6_000;

export type LaunchState = {
  rows: Launch[];
  /** Address → time it first showed up in this session. Drives the arrival highlight. */
  arrived: Record<string, number>;
  updatedAt: number | null;
  loading: boolean;
  error: string | null;
  /** How many new coins the last update added. */
  added: number;
};

/**
 * Polls the launch feed while `active` and the tab is visible. `paused` keeps the list still
 * (so a row does not move under the cursor) but keeps polling in the background, then applies
 * everything at once on resume.
 */
export function useLaunches(active: boolean, paused: boolean) {
  const [state, setState] = useState<LaunchState>({ rows: [], arrived: {}, updatedAt: null, loading: true, error: null, added: 0 });
  const latest = useRef<{ rows: Launch[]; at: number } | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const apply = (rows: Launch[], at: number) => {
    setState((prev) => {
      const now = Date.now();
      const first = prev.updatedAt == null;
      const arrived: Record<string, number> = {};
      let added = 0;
      for (const row of rows) {
        const seen = prev.arrived[row.address];
        if (seen != null) arrived[row.address] = seen;
        else {
          // Coins in the very first load are not "new", so the whole list does not flash.
          arrived[row.address] = first ? 0 : now;
          if (!first) added += 1;
        }
      }
      return { rows, arrived, updatedAt: at, loading: false, error: null, added };
    });
  };

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const tick = async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        timer = setTimeout(tick, LAUNCH_POLL_MS);
        return;
      }
      try {
        let result: { rows: Launch[]; at: number };
        try {
          result = await loadLaunches();
        } catch {
          // Server function down (local dev without the server, cold start error): go direct.
          result = { rows: await fetchLaunches(), at: Date.now() };
        }
        if (stopped) return;
        latest.current = result;
        if (!pausedRef.current) apply(result.rows, result.at);
      } catch (error) {
        if (stopped) return;
        setState((prev) => ({ ...prev, loading: false, error: error instanceof Error ? error.message : "Could not load launches" }));
      } finally {
        if (!stopped) timer = setTimeout(tick, LAUNCH_POLL_MS);
      }
    };

    void tick();
    const onVisible = () => {
      if (document.visibilityState === "visible" && timer) {
        clearTimeout(timer);
        void tick();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active]);

  // Resume: apply whatever arrived while paused.
  useEffect(() => {
    if (!paused && latest.current && latest.current.at !== state.updatedAt) apply(latest.current.rows, latest.current.at);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused]);

  const isFresh = (address: string, now = Date.now()) => {
    const at = state.arrived[address];
    return at != null && at > 0 && now - at < FRESH_MS;
  };

  return { ...state, isFresh, pendingWhilePaused: paused && latest.current != null && latest.current.at !== state.updatedAt };
}
