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
import { apiSafety, type ApiSafety, type SafetyChain } from "@/lib/safety-api-core";
import type { LaunchCheck } from "@/lib/launch-check-core";
import type { RugWatch } from "@/lib/rug-watch-core";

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

/* ---------- safety (browser extension) ---------- */

/** Wait at most `ms` for a slow read; null (and a note in `pending`) when it doesn't finish. */
async function within<T>(ms: number, job: Promise<T>): Promise<{ value: T | null; late: boolean }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<{ value: null; late: true }>((resolve) => {
    timer = setTimeout(() => resolve({ value: null, late: true }), ms);
  });
  try {
    return await Promise.race([job.then((value) => ({ value, late: false })).catch(() => ({ value: null, late: false })), late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One coin's safety read, scored exactly as the desk scores it: the RugCheck (Solana) or GoPlus
 * (Base, BNB) report, our launch check (bundles, snipers, dev history) and the live rug watch.
 * `address` may be a token or a pair (DexScreener and Axiom pages show pairs).
 * The launch check can take a while on a coin we have never seen; it keeps running in the
 * background (its result is saved in `safety_checks`), and the answer lists it under `pending`.
 */
export async function safetyById(chain: SafetyChain, address: string): Promise<ApiSafety> {
  return memo(`api-safety:${chain}:${address}`, 15_000, 5 * 60_000, async () => {
    const [{ loadTokenLive, loadPairLive, fetchRug, fetchEvmSafety }, { scoreRug }] = await Promise.all([import("@/lib/market"), import("@/lib/safety")]);
    const origin = await siteOriginSafe();
    // A failed read (outage) is told apart from "no such coin", so an outage answers 503, not 404.
    let marketDown = false;
    const down = () => {
      marketDown = true;
      return null;
    };
    let token = await loadTokenLive(chain, address).catch(down);
    if (!token) token = await loadPairLive(chain, address).catch(down);
    const mint = token?.address ?? address;
    const pending: string[] = [];

    let reportDown = false;
    const rugJob = (chain === "solana" ? fetchRug(mint) : fetchEvmSafety(chain, mint)).catch((error: unknown) => {
      // RugCheck answers 400/404 for a mint it doesn't know; anything else is an outage.
      const status = (error as { status?: number })?.status ?? 0;
      if (status !== 400 && status !== 404) reportDown = true;
      return null;
    });
    let check: LaunchCheck | null = null;
    let watch: RugWatch | null = null;
    if (chain === "solana") {
      const { launchCheck } = await import("@/lib/launch-check.server");
      const { rugWatch } = await import("@/lib/rug-watch.server");
      const checkRead = await within(7_000, launchCheck(mint));
      check = checkRead.value;
      if (checkRead.late) pending.push("launch");
      // The watch follows the wallets the launch check found, so it runs after it.
      if (check?.scan) {
        const watchRead = await within(5_000, rugWatch(mint));
        watch = watchRead.value;
        if (watchRead.late) pending.push("live");
      }
    }
    const rug = await rugJob;
    if (!rug && !token) {
      if (marketDown || reportDown) throw new Error("safety sources unavailable");
      throw new ApiError(404, "not_found", "No trading pair or safety report found for that coin.");
    }
    if (!rug) pending.push("report");
    const safety = scoreRug(rug, check, watch);
    return apiSafety({ chain, address: mint, token, safety, rug, check, watch, pending, origin });
  });
}
