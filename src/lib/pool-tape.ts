import { useEffect, useState } from "react";
import { createServerFn } from "@tanstack/react-start";
import { cacheSet } from "@/lib/bounded-cache";
import { NET } from "@/lib/candle-read";
import { mergeTape, parseTape, type TapeRow } from "@/lib/pro-tape-core";
import { upstreamJson } from "@/lib/upstream";

/**
 * The latest swaps in a coin's pool (GeckoTerminal, up to 300, from the last 24 hours). The server
 * reads each pool once every 8 s for everyone; if it can't, the browser asks GeckoTerminal itself.
 */
const TTL_MS = 8_000;
export const TAPE_MS = 10_000;

type Query = { chain: string; pair: string; address: string };
const cache = new Map<string, { at: number; rows: TapeRow[] }>();
const pending = new Map<string, Promise<TapeRow[]>>();

function cleanQuery(input: Query): Query {
  const chain = String(input?.chain ?? "").toLowerCase();
  const pair = String(input?.pair ?? "");
  const address = String(input?.address ?? "");
  if (!NET[chain] || !/^[A-Za-z0-9]{20,70}$/.test(pair) || !/^[A-Za-z0-9]{20,70}$/.test(address)) throw new Error("Unknown pool");
  return { chain, pair, address };
}

const read = async (query: Query) => parseTape(await upstreamJson<unknown>(`https://api.geckoterminal.com/api/v2/networks/${NET[query.chain]}/pools/${query.pair}/trades`, { timeoutMs: 8_000 }), query.address);

export const loadPoolTape = createServerFn({ method: "GET" })
  .validator(cleanQuery)
  .handler(async ({ data }): Promise<TapeRow[]> => {
    const { cdnCache } = await import("./edge-cache.server");
    const key = `${data.chain}:${data.pair}:${data.address}`;
    const hit = cache.get(key);
    if (!hit || Date.now() - hit.at >= TTL_MS) {
      let job = pending.get(key);
      if (!job) {
        job = read(data).finally(() => pending.delete(key));
        pending.set(key, job);
      }
      const rows = await job;
      cacheSet(cache, key, { at: Date.now(), rows }, 200);
      cdnCache(6, 20);
      return rows;
    }
    cdnCache(6, 20);
    return hit.rows;
  });

export type Tape = { rows: TapeRow[]; at: number | null; failed: boolean };
const EMPTY: Tape = { rows: [], at: null, failed: false };

/** Polls a coin's pool while `active` and the tab is visible. */
export function usePoolTape(query: Query | null, active = true): Tape {
  const [state, setState] = useState<{ key: string; tape: Tape }>({ key: "", tape: EMPTY });
  const { chain = "", pair = "", address = "" } = query ?? {};
  const key = NET[chain] && pair ? `${chain}:${pair}:${address}` : "";
  useEffect(() => {
    if (!key || !active) return;
    let stop = false;
    let timer = 0;
    const tick = async () => {
      if (document.visibilityState !== "hidden") {
        const input = { chain, pair, address };
        const rows = await loadPoolTape({ data: input }).catch(() => read(input).catch(() => null));
        if (stop) return;
        setState((cur) => {
          const old = cur.key === key ? cur.tape : EMPTY;
          return { key, tape: rows ? { rows: mergeTape(old.rows, rows), at: Date.now(), failed: false } : { ...old, failed: true } };
        });
      }
      if (!stop) timer = window.setTimeout(() => void tick(), TAPE_MS);
    };
    void tick();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [key, active, chain, pair, address]);
  return state.key === key ? state.tape : EMPTY;
}
