import { clientKey } from "@/lib/public-api-core";
import {
  RATE_LIMITS,
  RateLimiter,
  classifyFunction,
  classifyRequest,
  tooManyMessage,
  type LimitCheck,
  type LimitName,
} from "@/lib/security-core";

/**
 * Per-caller rate limits for every request the server handles (pages, server functions,
 * /api routes), applied by the middleware in `src/start.ts`. Buckets live in this instance's
 * memory: Fluid compute reuses instances, so a steady caller is held back, and the cost is a Map
 * lookup. Sign-in is also limited in the database by Better Auth (per IP) and per email
 * (`auth/server.ts`), which holds across instances. For a hard global cap add a Vercel WAF
 * rate-limit rule (see SECURITY.md).
 */

const globalRef = globalThis as typeof globalThis & { __mtLimiters__?: Map<LimitName, RateLimiter> };
const limiters = (globalRef.__mtLimiters__ ??= new Map());

function limiter(name: LimitName): RateLimiter {
  let found = limiters.get(name);
  if (!found) {
    found = new RateLimiter(RATE_LIMITS[name]);
    limiters.set(name, found);
  }
  return found;
}

/** Seconds to wait when any bucket is empty, else 0. */
function take(headers: Headers, checks: LimitCheck[]): number {
  if (checks.length === 0) return 0;
  const ip = clientKey(headers);
  const now = Date.now();
  for (const check of checks) {
    const decision = limiter(check.name).take(`${ip}|${check.scope}`, now);
    if (decision.ok) continue;
    console.warn("[rate-limit]", check.scope, "blocked");
    return decision.retryAfterSec;
  }
  return 0;
}

/** A 429 Response when the request is over a limit, else null. */
export function limitRequest(request: Request, pathname: string): Response | null {
  const wait = take(request.headers, classifyRequest(pathname));
  if (!wait) return null;
  const message = tooManyMessage(wait);
  const headers = { "Retry-After": String(wait), "Cache-Control": "no-store" };
  if (pathname.startsWith("/api/") || pathname.startsWith("/_serverFn/")) return Response.json({ error: message }, { status: 429, headers });
  return new Response(message, { status: 429, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
}

/** Message for a server function over its own limit, else null. */
export function limitFunction(request: Request | undefined, name: string | undefined): { message: string; wait: number } | null {
  if (!request) return null;
  const wait = take(request.headers, classifyFunction(name));
  return wait ? { message: tooManyMessage(wait), wait } : null;
}
