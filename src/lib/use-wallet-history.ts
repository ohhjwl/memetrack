import { useCallback, useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { rescanWalletHistory, scanWalletHistory, walletHistoryFills } from "@/lib/wallet-history";
import type { HistoryFill, HistoryStatus } from "@/lib/wallet-history-core";

const IDLE_MS = 60_000;
const RETRY_MS = 20_000;
/** Reload a wallet's fills every few steps while a long read is running, so the calendar fills in. */
const RELOAD_EVERY = 4;

function sleep(ms: number, stopped: () => boolean) {
  return new Promise<void>((resolve) => {
    const started = Date.now();
    const tick = () => {
      if (stopped() || Date.now() - started >= ms) resolve();
      else setTimeout(tick, 1000);
    };
    setTimeout(tick, 1000);
  });
}

function failure(address: string, err: unknown, previous?: HistoryStatus): HistoryStatus {
  return {
    address,
    done: previous?.done ?? false,
    capped: previous?.capped ?? false,
    txSeen: previous?.txSeen ?? 0,
    swaps: previous?.swaps ?? 0,
    added: 0,
    busy: false,
    error: err instanceof Error ? err.message : "Couldn't reach the server",
    updatedAt: Date.now(),
  };
}

/**
 * Full on-chain swap history of the account's saved wallets. Reads each wallet a slice at a time
 * until its whole history is in, then checks for new swaps about once a minute while the tab is
 * open. Signed out (or wallets only on this device) it does nothing.
 */
export function useWalletHistory(addresses: string[], enabled: boolean) {
  const scan = useServerFn(scanWalletHistory);
  const load = useServerFn(walletHistoryFills);
  const reset = useServerFn(rescanWalletHistory);
  const [fills, setFills] = useState<Record<string, HistoryFill[]>>({});
  const [status, setStatus] = useState<Record<string, HistoryStatus>>({});
  const [run, setRun] = useState(0);
  const key = [...new Set(addresses)].sort().join(",");

  useEffect(() => {
    if (!enabled || !key) return;
    const list = key.split(",");
    let stopped = false;
    const isStopped = () => stopped;
    const latest: Record<string, HistoryStatus> = {};

    const reload = async (address: string) => {
      const res = await load({ data: { address } });
      if (stopped) return;
      latest[address] = res.status;
      setFills((current) => ({ ...current, [address]: res.fills }));
      setStatus((current) => ({ ...current, [address]: res.status }));
    };

    const loop = async () => {
      for (const address of list) {
        if (stopped) return;
        await reload(address).catch((err) => {
          if (!stopped) setStatus((current) => ({ ...current, [address]: failure(address, err) }));
        });
      }
      while (!stopped) {
        let trouble = false;
        for (const address of list) {
          if (stopped) return;
          if (typeof document !== "undefined" && document.hidden) continue;
          let steps = 0;
          let dirty = false;
          while (!stopped) {
            let next: HistoryStatus;
            try {
              next = await scan({ data: { address } });
            } catch (err) {
              trouble = true;
              if (!stopped) setStatus((current) => ({ ...current, [address]: failure(address, err, latest[address]) }));
              break;
            }
            if (stopped) return;
            latest[address] = next;
            setStatus((current) => ({ ...current, [address]: next }));
            steps += 1;
            if (next.added > 0) dirty = true;
            if (next.done || next.error || next.busy) {
              if (next.error || (next.busy && !next.done)) trouble = true;
              break;
            }
            if (dirty && steps % RELOAD_EVERY === 0) {
              await reload(address).catch(() => {});
              dirty = false;
            }
          }
          if (dirty && !stopped) await reload(address).catch(() => {});
        }
        await sleep(trouble ? RETRY_MS : IDLE_MS, isStopped);
      }
    };
    void loop();
    return () => {
      stopped = true;
    };
  }, [key, enabled, run, scan, load]);

  // Drop wallets that were removed.
  useEffect(() => {
    const keep = new Set(key ? key.split(",") : []);
    const prune = <T,>(map: Record<string, T>) => {
      const entries = Object.entries(map).filter(([address]) => keep.has(address));
      return entries.length === Object.keys(map).length ? map : Object.fromEntries(entries);
    };
    setFills(prune);
    setStatus(prune);
  }, [key]);

  const rescan = useCallback(
    async (address: string) => {
      await reset({ data: { address } });
      setFills((current) => ({ ...current, [address]: [] }));
      setStatus((current) => {
        const next = { ...current };
        delete next[address];
        return next;
      });
      setRun((n) => n + 1);
    },
    [reset],
  );

  const all = useMemo(() => Object.values(fills).flat(), [fills]);
  return { fills: all, status, rescan, enabled: enabled && Boolean(key) };
}

export type WalletHistory = ReturnType<typeof useWalletHistory>;
