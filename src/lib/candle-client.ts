import { cacheSet } from "@/lib/bounded-cache";
import { readCandles, type FrameQuery, type FrameResult } from "@/lib/candle-read";
import { loadCandles } from "@/lib/candles";
import { DEFAULT_FRAME, isFrameId, type AnyFrame, type Candle, type FrameId } from "@/lib/chart-core";

/**
 * How the browser gets candles fast:
 *  - the last read of each chart is kept in memory, so going back to a coin or interval is instant,
 *  - a coin's candles start loading as soon as it's picked (or hovered), before the chart is up,
 *  - the server is asked first; if it's slow or can't reach GeckoTerminal, the browser asks
 *    GeckoTerminal itself (its rate limit is per IP, and every visitor shares the server's).
 */

/** The server gets this long before the browser starts its own read alongside it. */
const HEDGE_MS = 1_500;
const SERVER_TIMEOUT_MS = 12_000;
/** After the server reports GeckoTerminal down, go straight there from the browser for this long. */
const SERVER_REST_MS = 60_000;
/** A read this fresh is reused as is. */
const REUSE_MS = 4_000;
/** Older candles than this aren't worth showing while the fresh ones load. */
const PEEK_MS = 10 * 60_000;
const DOWN: FrameResult = { status: "down", candles: [] };

export const FRAME_KEY = "mt-chart-frame";

const memory = new Map<string, { at: number; candles: Candle[] }>();
const inflight = new Map<string, Promise<FrameResult>>();
let serverRestUntil = 0;

type Coin = { chain: string; pair: string; address: string };

const keyOf = (query: FrameQuery) => `${query.chain}:${query.pair || query.address}:${query.frame}`;
const sleep = (ms: number) => new Promise<null>((resolve) => setTimeout(() => resolve(null), ms));

export function frameQuery(coin: Coin, frame: AnyFrame, before = 0): FrameQuery {
  return { chain: coin.chain, pair: coin.pair, address: coin.address, frame, before };
}

/** The interval this device last used. */
export function savedFrame(): FrameId {
  try {
    const raw = localStorage.getItem(FRAME_KEY);
    return isFrameId(raw) ? raw : DEFAULT_FRAME;
  } catch {
    return DEFAULT_FRAME;
  }
}

/** Candles read earlier in this visit, to show straight away while fresh ones load. */
export function peekCandles(query: FrameQuery): Candle[] | null {
  const hit = memory.get(keyOf(query));
  return hit && Date.now() - hit.at < PEEK_MS ? hit.candles : null;
}

/** Never throws: a failure is `status: "down"`. */
export function fetchCandles(query: FrameQuery, /** Ask again even if the last read is seconds old. */ again = false): Promise<FrameResult> {
  if (query.before > 0) return race(query);
  const key = keyOf(query);
  const hit = memory.get(key);
  if (!again && hit && Date.now() - hit.at < REUSE_MS) return Promise.resolve({ status: "ok", candles: hit.candles });
  const running = inflight.get(key);
  if (running) return running;
  const job = race(query)
    .then((result) => {
      if (result.status === "ok") cacheSet(memory, key, { at: Date.now(), candles: result.candles }, 60);
      return result;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

/** Start loading a coin's chart before it opens. */
export function prefetchCandles(coin: Coin) {
  if (!coin.pair && !coin.address) return;
  const query = frameQuery(coin, savedFrame());
  if (!peekCandles(query)) void fetchCandles(query);
}

async function fromServer(query: FrameQuery): Promise<FrameResult> {
  try {
    const result = await Promise.race([loadCandles({ data: query }), sleep(SERVER_TIMEOUT_MS)]);
    if (result && result.status !== "down") return result;
  } catch {
    // Offline, rate limited or a server error: the browser's own read decides.
  }
  serverRestUntil = Date.now() + SERVER_REST_MS;
  return DOWN;
}

/** Only the server has candles for coins made on MemeTrack, so the browser must not answer "none" for them. */
const fromBrowser = (query: FrameQuery) => (query.chain === "paper" ? Promise.resolve(DOWN) : readCandles(query).catch(() => DOWN));

async function race(query: FrameQuery): Promise<FrameResult> {
  if (Date.now() < serverRestUntil) {
    const direct = await fromBrowser(query);
    return direct.status === "down" ? fromServer(query) : direct;
  }
  const server = fromServer(query);
  const early = await Promise.race([server, sleep(HEDGE_MS)]);
  if (early && early.status !== "down") return early;
  const direct = fromBrowser(query);
  const first = await Promise.race([server, direct]);
  if (first.status !== "down") return first;
  // Whichever answered first had nothing, so it's up to the other one.
  const both = await Promise.all([server, direct]);
  return both.find((result) => result.status !== "down") ?? DOWN;
}
