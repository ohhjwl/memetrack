import { useEffect, useState, useSyncExternalStore } from "react";
import { createServerFn } from "@tanstack/react-start";
import type { LaunchCheck } from "./launch-check-core";

/** Bundles, snipers and deployer history for one Solana coin. Public chain data; no sign-in needed. */
export const loadLaunchCheck = createServerFn({ method: "POST" })
  .validator((input: { mint?: string }) => {
    const mint = String(input?.mint ?? "").trim();
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) throw new Error("Not a Solana coin address");
    return { mint };
  })
  .handler(async ({ data }): Promise<LaunchCheck> => {
    const { launchCheck } = await import("./launch-check.server");
    return launchCheck(data.mint);
  });

/* ---------- device cache, a couple of requests at a time ---------- */

type Entry = { check: LaunchCheck | null; at: number; failed?: boolean };

const STORE_KEY = "mt-launch-check-v1";
const FRESH_MS = 30 * 60_000;
const FAIL_MS = 2 * 60_000;
const MAX_SAVED = 300;
const MAX_IN_FLIGHT = 2;

const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
const waiting: string[] = [];
const inFlight = new Set<string>();
let version = 0;
let loaded = false;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function hydrate() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "{}") as Record<string, Entry>;
    for (const [mint, entry] of Object.entries(saved)) if (entry?.check && typeof entry.at === "number") cache.set(mint, entry);
  } catch {
    /* optional */
  }
}

function persist() {
  if (typeof window === "undefined" || saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      const rows = [...cache.entries()]
        .filter(([, entry]) => entry.check && !entry.failed)
        .sort((a, b) => b[1].at - a[1].at)
        .slice(0, MAX_SAVED);
      localStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(rows)));
    } catch {
      /* storage full */
    }
  }, 1500);
}

function emit() {
  version += 1;
  for (const listener of listeners) listener();
}

function fresh(entry: Entry | undefined) {
  if (!entry) return false;
  // A scan that could not reach the launch is worth retrying sooner.
  const ttl = entry.failed ? FAIL_MS : entry.check?.scan?.status === "done" ? FRESH_MS : FAIL_MS * 3;
  return Date.now() - entry.at < ttl;
}

function pump() {
  while (inFlight.size < MAX_IN_FLIGHT && waiting.length > 0) {
    const mint = waiting.pop() as string;
    if (fresh(cache.get(mint)) || inFlight.has(mint)) continue;
    inFlight.add(mint);
    loadLaunchCheck({ data: { mint } })
      .then((check) => {
        cache.set(mint, { check, at: Date.now() });
        persist();
      })
      .catch(() => {
        const prev = cache.get(mint);
        cache.set(mint, { check: prev?.check ?? null, at: Date.now(), failed: true });
      })
      .finally(() => {
        inFlight.delete(mint);
        emit();
        pump();
      });
  }
}

function enqueue(mint: string) {
  hydrate();
  if (fresh(cache.get(mint)) || inFlight.has(mint)) return;
  const at = waiting.indexOf(mint);
  if (at >= 0) waiting.splice(at, 1);
  waiting.push(mint);
  pump();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The launch check for a coin. Reads whatever this device already has; asks the server only when
 * `fetch` is on (coin page, launch feed rows on screen), so long token lists never fan out.
 */
export function useLaunchCheck(mint: string | null, fetch: boolean) {
  useSyncExternalStore(subscribe, () => version, () => 0);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (mounted) hydrate();
  const entry = mint && mounted ? cache.get(mint) : undefined;
  useEffect(() => {
    if (mounted && mint && fetch) enqueue(mint);
  }, [mounted, mint, fetch, entry?.at]);
  return { check: entry?.check ?? null, loading: Boolean(mint && fetch && (!entry || inFlight.has(mint))) };
}
