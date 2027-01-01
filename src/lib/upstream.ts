import { cacheSet } from "@/lib/bounded-cache";
import {
  SOURCES,
  backoffMs,
  isCooling,
  isRetryable,
  memoPlan,
  record,
  retryAfterMs,
  sourceOf,
  summarize,
  takeToken,
  type Bucket,
  type HealthSummary,
  type Memo,
  type SourceId,
  type SourceState,
} from "@/lib/upstream-core";

/**
 * One way out to the free market-data APIs. A drop-in for `fetch` that:
 *  - paces requests per source so one busy server instance doesn't get its shared IP rate-limited,
 *  - gives every call a timeout (a hung RPC used to hold a function until Vercel killed it),
 *  - retries once on 429 / 5xx / network errors (GET only unless `retry` is set), honouring Retry-After,
 *  - after a 429 answers fast with a 429 of its own until the source's cooldown ends,
 *  - keeps per-source health for the status page.
 * Works in the browser too, but is mainly used on the server, where every visitor shares one IP.
 */

export type UpstreamInit = RequestInit & {
  /** Abort after this long (ms). Default 10 s. Ignored when a `signal` is passed. */
  timeoutMs?: number;
  /** Extra attempts on a retryable failure. Default 1 for GET/HEAD, 0 otherwise. */
  retry?: number;
  /** Longest total wait (pacing + backoff) before giving up instead of waiting. Default 4 s. */
  maxWaitMs?: number;
  /** Override the source picked from the host (e.g. a custom RPC URL). */
  source?: SourceId;
  /** false skips our own pacing (a paid RPC with its own, higher limits). Cooldowns still apply. */
  pace?: boolean;
  /** Slower pacing than the source's own, for a host that allows less. Always pass the same one for a host. */
  rate?: { perSecond: number; burst: number };
};

/**
 * Rate limits and cooldowns are per "lane". Most sources are one lane; RPCs and Jupiter have
 * several interchangeable hosts, so each host is its own lane and a 429 on one doesn't stop
 * the fallback to the next.
 */
type Lane = string;
type Store = { states: Map<Lane, SourceState>; buckets: Map<Lane, Bucket> };

const PER_HOST: SourceId[] = ["solana-rpc", "jupiter", "evm-rpc"];

function laneOf(url: string, source: SourceId): Lane {
  if (!PER_HOST.includes(source)) return source;
  try {
    return `${source}@${new URL(url).hostname}`;
  } catch {
    return source;
  }
}

function sourceOfLane(lane: Lane): SourceId {
  return lane.split("@")[0] as SourceId;
}

// One store per runtime. On the server it lives as long as the function instance.
const g = globalThis as typeof globalThis & { __mtUpstream?: Store };
const store: Store = (g.__mtUpstream ??= { states: new Map(), buckets: new Map() });

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function note(lane: Lane, ok: boolean, started: number, status: number, retryAfter: number | null = null, text = "") {
  const now = Date.now();
  store.states.set(lane, record(store.states.get(lane), { at: now, ok, ms: now - started, status }, retryAfter, text));
}

function busy(lane: Lane) {
  const source = sourceOfLane(lane);
  const state = store.states.get(lane);
  const wait = Math.max(1, Math.ceil(((state?.coolUntil ?? 0) - Date.now()) / 1000));
  return new Response(JSON.stringify({ error: `${SOURCES[source].name} is rate limiting us, retry in ${wait}s` }), {
    status: 429,
    headers: { "content-type": "application/json", "retry-after": String(wait), "x-upstream-cooldown": "1" },
  });
}

export async function upstreamFetch(input: string | URL, init: UpstreamInit = {}): Promise<Response> {
  const url = String(input);
  const { timeoutMs = 10_000, retry, maxWaitMs = 4_000, source: forced, pace = true, rate, ...rest } = init;
  const source = forced ?? sourceOf(url);
  const lane = laneOf(url, source);
  const method = (rest.method ?? "GET").toUpperCase();
  const attempts = 1 + (retry ?? (method === "GET" || method === "HEAD" ? 1 : 0));
  let waited = 0;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (isCooling(store.states.get(lane), Date.now())) return busy(lane);

    const { bucket, waitMs } = pace ? takeToken(store.buckets.get(lane), rate ?? SOURCES[source], Date.now()) : { bucket: null, waitMs: 0 };
    if (bucket) store.buckets.set(lane, bucket);
    if (bucket && waitMs > 0) {
      if (waited + waitMs > maxWaitMs) {
        // Give the token back: we're not using it.
        store.buckets.set(lane, { tokens: bucket.tokens + 1, at: bucket.at });
        return busy(lane);
      }
      waited += waitMs;
      await sleep(waitMs);
    }

    const started = Date.now();
    const ctrl = rest.signal ? null : new AbortController();
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    let res: Response | null = null;
    let failure = "";
    try {
      res = await fetch(url, { ...rest, signal: rest.signal ?? ctrl?.signal });
    } catch (error) {
      failure = error instanceof Error && error.name === "AbortError" ? `Timed out after ${timeoutMs / 1000}s` : "No answer";
    } finally {
      if (timer) clearTimeout(timer);
    }

    const last = attempt === attempts - 1;
    if (res) {
      const after = res.status === 429 ? retryAfterMs(res.headers.get("retry-after"), Date.now()) : null;
      // 4xx other than 429 is a real answer (unknown coin, bad key), not an outage.
      note(lane, res.ok || (res.status >= 400 && res.status < 500 && res.status !== 429 && res.status !== 408), started, res.status, after);
      if (res.ok || !isRetryable(res.status) || last) return res;
      const pause = after ?? backoffMs(attempt, Math.random());
      if (waited + pause > maxWaitMs) return res;
      waited += pause;
      await res.body?.cancel().catch(() => undefined);
      await sleep(pause);
      continue;
    }

    note(lane, false, started, 0, null, failure);
    if (last || rest.signal?.aborted) throw new Error(`${SOURCES[source].name}: ${failure}`);
    const pause = backoffMs(attempt, Math.random());
    if (waited + pause > maxWaitMs) throw new Error(`${SOURCES[source].name}: ${failure}`);
    waited += pause;
    await sleep(pause);
  }
  throw new Error(`${SOURCES[source].name}: No answer`);
}

/** upstreamFetch + JSON, throwing on a non-2xx answer. */
export async function upstreamJson<T>(url: string, init: UpstreamInit = {}): Promise<T> {
  const res = await upstreamFetch(url, { ...init, headers: { accept: "application/json", ...(init.headers ?? {}) } });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return (await res.json()) as T;
}

const RANK: Record<HealthSummary["health"], number> = { up: 0, slow: 1, limited: 2, down: 3, unknown: 4 };

/** Health of every source this instance has talked to. Multi-host sources report their best host. */
export function upstreamHealth(now = Date.now()): Partial<Record<SourceId, HealthSummary>> {
  const out: Partial<Record<SourceId, HealthSummary>> = {};
  for (const [lane, state] of store.states) {
    const id = sourceOfLane(lane);
    const summary = summarize(state, now);
    const prev = out[id];
    if (!prev || RANK[summary.health] < RANK[prev.health]) out[id] = summary;
  }
  return out;
}

/* ---------- shared memo: one fetch per key for every caller, stale on failure ---------- */

const memos = new Map<string, Memo<unknown>>();
const pending = new Map<string, Promise<unknown>>();

/**
 * Cache `load()` under `key` for `ttlMs`, with concurrent callers sharing one request. When a
 * refresh fails, the last value is served for up to `staleMs` instead of an error.
 */
export async function memo<T>(key: string, ttlMs: number, staleMs: number, load: () => Promise<T>): Promise<T> {
  const hit = memos.get(key) as Memo<T> | undefined;
  const plan = memoPlan(hit, Date.now(), ttlMs, staleMs);
  if (plan === "fresh" && hit) return hit.value;
  let job = pending.get(key) as Promise<T> | undefined;
  if (!job) {
    job = load()
      .then((value) => {
        cacheSet(memos, key, { at: Date.now(), value } as Memo<unknown>, 300);
        return value;
      })
      .finally(() => pending.delete(key));
    pending.set(key, job);
  }
  try {
    return await job;
  } catch (error) {
    if (plan === "refresh-with-fallback" && hit) return hit.value;
    throw error;
  }
}

/** When `memo` last stored `key` (ms), or null. Lets callers show "as of". */
export function memoAge(key: string): number | null {
  const hit = memos.get(key);
  return hit ? hit.at : null;
}
