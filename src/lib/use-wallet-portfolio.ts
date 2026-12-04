import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { walletBalances } from "@/lib/wallet-tracker";
import { combineWallets, parseExcluded, type CostFill, type WalletSnapshot } from "@/lib/multi-wallet-core";

const PREFS_KEY = "mt-combined-wallets";
const CACHE_KEY = "mt-combined-wallets-cache";
const REFRESH_MS = 60_000;

function readCache(): WalletSnapshot[] {
  try {
    const rows = JSON.parse(localStorage.getItem(CACHE_KEY) || "[]") as unknown;
    return Array.isArray(rows) ? (rows as WalletSnapshot[]).filter((row) => row && typeof row.address === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Balances of every saved wallet, merged into one portfolio. Reads while `active` (Portfolio
 * open), every minute and on tab focus. The device keeps the last read for a fast first paint,
 * and which wallets are switched off in `mt-combined-wallets`.
 */
export function useWalletPortfolio(addresses: string[], fills: CostFill[], active: boolean) {
  const load = useServerFn(walletBalances);
  const [snaps, setSnaps] = useState<WalletSnapshot[]>([]);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = addresses.join(",");
  const busy = useRef(false);

  useEffect(() => {
    setSnaps(readCache());
    try {
      setExcluded(parseExcluded(localStorage.getItem(PREFS_KEY)));
    } catch {
      /* storage blocked */
    }
  }, []);

  const refresh = useCallback(async () => {
    const list = key ? key.split(",") : [];
    if (!list.length || busy.current) return;
    busy.current = true;
    setLoading(true);
    try {
      const rows = (await load({ data: { addresses: list } })) as WalletSnapshot[];
      setSnaps((old) => {
        // A wallet that failed this time keeps its last good numbers, marked stale by the error.
        const next = rows.map((row) => {
          const prev = old.find((item) => item.address === row.address && !item.error);
          return row.error && prev ? { ...prev, error: row.error } : row;
        });
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(next.filter((row) => !row.error)));
        } catch {
          /* quota */
        }
        return next;
      });
      setError(null);
    } catch {
      setError("Couldn't reach the server. Showing the last numbers.");
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [key, load]);

  useEffect(() => {
    if (!active || !key) return;
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, REFRESH_MS);
    const onFocus = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [active, key, refresh]);

  const toggle = useCallback((address: string) => {
    setExcluded((old) => {
      const next = old.includes(address) ? old.filter((item) => item !== address) : [...old, address];
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify({ excluded: next }));
      } catch {
        /* storage blocked */
      }
      return next;
    });
  }, []);

  // Only wallets still on the list count; a stale wallet that a stale cache still holds is dropped.
  const portfolio = useMemo(() => {
    const list = key ? key.split(",") : [];
    const ordered = list.map((address) => snaps.find((row) => row.address === address)).filter((row): row is WalletSnapshot => Boolean(row));
    return combineWallets(ordered, { excluded, fills });
  }, [snaps, key, excluded, fills]);

  const pending = key ? key.split(",").filter((address) => !snaps.some((row) => row.address === address)) : [];

  return { portfolio, excluded, toggle, refresh, loading, error, pending };
}

export type WalletPortfolio = ReturnType<typeof useWalletPortfolio>;
