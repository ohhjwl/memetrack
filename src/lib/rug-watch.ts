import { useEffect, useState, useSyncExternalStore } from "react";
import { createServerFn } from "@tanstack/react-start";
import type { RugWatch } from "./rug-watch-core";

/** Live holdings of the deployer, bundle and snipers, and the deployer's recent moves. Public chain data. */
export const loadRugWatch = createServerFn({ method: "POST" })
  .validator((input: { mint?: string }) => {
    const mint = String(input?.mint ?? "").trim();
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) throw new Error("Not a Solana coin address");
    return { mint };
  })
  .handler(async ({ data }): Promise<RugWatch | null> => {
    const { rugWatch } = await import("./rug-watch.server");
    return rugWatch(data.mint);
  });

/* ---------- in-memory cache (live data is not worth keeping on the device) ---------- */

type Entry = { watch: RugWatch | null; at: number; failed?: boolean };

/** Coin page refresh. List rows refresh slower, and only while on screen. */
export const LIVE_MS = 15_000;
export const ROW_MS = 60_000;
const FAIL_MS = 30_000;
const MAX_IN_FLIGHT = 2;

const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
const waiting: string[] = [];
const inFlight = new Set<string>();
let version = 0;

function emit() {
  version += 1;
  for (const listener of listeners) listener();
}

function due(mint: string, every: number) {
  const entry = cache.get(mint);
  if (!entry) return true;
  return Date.now() - entry.at >= (entry.failed ? FAIL_MS : every);
}

function pump() {
  while (inFlight.size < MAX_IN_FLIGHT && waiting.length > 0) {
    const mint = waiting.pop() as string;
    if (inFlight.has(mint)) continue;
    inFlight.add(mint);
    loadRugWatch({ data: { mint } })
      .then((watch) => {
        const prev = cache.get(mint)?.watch ?? null;
        cache.set(mint, { watch: watch ?? prev, at: Date.now(), failed: !watch && !prev });
        if (cache.size > 400) cache.delete(cache.keys().next().value as string);
      })
      .catch(() => {
        cache.set(mint, { watch: cache.get(mint)?.watch ?? null, at: Date.now(), failed: true });
      })
      .finally(() => {
        inFlight.delete(mint);
        emit();
        pump();
      });
  }
}

function enqueue(mint: string, every: number) {
  if (!due(mint, every) || inFlight.has(mint)) return;
  const at = waiting.indexOf(mint);
  if (at >= 0) waiting.splice(at, 1);
  waiting.push(mint);
  pump();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Last watch this tab has for a coin, without asking the server (sniper bar, long lists). */
export function peekRugWatch(mint: string) {
  return cache.get(mint)?.watch ?? null;
}

/**
 * The live rug watch for a Solana coin. `every` > 0 keeps it fresh while the tab is visible
 * (coin page: LIVE_MS, Launches rows on screen: ROW_MS); 0 only reads what this tab has.
 */
export function useRugWatch(mint: string | null, every: number) {
  useSyncExternalStore(subscribe, () => version, () => 0);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const entry = mint && mounted ? cache.get(mint) : undefined;
  useEffect(() => {
    if (!mounted || !mint || every <= 0) return;
    const tick = () => {
      if (typeof document === "undefined" || document.visibilityState === "visible") enqueue(mint, every);
    };
    tick();
    const timer = setInterval(tick, Math.min(every, 15_000));
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [mounted, mint, every]);
  return { watch: entry?.watch ?? null, loading: Boolean(mint && every > 0 && !entry), updatedAt: entry?.at ?? null };
}
