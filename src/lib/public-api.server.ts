import {
  API_VERSION,
  PUBLIC_API_LIMIT,
  RateLimiter,
  apiCoin,
  apiLeader,
  apiTrader,
  clampInt,
  clientKey,
  parseWindow,
  rateHeaders,
  type ApiChain,
  type ApiCoin,
  type ApiLeader,
  type ApiTrader,
} from "@/lib/public-api-core";
import { memo } from "@/lib/upstream";

/**
 * The public read API (`/api/v1/*`): CORS for any site, a per-caller rate limit, and a CDN
 * cache in front so a widget on a busy page costs one function call per region every few
 * seconds, not one per visitor. Data comes from the same shared caches as the desk.
 *
 * The limit lives in this instance's memory (Fluid compute reuses instances, so it holds for a
 * steady caller); CDN hits never reach it and never count.
 */

const globalRef = globalThis as typeof globalThis & { __publicApiLimiter__?: RateLimiter };
const limiter = (globalRef.__publicApiLimiter__ ??= new RateLimiter(PUBLIC_API_LIMIT));

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Expose-Headers": "X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, Retry-After",
  "Access-Control-Max-Age": "86400",
};

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type Handler = (url: URL) => Promise<{ data: unknown; cacheSeconds: number }>;

function json(status: number, body: unknown, headers: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff", ...CORS, ...headers },
  });
}

export function apiOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

/** Run one API request: rate limit, then the handler, then cache headers. `cost` 2 for calls that may reach DexScreener. */
export async function runApi(request: Request, handler: Handler, cost = 1): Promise<Response> {
  const decision = limiter.take(clientKey(request.headers), Date.now(), cost);
  const limits = rateHeaders(decision);
  if (!decision.ok) {
    return json(
      429,
      { error: { code: "rate_limited", message: `Too many requests. Try again in ${decision.retryAfterSec}s.` } },
      { ...limits, "cache-control": "no-store" },
    );
  }
  try {
    const { data, cacheSeconds } = await handler(new URL(request.url));
    return json(
      200,
      { data, meta: { version: API_VERSION, source: "MemeTrack", attribution: "Data by MemeTrack (memetrack.lol)", generatedAt: new Date().toISOString() } },
      {
        ...limits,
        "cache-control": `public, max-age=${Math.min(cacheSeconds, 10)}`,
        "Vercel-CDN-Cache-Control": `public, max-age=${cacheSeconds}, stale-while-revalidate=${cacheSeconds * 4}`,
      },
    );
  } catch (err) {
    if (err instanceof ApiError) {
      // A short CDN cache on not-found too, so a broken embed can't hammer the function.
      const cache: Record<string, string> = err.status === 404 ? { "cache-control": "public, max-age=30", "Vercel-CDN-Cache-Control": "public, max-age=60" } : { "cache-control": "no-store" };
      return json(err.status, { error: { code: err.code, message: err.message } }, { ...limits, ...cache });
    }
    console.error("[api] failed", new URL(request.url).pathname, err);
    return json(503, { error: { code: "unavailable", message: "Market data is briefly unavailable. Try again shortly." } }, { ...limits, "cache-control": "no-store" });
  }
}

/* ---------- data ---------- */

export async function siteOriginSafe() {
  const { siteOrigin } = await import("@/lib/share.server");
  return siteOrigin();
}

export async function trendingCoins(limit: number): Promise<ApiCoin[]> {
  const { sharedTrending } = await import("@/lib/trending");
  const origin = await siteOriginSafe();
  const rows = await sharedTrending();
  return rows.slice(0, limit).map((row) => apiCoin(row, origin));
}

export async function coinById(chain: ApiChain, address: string): Promise<ApiCoin> {
  const { loadTokenLive } = await import("@/lib/market");
  const origin = await siteOriginSafe();
  // 15 s per coin, kept 5 min on a DexScreener outage. A miss is cached too, as null.
  const token = await memo(`api-coin:${chain}:${address}`, 15_000, 5 * 60_000, () => loadTokenLive(chain, address));
  if (!token) throw new ApiError(404, "not_found", "No trading pair found for that coin.");
  return apiCoin(token, origin);
}

export async function leaderboard(window: "all" | "7d", limit: number): Promise<{ window: string; updatedAt: string; rows: ApiLeader[] }> {
  const { getSql } = await import("@/lib/db");
  const { buildBoard } = await import("@/lib/paper-ledger.server");
  const sql = await getSql();
  const origin = await siteOriginSafe();
  // No viewer: hidden and banned traders are already left out, and nobody is "me".
  const board = await buildBoard(sql, window, "");
  return {
    window: board.window,
    updatedAt: new Date(board.updatedAt).toISOString(),
    rows: board.rows.slice(0, limit).map((row) => apiLeader(row, origin)),
  };
}

export async function trader(id: string, period: string): Promise<ApiTrader> {
  const { isPublicId } = await import("@/lib/leaderboard-core");
  const { parsePeriod } = await import("@/lib/share-card-core");
  if (!isPublicId(id)) throw new ApiError(404, "not_found", "No public trader with that id.");
  const { getSql } = await import("@/lib/db");
  const { buildShareStats } = await import("@/lib/paper-ledger.server");
  const sql = await getSql();
  const origin = await siteOriginSafe();
  const stats = await buildShareStats(sql, id, null, parsePeriod(period));
  const out = apiTrader(stats, origin);
  if (!out) throw new ApiError(404, "not_found", "No public trader with that id.");
  return out;
}

export { clampInt, parseWindow };
