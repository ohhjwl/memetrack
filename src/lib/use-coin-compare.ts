import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchCandles, frameQuery, peekCandles } from "@/lib/candle-client";
import type { Candle } from "@/lib/chart-core";
import { addPick, COMPARE_KEY, parsePicks, picksFromLink, removePick, SPANS, type CoinFacts, type Picked, type SpanId } from "@/lib/coin-compare-core";
import { useHolders } from "@/lib/holders";
import { useLaunchCheck } from "@/lib/launch-check";
import type { Token } from "@/lib/market";
import { ROW_MS, useRugWatch } from "@/lib/rug-watch";
import { safetyKey, scoreRug, useRugReport } from "@/lib/safety";

const OPEN_KEY = "mt-compare-open";

/** A shared comparison opened while signed out: keep its coins, and open them after sign-in. */
export function keepCompareLink() {
  try {
    const params = new URLSearchParams(window.location.search);
    const linked = params.get("tab") === "compare" ? picksFromLink(params.get("coins")) : [];
    if (!linked.length) return;
    localStorage.setItem(COMPARE_KEY, JSON.stringify(linked));
    sessionStorage.setItem(OPEN_KEY, "1");
  } catch {
    /* storage blocked: the link has to be opened again */
  }
}

/** True once, after `keepCompareLink` kept something. */
export function takeCompareLink(): boolean {
  try {
    const kept = sessionStorage.getItem(OPEN_KEY) === "1";
    sessionStorage.removeItem(OPEN_KEY);
    return kept;
  } catch {
    return false;
  }
}

/** The coins picked for the Compare tab, kept on this device. A link's coins win over the saved ones. */
export function useComparePicks() {
  const [picks, setPicks] = useState<Picked[]>([]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const linked = params.get("tab") === "compare" ? picksFromLink(params.get("coins")) : [];
    if (linked.length) return save(linked);
    try {
      setPicks(parsePicks(localStorage.getItem(COMPARE_KEY)));
    } catch {
      /* storage blocked: start empty */
    }
  }, []);

  function save(next: Picked[]) {
    setPicks(next);
    try {
      localStorage.setItem(COMPARE_KEY, JSON.stringify(next));
    } catch {
      /* storage full or blocked: the picks still work for this visit */
    }
  }

  return {
    picks,
    /** Returns the id that made room, if one did. */
    add: (id: string) => {
      const next = addPick(picks, id);
      save(next.list);
      return next.dropped;
    },
    remove: (id: string) => save(removePick(picks, id)),
  };
}

/** Safety, launch and holder reads for one place in the comparison. Null = the place is empty. */
export function useCoinFacts(token: Token | null): CoinFacts | null {
  const solana = token?.chain === "solana" ? token.address : null;
  const { report: rug, loading: rugLoading } = useRugReport(token ? safetyKey(token) : null, true);
  const { check, loading: checking } = useLaunchCheck(solana, true);
  // The score uses the live watch on the coin page, so it has to here too. Once a minute is enough for a table.
  const { watch } = useRugWatch(solana, check ? ROW_MS : 0);
  const { board, loading: boardLoading } = useHolders(token?.chain ?? "", token?.address ?? null, ROW_MS);
  return useMemo(
    () => (token ? { token, safety: scoreRug(rug, check, watch), rug, check, board, pending: { rug: rugLoading, check: rugLoading || checking, board: boardLoading } } : null),
    [token, rug, check, watch, board, rugLoading, checking, boardLoading],
  );
}

export type CoinLine = { status: "loading" | "ok" | "none" | "down"; candles: Candle[] };
const LOADING: CoinLine = { status: "loading", candles: [] };
const FRESH_MS = 60_000;
const RETRY_MS = 10_000;

/** Candles for each picked coin over one span, re-read every minute (sooner after a failed read). */
export function useCompareCandles(tokens: Token[], span: SpanId): (token: Token) => CoinLine {
  const [lines, setLines] = useState<Record<string, CoinLine>>({});
  const frame = SPANS.find((item) => item.id === span)!.frame;
  const key = tokens.map((token) => [token.id, token.chain, token.pair, token.address].join("|")).join(",");

  useEffect(() => {
    let stop = false;
    const timers: number[] = [];
    if (!key) return;
    key.split(",").forEach((row, i) => {
      const [id, chain, pair, address] = row.split("|");
      const query = frameQuery({ chain, pair, address }, frame);
      const put = (line: CoinLine) => !stop && setLines((current) => ({ ...current, [`${id}|${frame}`]: line }));
      const early = peekCandles(query);
      if (early) put({ status: "ok", candles: early });
      const read = async () => {
        if (stop) return;
        let wait = FRESH_MS;
        if (document.visibilityState !== "hidden") {
          const result = await fetchCandles(query);
          if (stop) return;
          if (result.status === "down") {
            wait = RETRY_MS;
            // Keep the last good line up while the feed is away.
            setLines((current) => (current[`${id}|${frame}`]?.status === "ok" ? current : { ...current, [`${id}|${frame}`]: { status: "down", candles: [] } }));
          } else put({ status: result.status, candles: result.candles });
        }
        timers[i] = window.setTimeout(read, wait);
      };
      void read();
    });
    return () => {
      stop = true;
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [key, frame]);

  return useCallback((token) => lines[`${token.id}|${frame}`] ?? LOADING, [lines, frame]);
}
