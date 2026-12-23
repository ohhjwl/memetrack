import { useEffect, useSyncExternalStore } from "react";
import { refreshTokens, type Token } from "@/lib/market";
import { addCalls, pickCalls, readCalls, trackCalls, type Call } from "@/lib/callouts-core";

/**
 * One live list of callouts for the whole desk, so the Callouts panel and the coin chart always
 * show the same calls. `useCalloutsEngine` (mounted once, by the desk) re-prices every 15 s and
 * finds new ones; `useCallouts` reads.
 */

const REFRESH_MS = 15_000;
const STORE_KEY = "mt-callouts";

export type CalloutsState = { calls: Call[]; updated: number; failed: boolean };

const EMPTY: CalloutsState = { calls: [], updated: 0, failed: false };
let state = EMPTY;
let loaded = false;
const listeners = new Set<() => void>();

function set(patch: Partial<CalloutsState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useCallouts(): CalloutsState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => EMPTY,
  );
}

function load() {
  if (loaded) return;
  loaded = true;
  try {
    set({ calls: readCalls(localStorage.getItem(STORE_KEY), Date.now()) });
  } catch {
    // Storage blocked: start empty.
  }
}

/** The desk's coins, and the newest price of each coin the feed cares about. */
let basis: Token[] = [];
const live = new Map<string, Token>();
const seen = new WeakSet<Token>();

/**
 * Take in fresh rows. New calls (`pick`) are ranked against every desk coin, not just the rows that
 * changed, and only after a re-price: the desk's own list can be a copy from minutes ago, and a call
 * must be written down at the price of that moment.
 */
function commit(fresh: Token[], pick: boolean) {
  const now = Date.now();
  for (const token of fresh) live.set(token.id, token);
  const tracked = trackCalls(state.calls, live, now);
  const pool = basis.map((token) => live.get(token.id) ?? token);
  const next = addCalls(tracked, pick ? pickCalls(pool, tracked, now) : [], now);
  const keep = new Set([...pool.map((token) => token.id), ...next.map((call) => call.id)]);
  for (const id of live.keys()) if (!keep.has(id)) live.delete(id);
  set({ calls: next, updated: now, failed: false });
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the feed still works for this visit.
  }
}

/** Keeps the store current from the desk's coin list. Call it once. */
export function useCalloutsEngine(tokens: Token[]) {
  useEffect(() => {
    load();
    basis = tokens;
    // The open chart re-prices one coin every 5 s and hands back the same objects for the rest.
    // Only the rows that changed count, or the others would fall back to an older price.
    const fresh = tokens.filter((token) => !seen.has(token));
    for (const token of fresh) seen.add(token);
    if (fresh.length) commit(fresh, false);
  }, [tokens]);

  const ready = tokens.length > 0;
  useEffect(() => {
    if (!ready) return;
    let stop = false;
    let busy = false;
    const pull = () => {
      if (busy || document.visibilityState === "hidden" || basis.length === 0) return;
      const coins = new Map([...state.calls.map((call) => call.token), ...basis].map((token) => [token.id, token]));
      const asked = [...coins.values()];
      busy = true;
      refreshTokens(asked)
        .then((rows) => {
          if (stop) return;
          // refreshTokens hands back the old row for a coin it got no answer for.
          const fresh = rows.filter((row, i) => row !== asked[i]);
          if (fresh.length) commit(fresh, true);
          else set({ failed: true });
        })
        .catch(() => {
          if (!stop) set({ failed: true });
        })
        .finally(() => {
          busy = false;
        });
    };
    pull();
    const id = window.setInterval(pull, REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") pull();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [ready]);
}
