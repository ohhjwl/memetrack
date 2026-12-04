import { useEffect, useMemo, useRef, useState } from "react";
import { createServerFn } from "@tanstack/react-start";
import { searchAllTokens, type Token } from "@/lib/market";
import {
  NARRATIVES,
  narrativeStats,
  pushHistory,
  toNarrativeCoin,
  type HeatSnapshot,
  type HeatWindow,
  type NarrativeCoin,
  type NarrativeStat,
} from "@/lib/narratives-core";

/* ---------- scan: DexScreener search for each theme's terms ---------- */

const SEARCH_TIMEOUT_MS = 8_000;
const CONCURRENCY = 4;

async function searchTerm(term: string): Promise<Token[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), SEARCH_TIMEOUT_MS);
  try {
    return await searchAllTokens(term, { signal: ctrl.signal, headers: { accept: "application/json" } });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One pass over every theme's search terms (about 25 DexScreener calls, 4 at a time).
 * Coins are kept only when their name or ticker really is the theme, so a search for "cat"
 * that returns "Catalyst" doesn't count. Throws only if every search failed.
 */
export async function scanNarratives(): Promise<NarrativeCoin[]> {
  const terms = [...new Set(NARRATIVES.flatMap((item) => item.search))];
  const found = new Map<string, NarrativeCoin>();
  let failed = 0;
  for (let i = 0; i < terms.length; i += CONCURRENCY) {
    const batch = await Promise.allSettled(terms.slice(i, i + CONCURRENCY).map(searchTerm));
    for (const result of batch) {
      if (result.status === "rejected") {
        failed += 1;
        continue;
      }
      for (const token of result.value) {
        const coin = toNarrativeCoin(token);
        if (coin && !found.has(coin.id)) found.set(coin.id, coin);
      }
    }
  }
  if (failed === terms.length) throw new Error("DexScreener is not answering");
  return [...found.values()];
}

/* ---------- server: one shared scan every few minutes for all visitors ---------- */

const SERVER_TTL_MS = 3 * 60_000;
const SERVER_STALE_MS = 30 * 60_000;
let serverCache: { at: number; coins: NarrativeCoin[] } | null = null;
let serverPending: Promise<NarrativeCoin[]> | null = null;

/** The shared scan, also read by the alerts run (narrative heat alerts). */
export async function sharedScan(): Promise<{ coins: NarrativeCoin[]; at: number }> {
  if (serverCache && Date.now() - serverCache.at < SERVER_TTL_MS) return serverCache;
  if (!serverPending) {
    serverPending = scanNarratives()
      .then((coins) => {
        serverCache = { at: Date.now(), coins };
        return coins;
      })
      .finally(() => {
        serverPending = null;
      });
  }
  try {
    await serverPending;
    return serverCache!;
  } catch (error) {
    // A DexScreener hiccup serves the last good scan for a while instead of an empty panel.
    if (serverCache && Date.now() - serverCache.at < SERVER_STALE_MS) return serverCache;
    throw error;
  }
}

export const loadNarratives = createServerFn({ method: "GET" }).handler(() => sharedScan());

/* ---------- client ---------- */

const POLL_MS = 90_000;
const PREFS_KEY = "mt-narratives";
const HISTORY_KEY = "mt-narratives-history";

type History = Record<HeatWindow, HeatSnapshot[]>;

function readPrefs(): { window: HeatWindow } {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as { window?: unknown };
    return { window: raw.window === "h24" ? "h24" : "h1" };
  } catch {
    return { window: "h1" };
  }
}

function readHistory(): History {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "{}") as Partial<History>;
    return { h1: Array.isArray(raw.h1) ? raw.h1 : [], h24: Array.isArray(raw.h24) ? raw.h24 : [] };
  } catch {
    return { h1: [], h24: [] };
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage blocked: the panel still works for this visit.
  }
}

export type NarrativesState = {
  stats: NarrativeStat[];
  window: HeatWindow;
  setWindow: (window: HeatWindow) => void;
  history: HeatSnapshot[];
  loading: boolean;
  error: string | null;
  updatedAt: number | null;
  /** How many themed coins the stats are built from. */
  coins: number;
};

/**
 * Themes and their heat. The scan (server, shared 3 min cache; the browser runs it itself
 * if the server can't) supplies most coins; the desk's own trending list is merged on top,
 * since its prices are fresher. Heat per theme is kept on this device every ~10 minutes
 * for 6 hours to draw the sparklines.
 */
export function useNarratives(deskTokens: Token[], active = true): NarrativesState {
  const [scan, setScan] = useState<{ coins: NarrativeCoin[]; at: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [window, setWindowState] = useState<HeatWindow>("h1");
  const [history, setHistory] = useState<History>({ h1: [], h24: [] });
  const loaded = useRef(false);

  useEffect(() => {
    setWindowState(readPrefs().window);
    setHistory(readHistory());
    loaded.current = true;
  }, []);

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      if (document.visibilityState === "hidden") {
        timer = setTimeout(tick, POLL_MS);
        return;
      }
      try {
        let result: { coins: NarrativeCoin[]; at: number };
        try {
          result = await loadNarratives();
        } catch {
          result = { coins: await scanNarratives(), at: Date.now() };
        }
        if (stopped) return;
        setScan(result);
        setError(null);
      } catch (err) {
        if (!stopped) setError(err instanceof Error ? err.message : "Could not load themes");
      } finally {
        if (!stopped) {
          setLoading(false);
          timer = setTimeout(tick, POLL_MS);
        }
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

  const coins = useMemo(() => {
    const desk = deskTokens.map(toNarrativeCoin).filter((coin): coin is NarrativeCoin => coin !== null);
    return [...(scan?.coins ?? []), ...desk];
  }, [scan, deskTokens]);

  const both = useMemo(() => {
    const now = Date.now();
    return { h1: narrativeStats(coins, "h1", now), h24: narrativeStats(coins, "h24", now) };
  }, [coins]);

  // Record heat for both windows whenever fresh numbers land.
  useEffect(() => {
    if (!loaded.current || both.h1.length === 0) return;
    const at = Date.now();
    setHistory((prev) => {
      const next: History = {
        h1: pushHistory(prev.h1, { at, heat: Object.fromEntries(both.h1.map((item) => [item.id, item.heat])) }),
        h24: pushHistory(prev.h24, { at, heat: Object.fromEntries(both.h24.map((item) => [item.id, item.heat])) }),
      };
      save(HISTORY_KEY, next);
      return next;
    });
  }, [both]);

  const setWindow = (next: HeatWindow) => {
    setWindowState(next);
    save(PREFS_KEY, { window: next });
  };

  return {
    stats: both[window],
    window,
    setWindow,
    history: history[window],
    loading: loading && coins.length === 0,
    error: coins.length === 0 ? error : null,
    updatedAt: scan?.at ?? null,
    coins: new Set(coins.map((coin) => coin.id)).size,
  };
}
