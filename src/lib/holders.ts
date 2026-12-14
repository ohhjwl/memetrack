import { useEffect, useState, useSyncExternalStore } from "react";
import { createServerFn } from "@tanstack/react-start";
import type { HolderBoard } from "./holders-core";

const SOLANA = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const EVM = /^0x[0-9a-fA-F]{40}$/;

/** Top holders and what the dev wallet is doing, for one coin. Public chain data; no sign-in needed. */
export const loadHolders = createServerFn({ method: "POST" })
  .validator((input: { chain?: string; address?: string }) => {
    const chain = String(input?.chain ?? "").trim();
    const address = String(input?.address ?? "").trim();
    if (chain === "solana" ? !SOLANA.test(address) : !EVM.test(address)) throw new Error("Not a coin address");
    return { chain, address };
  })
  .handler(async ({ data }): Promise<HolderBoard | null> => {
    const { holderBoard } = await import("./holders.server");
    return holderBoard(data.chain, data.address);
  });

/** Chains with a holder board. */
export function hasHolders(chain: string) {
  return chain === "solana" || chain === "base" || chain === "bsc" || chain === "ethereum" || chain === "arbitrum" || chain === "avalanche";
}

/* ---------- in-memory cache (live data; not kept on the device) ---------- */

type Entry = { board: HolderBoard | null; at: number; failed?: boolean; error?: string };

/** Coin page refresh. */
export const HOLDERS_MS = 30_000;
const FAIL_MS = 30_000;

const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
const inFlight = new Set<string>();
let version = 0;

const keyOf = (chain: string, address: string) => `${chain}:${chain === "solana" ? address : address.toLowerCase()}`;

function emit() {
  version += 1;
  for (const listener of listeners) listener();
}

function refresh(chain: string, address: string, every: number) {
  const key = keyOf(chain, address);
  const entry = cache.get(key);
  if (inFlight.has(key) || (entry && Date.now() - entry.at < (entry.failed ? FAIL_MS : every))) return;
  inFlight.add(key);
  emit();
  loadHolders({ data: { chain, address } })
    .then((board) => {
      const prev = cache.get(key)?.board ?? null;
      cache.set(key, { board: board ?? prev, at: Date.now(), failed: !board && !prev });
      if (cache.size > 200) cache.delete(cache.keys().next().value as string);
    })
    .catch((error: unknown) => {
      cache.set(key, { board: cache.get(key)?.board ?? null, at: Date.now(), failed: true, error: error instanceof Error ? error.message : "Holder read failed" });
    })
    .finally(() => {
      inFlight.delete(key);
      emit();
    });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Last board this tab has for a coin, without asking the server (ticket warning). */
export function peekHolders(chain: string, address: string) {
  return cache.get(keyOf(chain, address))?.board ?? null;
}

/** The holder board for a coin. `every` > 0 keeps it fresh while the tab is visible; 0 only reads. */
export function useHolders(chain: string, address: string | null, every: number) {
  useSyncExternalStore(subscribe, () => version, () => 0);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const on = Boolean(address && hasHolders(chain));
  const entry = on && mounted ? cache.get(keyOf(chain, address as string)) : undefined;
  useEffect(() => {
    if (!mounted || !on || every <= 0) return;
    const tick = () => {
      if (typeof document === "undefined" || document.visibilityState === "visible") refresh(chain, address as string, every);
    };
    tick();
    const timer = setInterval(tick, Math.min(every, 15_000));
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [mounted, on, chain, address, every]);
  return {
    board: entry?.board ?? null,
    loading: Boolean(on && every > 0 && (!entry || (inFlight.has(keyOf(chain, address as string)) && !entry.board))),
    error: entry?.failed ? (entry.error ?? "Holder read failed") : null,
    updatedAt: entry?.at ?? null,
  };
}
