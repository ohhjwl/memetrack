import { createServerFn } from "@tanstack/react-start";
import { SAFE_ID, cacheSet } from "@/lib/bounded-cache";
import { isPaperAddress } from "@/lib/coin-maker-core";
import { NET, readCandles, type FrameQuery, type FrameResult } from "@/lib/candle-read";
import { frameSpec, isAnyFrame, type Candle, type FrameSpec } from "@/lib/chart-core";

const cache = new Map<string, { at: number; candles: Candle[] }>();
const inflight = new Map<string, Promise<FrameResult>>();
/** When GeckoTerminal is busy or down, keep showing the last candles for up to this long. */
const STALE_CANDLES_MS = 15 * 60_000;

/** How long a read stays good on this server, and at Vercel's CDN in front of it (seconds). */
function lifetimes(spec: FrameSpec, before: number) {
  if (before > 0) return { ttl: 600, cdn: 600, stale: 3600 };
  if (spec.source === "trades") return { ttl: 4, cdn: 3, stale: 5 };
  if (spec.timeframe === "minute") return { ttl: 20, cdn: 10, stale: 30 };
  return { ttl: 60, cdn: 30, stale: 120 };
}

/** A GET, so viewers of the same chart share the CDN's copy instead of each waiting on GeckoTerminal. */
export const loadCandles = createServerFn({ method: "GET" })
  .validator((input: { chain?: string; pair?: string; address?: string; frame?: string; before?: number }): FrameQuery => {
    const chain = String(input?.chain ?? "").toLowerCase();
    const pair = String(input?.pair ?? "").trim().slice(0, 80);
    const address = String(input?.address ?? "").trim().slice(0, 80);
    const frame = String(input?.frame ?? "5m");
    const before = Math.floor(Number(input?.before ?? 0));
    if (!NET[chain] && !(chain === "paper" && isPaperAddress(address))) throw new Error("Unsupported chain");
    if (!isAnyFrame(frame)) throw new Error("Bad frame");
    if (!pair && !address) throw new Error("Missing pool");
    if ((pair && !SAFE_ID.test(pair)) || (address && !SAFE_ID.test(address))) throw new Error("Bad pool");
    return { chain, pair, address, frame, before: Number.isFinite(before) && before > 0 ? before : 0 };
  })
  .handler(async ({ data }): Promise<FrameResult> => {
    // Coins made on MemeTrack: candles come from their own trades, all in one read, never cached.
    if (data.chain === "paper") {
      if (data.before > 0) return { status: "none", candles: [] };
      const [{ coinCandles }, { getSql }] = await Promise.all([import("@/lib/paper-coins.server"), import("@/lib/db")]);
      const candles = await coinCandles(await getSql(), data.address, frameSpec(data.frame));
      return { status: candles.length ? "ok" : "none", candles };
    }
    const life = lifetimes(frameSpec(data.frame), data.before);
    const result = await sharedCandles(data, life.ttl * 1000);
    // A failed read is never cached: the next viewer should get a fresh try.
    if (result.status !== "down") {
      const { cdnCache } = await import("./edge-cache.server");
      if (result.status === "ok") cdnCache(life.cdn, life.stale);
      else cdnCache(10, 10);
    }
    return result;
  });

async function sharedCandles(query: FrameQuery, ttlMs: number): Promise<FrameResult> {
  const key = `${query.chain}:${query.pair || query.address}:${query.frame}:${query.before}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return { status: "ok", candles: hit.candles };
  // Concurrent viewers of the same chart share one GeckoTerminal call.
  const running = inflight.get(key);
  if (running) return running;
  const job = readCandles(query)
    .then((result): FrameResult => {
      if (result.status === "ok") cacheSet(cache, key, { at: Date.now(), candles: result.candles });
      else if (hit && Date.now() - hit.at < STALE_CANDLES_MS) return { status: "ok", candles: hit.candles };
      return result;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}
