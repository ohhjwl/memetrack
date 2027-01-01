/**
 * Pure rules for talking to the free APIs MemeTrack depends on (DexScreener, GeckoTerminal,
 * Jupiter, Solana RPCs, RugCheck, copy.top…). No I/O here so it can be tested with node --test.
 *
 * - Each upstream is a "source" with a polite request pace (token bucket).
 * - A 429 puts the source on a cooldown (Retry-After if given, else a growing backoff), during
 *   which callers fail fast instead of hammering it and getting the shared server IP banned.
 * - Several failures in a row open a short circuit for the same reason.
 * - The last results are kept per source so the status page can say up / slow / down.
 */

export type SourceId =
  | "dexscreener"
  | "geckoterminal"
  | "jupiter"
  | "solana-rpc"
  | "rugcheck"
  | "copytop"
  | "solanatracker"
  | "coinbase"
  | "kraken"
  | "goplus"
  | "kyberswap"
  | "evm-rpc"
  | "hyperliquid"
  | "other";

export type SourceSpec = {
  id: SourceId;
  name: string;
  /** What breaks on MemeTrack when this one is down, in plain words. */
  powers: string;
  /** Requests per second we allow ourselves from one server instance. */
  perSecond: number;
  /** Requests that can go out at once before pacing kicks in. */
  burst: number;
};

export const SOURCES: Record<SourceId, SourceSpec> = {
  // DexScreener allows 300/min on pair endpoints and 60/min on profiles/boosts.
  dexscreener: { id: "dexscreener", name: "DexScreener", powers: "Coin list, prices, search, paper fills", perSecond: 4, burst: 8 },
  // GeckoTerminal's free API documents about 30 calls a minute per IP. Vercel spreads us over
  // several instances and IPs, so each instance paces at 1/s and backs off hard when Gecko says 429.
  geckoterminal: { id: "geckoterminal", name: "GeckoTerminal", powers: "Charts, launches, chain tracker", perSecond: 1, burst: 6 },
  jupiter: { id: "jupiter", name: "Jupiter", powers: "Wallet swaps and SOL price", perSecond: 1, burst: 4 },
  "solana-rpc": { id: "solana-rpc", name: "Solana RPC", powers: "Wallet balances, history, payments, network stats", perSecond: 8, burst: 16 },
  rugcheck: { id: "rugcheck", name: "RugCheck", powers: "Safety scores and launch checks", perSecond: 1, burst: 4 },
  copytop: { id: "copytop", name: "copy.top", powers: "pump.fun, Fomo and Hyperliquid traders", perSecond: 0.3, burst: 6 },
  solanatracker: { id: "solanatracker", name: "Solana Tracker", powers: "Axiom traders", perSecond: 0.3, burst: 4 },
  coinbase: { id: "coinbase", name: "Coinbase", powers: "SOL price fallback", perSecond: 2, burst: 4 },
  kraken: { id: "kraken", name: "Kraken", powers: "Historic SOL prices for wallet P&L", perSecond: 0.5, burst: 2 },
  // GoPlus free tier is about 30 calls a minute without a key.
  goplus: { id: "goplus", name: "GoPlus", powers: "Safety scores on EVM chains", perSecond: 0.5, burst: 4 },
  // KyberSwap's public aggregator allows 3 requests a second.
  kyberswap: { id: "kyberswap", name: "KyberSwap", powers: "Wallet swaps on EVM chains", perSecond: 2, burst: 4 },
  // Public EVM RPCs (publicnode and chain defaults): top holder balances and dev transfers.
  "evm-rpc": { id: "evm-rpc", name: "EVM RPC", powers: "Top holders and dev wallet on EVM chains", perSecond: 5, burst: 12 },
  // Hyperliquid allows 1,200 weight a minute per IP; its market list and candles cost about 20 each.
  hyperliquid: { id: "hyperliquid", name: "Hyperliquid", powers: "Perp prices, funding and order books", perSecond: 1.5, burst: 12 },
  other: { id: "other", name: "Other", powers: "", perSecond: 5, burst: 10 },
};

const HOSTS: [RegExp, SourceId][] = [
  [/(^|\.)dexscreener\.com$/, "dexscreener"],
  [/(^|\.)geckoterminal\.com$/, "geckoterminal"],
  [/(^|\.)jup\.ag$/, "jupiter"],
  [/(^|\.)rugcheck\.xyz$/, "rugcheck"],
  [/(^|\.)copy\.top$/, "copytop"],
  [/(^|\.)solanatracker\.io$/, "solanatracker"],
  [/(^|\.)coinbase\.com$/, "coinbase"],
  [/(^|\.)kraken\.com$/, "kraken"],
  [/(^|\.)gopluslabs\.io$/, "goplus"],
  [/(^|\.)kyberswap\.com$/, "kyberswap"],
  [/(^|\.)hyperliquid\.xyz$/, "hyperliquid"],
  [/^(mainnet\.base\.org|bsc-dataseed[0-9]*\.[a-z.]+|(base|bsc|ethereum|arbitrum-one|avalanche-c-chain)-(rpc|evm)\.publicnode\.com)$/, "evm-rpc"],
  [/(solana|helius|triton|quiknode|quicknode|alchemy|publicnode|ankr|shyft|syndica|extrnode)/, "solana-rpc"],
];

/** Which source a URL belongs to. Unknown hosts (Stripe, Telegram…) are "other". */
export function sourceOf(url: string): SourceId {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return "other";
  }
  for (const [pattern, id] of HOSTS) if (pattern.test(host)) return id;
  return "other";
}

/** Retry-After as milliseconds: seconds or an HTTP date. Clamped to 1 s – 5 min. Null when absent or unreadable. */
export function retryAfterMs(header: string | null | undefined, now: number): number | null {
  if (!header) return null;
  const text = header.trim();
  if (!text) return null;
  let ms: number;
  if (/^\d+(\.\d+)?$/.test(text)) ms = Number(text) * 1000;
  else {
    const at = Date.parse(text);
    if (!Number.isFinite(at)) return null;
    ms = at - now;
  }
  return Math.min(300_000, Math.max(1_000, Math.round(ms)));
}

/** Exponential backoff with full jitter: attempt 0 → up to base, 1 → up to 2×base … capped. `rand` in [0,1). */
export function backoffMs(attempt: number, rand: number, base = 400, cap = 8_000): number {
  const ceiling = Math.min(cap, base * 2 ** Math.max(0, attempt));
  return Math.round(ceiling / 2 + (ceiling / 2) * Math.min(1, Math.max(0, rand)));
}

/** Statuses worth one more try. 4xx other than 408/429 are the caller's mistake and never retried. */
export function isRetryable(status: number): boolean {
  return status === 408 || status === 429 || status === 502 || status === 503 || status === 504;
}

/* ---------- token bucket ---------- */

export type Bucket = { tokens: number; at: number };

/**
 * Take one request token. Returns the bucket after taking and how long to wait first (0 = go now).
 * Waiting callers "borrow" a token, so tokens can go negative and later callers queue behind them.
 */
export function takeToken(bucket: Bucket | undefined, spec: Pick<SourceSpec, "perSecond" | "burst">, now: number) {
  const prev = bucket ?? { tokens: spec.burst, at: now };
  const refill = ((now - prev.at) / 1000) * spec.perSecond;
  const tokens = Math.min(spec.burst, prev.tokens + refill) - 1;
  const waitMs = tokens >= 0 ? 0 : Math.ceil((-tokens / spec.perSecond) * 1000);
  return { bucket: { tokens, at: now }, waitMs };
}

/* ---------- health + cooldown ---------- */

export type Outcome = { at: number; ok: boolean; ms: number; status: number };

export type SourceState = {
  recent: Outcome[];
  /** Fail-fast until this time (after a 429 or a run of failures). */
  coolUntil: number;
  /** 429s in a row; drives the cooldown length when no Retry-After is given. */
  limitedStreak: number;
  failStreak: number;
  lastOk: number;
  lastError: number;
  lastErrorText: string;
  limited: number;
  calls: number;
};

export const RECENT_MAX = 40;
/** Failures in a row (timeouts, 5xx) that open the circuit. */
export const FAIL_STREAK_OPEN = 5;
export const FAIL_OPEN_MS = 15_000;

export function freshSource(): SourceState {
  return { recent: [], coolUntil: 0, limitedStreak: 0, failStreak: 0, lastOk: 0, lastError: 0, lastErrorText: "", limited: 0, calls: 0 };
}

export function isCooling(state: SourceState | undefined, now: number): boolean {
  return !!state && state.coolUntil > now;
}

/**
 * Fold one result into the source's state. `status` 0 = network error or timeout.
 * `retryAfter` is the parsed Retry-After (ms) on a 429, if any.
 */
export function record(
  state: SourceState | undefined,
  outcome: Outcome,
  retryAfter: number | null = null,
  errorText = "",
): SourceState {
  const prev = state ?? freshSource();
  const recent = [...prev.recent, outcome].slice(-RECENT_MAX);
  const next: SourceState = { ...prev, recent, calls: prev.calls + 1 };
  if (outcome.ok) {
    next.lastOk = outcome.at;
    next.failStreak = 0;
    next.limitedStreak = 0;
    return next;
  }
  next.lastError = outcome.at;
  next.lastErrorText = errorText || (outcome.status ? `HTTP ${outcome.status}` : "No answer");
  if (outcome.status === 429) {
    next.limited = prev.limited + 1;
    next.limitedStreak = prev.limitedStreak + 1;
    const wait = retryAfter ?? Math.min(60_000, 5_000 * 2 ** (next.limitedStreak - 1));
    next.coolUntil = Math.max(prev.coolUntil, outcome.at + wait);
    return next;
  }
  // Only the upstream's own trouble counts toward the circuit, not a 404 for a coin it doesn't know.
  if (outcome.status === 0 || outcome.status >= 500) {
    next.failStreak = prev.failStreak + 1;
    if (next.failStreak >= FAIL_STREAK_OPEN) next.coolUntil = Math.max(prev.coolUntil, outcome.at + FAIL_OPEN_MS);
  }
  return next;
}

export type Health = "up" | "slow" | "limited" | "down" | "unknown";

export type HealthSummary = {
  health: Health;
  /** Share of recent calls that worked, 0–1, or null with no calls. */
  okRate: number | null;
  /** Median latency of recent successful calls (ms), or null. */
  p50: number | null;
  calls: number;
  lastOk: number | null;
  lastError: number | null;
  lastErrorText: string | null;
  coolingFor: number;
};

export const SLOW_MS = 2_500;
/** Results older than this don't count toward the verdict. */
export const HEALTH_WINDOW_MS = 10 * 60_000;

export function summarize(state: SourceState | undefined, now: number): HealthSummary {
  const recent = (state?.recent ?? []).filter((item) => now - item.at <= HEALTH_WINDOW_MS);
  const oks = recent.filter((item) => item.ok);
  const okRate = recent.length ? oks.length / recent.length : null;
  const times = oks.map((item) => item.ms).sort((a, b) => a - b);
  const p50 = times.length ? times[Math.floor((times.length - 1) / 2)] : null;
  const coolingFor = state && state.coolUntil > now ? state.coolUntil - now : 0;
  const lastThree = recent.slice(-3);
  let health: Health;
  if (!recent.length) health = "unknown";
  else if (lastThree.length === 3 && lastThree.every((item) => !item.ok && item.status !== 429)) health = "down";
  else if (coolingFor > 0 && recent[recent.length - 1]?.status === 429) health = "limited";
  else if (okRate !== null && okRate < 0.5) health = "down";
  else if ((okRate !== null && okRate < 0.9) || (p50 !== null && p50 > SLOW_MS)) health = "slow";
  else health = "up";
  return {
    health,
    okRate,
    p50,
    calls: recent.length,
    lastOk: state?.lastOk || null,
    lastError: state?.lastError || null,
    lastErrorText: state?.lastErrorText || null,
    coolingFor,
  };
}

/** The worst of several verdicts, for an overall banner. Unknown never beats a real answer. */
export function worst(list: Health[]): Health {
  const order: Health[] = ["down", "limited", "slow", "up"];
  for (const level of order) if (list.includes(level)) return level;
  return "unknown";
}

/* ---------- shared memo with stale fallback ---------- */

export type Memo<T> = { at: number; value: T };

/** What a cached read should do: serve the cached value, refresh it, or refresh but fall back to stale. */
export function memoPlan(hit: Memo<unknown> | undefined, now: number, ttlMs: number, staleMs: number) {
  if (hit && now - hit.at < ttlMs) return "fresh" as const;
  if (hit && now - hit.at < staleMs) return "refresh-with-fallback" as const;
  return "refresh" as const;
}
