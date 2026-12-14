import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { cancelOrder, placeOrder, syncOrders } from "@/lib/orders";
import type { NewOrder, OrderMetric, PaperOrder } from "@/lib/orders-core";
import { answerWalletOrder, cancelWalletOrder, claimWalletOrder, placeWalletOrders, syncWalletOrders } from "@/lib/wallet-orders";
import { awaitingApproval, type NewWalletOrder, type WalletOrder } from "@/lib/wallet-orders-core";

const APPLIED = "mt-orders-applied";
const POLL_MS = 5_000;
const HIDDEN_POLL_MS = 30_000;

function readApplied(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(APPLIED) || "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string").slice(0, 300) : [];
  } catch {
    return [];
  }
}

function writeApplied(ids: string[]) {
  try {
    localStorage.setItem(APPLIED, JSON.stringify(ids.slice(0, 300)));
  } catch {
    /* storage blocked: worst case a fill is shown twice on this device */
  }
}

/**
 * Paper orders for the signed-in trader. Orders live and fill on the server;
 * this keeps the list fresh, asks the server to check triggers every few seconds
 * while the desk is open, and hands each new fill to `onFilled` once so the
 * desk's own paper book can mirror it.
 */
export function usePaperOrders(enabled: boolean, onFilled: (order: PaperOrder) => boolean) {
  const sync = useServerFn(syncOrders);
  const place = useServerFn(placeOrder);
  const cancel = useServerFn(cancelOrder);
  const [orders, setOrders] = useState<PaperOrder[]>([]);
  const [ready, setReady] = useState(false);
  const filled = useRef(onFilled);
  filled.current = onFilled;
  const busy = useRef(false);

  const take = useCallback((list: PaperOrder[]) => {
    setOrders(list);
    setReady(true);
    const applied = readApplied();
    const seen = new Set(applied);
    const fresh = list.filter((order) => order.status === "filled" && !seen.has(order.id)).reverse();
    if (!fresh.length) return;
    const done: string[] = [];
    for (const order of fresh) {
      // false means "try again later" (e.g. the paper book hasn't loaded yet).
      if (filled.current(order)) done.push(order.id);
    }
    if (done.length) writeApplied([...done, ...applied]);
  }, []);

  const refresh = useCallback(() => {
    if (!enabled || busy.current) return;
    busy.current = true;
    void sync()
      .then((result) => take(result.orders))
      .catch(() => {
        /* offline or signed out: try again on the next tick */
      })
      .finally(() => {
        busy.current = false;
      });
  }, [enabled, sync, take]);

  useEffect(() => {
    if (!enabled) {
      setOrders([]);
      setReady(false);
      return;
    }
    refresh();
    let timer = 0;
    const tick = () => {
      refresh();
      timer = window.setTimeout(tick, document.visibilityState === "visible" ? POLL_MS : HIDDEN_POLL_MS);
    };
    timer = window.setTimeout(tick, POLL_MS);
    const wake = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [enabled, refresh]);

  return {
    orders,
    ready,
    refresh,
    place: async (input: Omit<NewOrder, "tokenId">): Promise<{ ok: true } | { ok: false; reason: string }> => {
      try {
        const result = await place({ data: input });
        if (!result.ok) return result;
        take(result.orders);
        return { ok: true };
      } catch {
        return { ok: false, reason: "Couldn't reach the server. Check you're signed in and try again." };
      }
    },
    cancel: async (id: string) => {
      const result = await cancel({ data: { id } });
      take(result.orders);
    },
    cancelAll: async (tokenId?: string) => {
      const result = await cancel({ data: { all: true, tokenId } });
      take(result.orders);
    },
  };
}

// ---------------------------------------------------------------- wallet stop-losses

/**
 * A stop-loss on a real wallet position. Jupiter's on-chain limit orders only fire
 * when the price gets better, so a stop (sell when it falls) is watched by the
 * desk: while it is open, a crossed stop asks the wallet to approve a market sell.
 * Kept on this device only; nothing here can move funds without a wallet approval.
 */
export type WalletStop = {
  id: string;
  wallet: string;
  tokenId: string;
  mint: string;
  symbol: string;
  triggerPrice: number;
  metric: OrderMetric;
  target: number;
  /** Share of the wallet's balance to sell, 0 to 1. */
  fraction: number;
  createdAt: number;
  state: "armed" | "fired";
  firedAt?: number;
  /** Fires when the price rises to the trigger (a desk-watched take profit, used by wallet copies). */
  above?: boolean;
};

const STOPS = "mt-wallet-stops";

export function readWalletStops(): WalletStop[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STOPS) || "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((row): row is WalletStop => Boolean(row) && typeof row.id === "string" && typeof row.mint === "string" && Number(row.triggerPrice) > 0)
      .slice(0, 40);
  } catch {
    return [];
  }
}

export function writeWalletStops(stops: WalletStop[]) {
  try {
    localStorage.setItem(STOPS, JSON.stringify(stops.slice(0, 40)));
  } catch {
    /* storage blocked: stops live for this session only */
  }
}

/** Live USD prices for Solana mints, straight from DexScreener (deepest pool wins). */
export async function mintPrices(mints: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const list = [...new Set(mints)].slice(0, 90);
  for (let i = 0; i < list.length; i += 30) {
    try {
      const res = await fetch(`https://api.dexscreener.com/tokens/v1/solana/${list.slice(i, i + 30).join(",")}`);
      if (!res.ok) continue;
      const pairs = (await res.json()) as { baseToken?: { address?: string }; priceUsd?: string; liquidity?: { usd?: number } }[];
      const depth = new Map<string, number>();
      for (const pair of Array.isArray(pairs) ? pairs : []) {
        const mint = pair.baseToken?.address ?? "";
        const px = Number(pair.priceUsd);
        const liq = Number(pair.liquidity?.usd) || 0;
        if (!mint || !(px > 0)) continue;
        if (!out.has(mint) || liq > (depth.get(mint) ?? 0)) {
          out.set(mint, px);
          depth.set(mint, liq);
        }
      }
    } catch {
      /* try again next tick */
    }
  }
  return out;
}

// ---------------------------------------------------------------- watched wallet orders (server)

/**
 * Wallet orders the server watches for the signed-in trader (see
 * wallet-orders-core.ts). The desk polls every few seconds while open, which
 * also runs the user's own checks. `awaiting` are the orders that hit and wait
 * for the owner to approve the swap in their wallet.
 */
export function useWalletOrders(enabled: boolean) {
  const sync = useServerFn(syncWalletOrders);
  const place = useServerFn(placeWalletOrders);
  const cancel = useServerFn(cancelWalletOrder);
  const claim = useServerFn(claimWalletOrder);
  const answer = useServerFn(answerWalletOrder);
  const [orders, setOrders] = useState<WalletOrder[]>([]);
  const [ready, setReady] = useState(false);
  const busy = useRef(false);

  const refresh = useCallback(() => {
    if (!enabled || busy.current) return;
    busy.current = true;
    void sync()
      .then((result) => {
        setOrders(result.orders);
        setReady(true);
      })
      .catch(() => {
        /* offline or signed out: next tick */
      })
      .finally(() => {
        busy.current = false;
      });
  }, [enabled, sync]);

  const live = orders.some((order) => order.status === "armed" || order.status === "triggered" || order.status === "sending");
  useEffect(() => {
    if (!enabled) {
      setOrders([]);
      setReady(false);
      return;
    }
    refresh();
  }, [enabled, refresh]);

  useEffect(() => {
    if (!enabled || !live) return;
    let timer = 0;
    const tick = () => {
      refresh();
      timer = window.setTimeout(tick, document.visibilityState === "visible" ? POLL_MS : HIDDEN_POLL_MS);
    };
    timer = window.setTimeout(tick, POLL_MS);
    const wake = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [enabled, live, refresh]);

  const now = Date.now();
  return {
    orders,
    ready,
    refresh,
    awaiting: orders.filter((order) => awaitingApproval(order, now)),
    place: async (input: Partial<NewWalletOrder>[]): Promise<{ ok: true; orders: WalletOrder[] } | { ok: false; reason: string }> => {
      try {
        const result = await place({ data: { orders: input } });
        if (!result.ok) return result;
        setOrders(result.orders);
        return { ok: true, orders: result.orders };
      } catch {
        return { ok: false, reason: "Couldn't reach the server. Check you're signed in and try again." };
      }
    },
    cancel: async (id: string) => {
      const result = await cancel({ data: { id } });
      setOrders(result.orders);
    },
    cancelAll: async (tokenId?: string) => {
      const result = await cancel({ data: { all: true, tokenId } });
      setOrders(result.orders);
    },
    claim: async (id: string) => {
      const result = await claim({ data: { id } });
      if (result.order) setOrders((current) => current.map((row) => (row.id === id ? result.order! : row)));
      return result.ok;
    },
    answer: async (id: string, data: { answer: "sent" | "failed" | "dismissed"; signature?: string; price?: number; reason?: string }) => {
      const result = await answer({ data: { id, ...data } });
      setOrders(result.orders);
    },
  };
}

export type WalletOrdersApi = ReturnType<typeof useWalletOrders>;
