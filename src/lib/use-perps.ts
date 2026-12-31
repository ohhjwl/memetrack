import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import type { Candle } from "@/lib/chart-core";
import { crossedLine, isLive, type OrderBook, type PerpMarket } from "@/lib/perps-core";
import { readMarkets, readOrderBook, readPerpCandles, type PerpFrame } from "@/lib/perps-read";
import { loadPerpBook, loadPerpCandles, loadPerpMarkets, restartPerps, syncPerps, tradePerps, type PerpAction, type PerpState } from "@/lib/perps";

const MARKETS_MS = 4_000;
const BOOK_MS = 2_500;
const SYNC_MS = 20_000;

/** The browser asks Hyperliquid itself. After a failure it goes through our server for a minute. */
let directAgainAt = 0;
async function either<T>(direct: () => Promise<T>, server: () => Promise<T>): Promise<T> {
  if (Date.now() >= directAgainAt) {
    try {
      return await direct();
    } catch {
      directAgainAt = Date.now() + 60_000;
    }
  }
  return server();
}

/** Runs `load` now and every `every` ms while the tab is visible. A new `key` starts over. */
function usePoll<T>(key: string, every: number, load: () => Promise<T>) {
  const [state, setState] = useState<{ key: string; data: T | null; failed: boolean }>({ key, data: null, failed: false });
  const run = useRef(load);
  run.current = load;
  useEffect(() => {
    let stop = false;
    let timer = 0;
    const tick = async () => {
      if (document.visibilityState !== "hidden") {
        const next = await run.current().then(
          (data) => ({ key, data, failed: false }),
          () => null,
        );
        if (stop) return;
        setState((cur) => next ?? { key, data: cur.key === key ? cur.data : null, failed: true });
      }
      if (!stop) timer = window.setTimeout(() => void tick(), every);
    };
    void tick();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [key, every]);
  return state.key === key ? state : { key, data: null, failed: false };
}

export const usePerpMarkets = () => usePoll<PerpMarket[]>("markets", MARKETS_MS, () => either(readMarkets, () => loadPerpMarkets()));

export const usePerpBook = (coin: string) => usePoll<OrderBook>(coin, BOOK_MS, () => either(() => readOrderBook(coin), () => loadPerpBook({ data: { coin } })));

export const usePerpCandles = (coin: string, frame: PerpFrame) =>
  usePoll<Candle[]>(`${coin}:${frame}`, frame === "1m" ? 10_000 : 30_000, () => either(() => readPerpCandles(coin, frame), () => loadPerpCandles({ data: { coin, frame } })));

/** The signed-in trader's paper perps account. The server owns it; this keeps a fresh copy. */
export function usePerpAccount(enabled: boolean, markets: PerpMarket[] | null) {
  const sync = useServerFn(syncPerps);
  const trade = useServerFn(tradePerps);
  const restart = useServerFn(restartPerps);
  const [state, setState] = useState<PerpState | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  /** Counts trades, so a poll that started before one can't put the old book back. */
  const trades = useRef(0);

  const refresh = useCallback(async () => {
    if (!enabled || working.current) return;
    working.current = true;
    const seen = trades.current;
    try {
      const next = await sync();
      if (trades.current === seen) setState(next);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      working.current = false;
    }
  }, [enabled, sync]);

  useEffect(() => {
    if (!enabled) return setState(null);
    void refresh();
    const wake = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", wake);
    return () => document.removeEventListener("visibilitychange", wake);
  }, [enabled, refresh]);

  // Nothing open means nothing can change by itself, so there's nothing to poll for.
  const live = failed || (state != null && isLive(state.book));
  useEffect(() => {
    if (!enabled || !live) return;
    const timer = window.setInterval(() => document.visibilityState === "visible" && void refresh(), SYNC_MS);
    return () => window.clearInterval(timer);
  }, [enabled, live, refresh]);

  // A price just passed a stop, a limit or a liquidation: settle it now, not at the next poll.
  useEffect(() => {
    if (state && markets?.some((market) => crossedLine(state.book, market))) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markets]);

  return {
    state,
    failed,
    busy,
    act: async (action: PerpAction): Promise<string> => {
      setBusy(true);
      trades.current += 1;
      try {
        const result = await trade({ data: action });
        if (result.state) setState(result.state);
        return result.ok ? "" : result.reason;
      } catch {
        return "Couldn't reach the server. Check your connection and try again";
      } finally {
        setBusy(false);
      }
    },
    reset: async () => {
      trades.current += 1;
      setState(await restart());
    },
  };
}

export type PerpAccount = ReturnType<typeof usePerpAccount>;
