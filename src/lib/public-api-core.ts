/**
 * Public read API and embeddable widgets: pure rules (no I/O), shared by the server routes,
 * the /developers page and tests.
 *
 * - `RateLimiter`: token bucket per client key. 60 requests a minute with a burst of 60.
 * - Parsing: coin ids, list sizes, windows, widget options.
 * - Shaping: the public JSON for a coin, a leaderboard row and a trader. Only numbers already
 *   shown publicly on the board, the share pages or DexScreener ever go out.
 * - Embed snippets for the developers page.
 */

import { KNOWN_CHAINS, type ChainId } from "./chains.ts";

export const API_VERSION = "v1";
export const API_SITE = "https://www.memetrack.lol";

/* ---------- rate limiting ---------- */

export type RateDecision = {
  ok: boolean;
  limit: number;
  remaining: number;
  /** Seconds until the bucket is full again. */
  resetSec: number;
  /** Seconds to wait before the next request can pass (0 when ok). */
  retryAfterSec: number;
};

type Bucket = { tokens: number; at: number };

export type RateLimitOptions = {
  /** Most requests allowed in a burst. */
  capacity: number;
  /** Requests added back per second. */
  refillPerSec: number;
  /** Buckets kept before the oldest are dropped (memory guard). */
  maxKeys?: number;
};

export const PUBLIC_API_LIMIT: RateLimitOptions = { capacity: 60, refillPerSec: 1, maxKeys: 20_000 };

export class RateLimiter {
  private buckets = new Map<string, Bucket>();
  private options: RateLimitOptions;
  constructor(options: RateLimitOptions) {
    this.options = options;
  }

  take(key: string, now = Date.now(), cost = 1): RateDecision {
    const { capacity, refillPerSec } = this.options;
    const prev = this.buckets.get(key);
    let tokens = capacity;
    if (prev) {
      tokens = Math.min(capacity, prev.tokens + ((now - prev.at) / 1000) * refillPerSec);
      // Re-insert so the Map's order is least recently used first.
      this.buckets.delete(key);
    }
    const ok = tokens >= cost;
    if (ok) tokens -= cost;
    this.buckets.set(key, { tokens, at: now });
    this.prune();
    const missing = capacity - tokens;
    return {
      ok,
      limit: capacity,
      remaining: Math.max(0, Math.floor(tokens)),
      resetSec: Math.ceil(missing / refillPerSec),
      retryAfterSec: ok ? 0 : Math.max(1, Math.ceil((cost - tokens) / refillPerSec)),
    };
  }

  size() {
    return this.buckets.size;
  }

  private prune() {
    const max = this.options.maxKeys ?? 20_000;
    while (this.buckets.size > max) {
      const oldest = this.buckets.keys().next().value;
      if (oldest === undefined) break;
      this.buckets.delete(oldest);
    }
  }
}

type HeaderLike = { get(name: string): string | null };

/** The caller's address as Vercel reports it. Vercel overwrites these headers, so they can't be spoofed there. */
export function clientKey(headers: HeaderLike): string {
  const direct = headers.get("x-real-ip") ?? headers.get("x-vercel-forwarded-for");
  const forwarded = (direct ?? headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim();
  if (forwarded) return forwarded.slice(0, 64);
  return "unknown";
}

export function rateHeaders(decision: RateDecision): Record<string, string> {
  const out: Record<string, string> = {
    "X-RateLimit-Limit": String(decision.limit),
    "X-RateLimit-Remaining": String(decision.remaining),
    "X-RateLimit-Reset": String(decision.resetSec),
  };
  if (!decision.ok) out["Retry-After"] = String(decision.retryAfterSec);
  return out;
}

/* ---------- parsing ---------- */

export const API_CHAINS: readonly ChainId[] = KNOWN_CHAINS;
export type ApiChain = ChainId;

export function isApiChain(value: unknown): value is ApiChain {
  return typeof value === "string" && (API_CHAINS as readonly string[]).includes(value);
}

/** Base58 (Solana) or 0x hex (EVM) token address. */
export function isTokenAddress(chain: ApiChain, value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (chain === "solana") return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value);
  return /^0x[0-9a-fA-F]{40}$/.test(value);
}

/** `solana:<mint>` or a bare Solana mint. Null when it isn't a coin id we can look up. */
export function parseCoinId(value: unknown): { chain: ApiChain; address: string } | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  const at = raw.indexOf(":");
  const chain = at > 0 ? raw.slice(0, at).toLowerCase() : "solana";
  const address = at > 0 ? raw.slice(at + 1) : raw;
  if (!isApiChain(chain) || !isTokenAddress(chain, address)) return null;
  return { chain, address };
}

/** A whole number in [min, max], or `fallback` when missing or not a number. */
export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (value === null || value === undefined || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function parseWindow(value: unknown): "all" | "7d" {
  return value === "7d" ? "7d" : "all";
}

/* ---------- links back ---------- */

/** Every link out of an embed carries where it came from, so traffic from widgets can be counted. */
export function withRef(url: string, medium: string) {
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}utm_source=embed&utm_medium=${encodeURIComponent(medium)}`;
}

export function coinUrl(origin: string, chain: string, address: string) {
  return `${origin}/app?coin=${encodeURIComponent(`${chain}:${address}`)}`;
}

export function traderUrl(origin: string, id: string) {
  return `${origin}/s/${encodeURIComponent(id)}`;
}

/* ---------- shaping ---------- */

type TokenLike = {
  id: string;
  chain: string;
  address: string;
  pair: string;
  symbol: string;
  name: string;
  image?: string;
  price: number;
  change: { m5: number; h1: number; h6: number; h24: number };
  volume: number;
  liquidity: number;
  marketCap: number;
  dex: string;
  created?: number;
  buys24: number;
  sells24: number;
};

export type ApiCoin = {
  id: string;
  chain: string;
  address: string;
  symbol: string;
  name: string;
  image: string | null;
  priceUsd: number;
  marketCap: number;
  liquidity: number;
  volume24h: number;
  change: { m5: number; h1: number; h6: number; h24: number };
  txns24h: { buys: number; sells: number };
  dex: string;
  pair: string;
  createdAt: string | null;
  url: string;
};

const round = (value: number, digits = 2) => {
  const n = Number.isFinite(value) ? value : 0;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

/** Keep tiny memecoin prices readable: 6 significant figures. */
const sig = (value: number) => (Number.isFinite(value) && value > 0 ? Number(value.toPrecision(6)) : 0);

/** Only http(s) images go out, so a widget never renders a javascript: or data: URL from a feed. */
export function safeImage(url: unknown): string | null {
  return typeof url === "string" && /^https:\/\/[^\s"'<>]+$/i.test(url) ? url : null;
}

export function apiCoin(token: TokenLike, origin = API_SITE): ApiCoin {
  return {
    id: token.id,
    chain: token.chain,
    address: token.address,
    symbol: token.symbol,
    name: token.name,
    image: safeImage(token.image),
    priceUsd: sig(token.price),
    marketCap: Math.round(token.marketCap || 0),
    liquidity: Math.round(token.liquidity || 0),
    volume24h: Math.round(token.volume || 0),
    change: {
      m5: round(token.change.m5),
      h1: round(token.change.h1),
      h6: round(token.change.h6),
      h24: round(token.change.h24),
    },
    txns24h: { buys: token.buys24 || 0, sells: token.sells24 || 0 },
    dex: token.dex,
    pair: token.pair,
    createdAt: token.created ? new Date(token.created).toISOString() : null,
    url: coinUrl(origin, token.chain, token.address),
  };
}

type LeaderLike = { rank: number; id: string; name: string; pnl: number; returnPct: number; trades: number; winRate: number | null };

export type ApiLeader = {
  rank: number;
  id: string;
  name: string;
  pnlUsd: number;
  returnPct: number;
  trades: number;
  winRate: number | null;
  url: string;
};

export function apiLeader(row: LeaderLike, origin = API_SITE): ApiLeader {
  return {
    rank: row.rank,
    id: row.id,
    name: row.name,
    pnlUsd: round(row.pnl),
    returnPct: round(row.returnPct, 1),
    trades: row.trades,
    winRate: row.winRate,
    url: traderUrl(origin, row.id),
  };
}

type ShareLike = {
  found: boolean;
  id: string;
  name: string;
  rank: number | null;
  ranked: number;
  pnl: number;
  returnPct: number;
  trades: number;
  winRate: number | null;
  period: string;
  sells: number;
  best: { symbol: string; pct: number; pnl: number } | null;
};

export type ApiTrader = {
  id: string;
  name: string;
  period: string;
  rank: number | null;
  ranked: number;
  pnlUsd: number;
  returnPct: number;
  trades: number;
  closedTrades: number;
  winRate: number | null;
  bestTrade: { symbol: string; returnPct: number; pnlUsd: number } | null;
  url: string;
};

/** Null for a trader who doesn't exist, is banned or hid themselves: the API says 404 then. */
export function apiTrader(stats: ShareLike, origin = API_SITE): ApiTrader | null {
  if (!stats.found) return null;
  return {
    id: stats.id,
    name: stats.name,
    period: stats.period,
    rank: stats.rank,
    ranked: stats.ranked,
    pnlUsd: round(stats.pnl),
    returnPct: round(stats.returnPct, 1),
    trades: stats.trades,
    closedTrades: stats.sells,
    winRate: stats.winRate,
    bestTrade: stats.best ? { symbol: stats.best.symbol, returnPct: round(stats.best.pct, 1), pnlUsd: round(stats.best.pnl) } : null,
    url: traderUrl(origin, stats.id),
  };
}

/* ---------- widgets ---------- */

export type WidgetKind = "coin" | "leaderboard" | "trending";
export type WidgetTheme = "dark" | "light";

export type WidgetOptions = {
  kind: WidgetKind;
  /** Coin widget: `chain:address`. */
  coin?: string;
  theme: WidgetTheme;
  /** Leaderboard / trending rows. */
  rows: number;
  /** Leaderboard window. */
  window: "all" | "7d";
};

export const WIDGET_ROWS = { min: 3, max: 10, default: 5 } as const;

export function parseWidget(kind: unknown, query: { get(name: string): string | null }): WidgetOptions | null {
  if (kind !== "coin" && kind !== "leaderboard" && kind !== "trending") return null;
  const theme: WidgetTheme = query.get("theme") === "light" ? "light" : "dark";
  const rows = clampInt(query.get("rows"), WIDGET_ROWS.min, WIDGET_ROWS.max, WIDGET_ROWS.default);
  const window = parseWindow(query.get("window"));
  if (kind === "coin") {
    const coin = parseCoinId(query.get("coin") ?? query.get("id"));
    if (!coin) return null;
    return { kind, coin: `${coin.chain}:${coin.address}`, theme, rows, window };
  }
  return { kind, theme, rows, window };
}

/** Height that fits the widget without a scroll bar, for the iframe snippet. */
export function widgetHeight(options: Pick<WidgetOptions, "kind" | "rows">) {
  if (options.kind === "coin") return 256;
  return 96 + options.rows * 48;
}

function attr(value: string) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

/** `/embed/<kind>?…` path for an options set, without defaults. */
export function widgetPath(options: WidgetOptions) {
  const params = new URLSearchParams();
  if (options.kind === "coin" && options.coin) params.set("coin", options.coin);
  if (options.kind !== "coin" && options.rows !== WIDGET_ROWS.default) params.set("rows", String(options.rows));
  if (options.kind === "leaderboard" && options.window !== "all") params.set("window", options.window);
  if (options.theme !== "dark") params.set("theme", options.theme);
  const query = params.toString();
  return `/embed/${options.kind}${query ? `?${query}` : ""}`;
}

export function iframeSnippet(options: WidgetOptions, origin = API_SITE) {
  const title = options.kind === "coin" ? "MemeTrack coin" : options.kind === "leaderboard" ? "MemeTrack top traders" : "MemeTrack trending coins";
  return `<iframe src="${attr(origin + widgetPath(options))}" title="${title}" width="100%" height="${widgetHeight(options)}" style="border:0;max-width:420px;border-radius:16px" loading="lazy"></iframe>`;
}

export function scriptSnippet(options: WidgetOptions, origin = API_SITE) {
  const data: string[] = [`data-memetrack="${options.kind}"`];
  if (options.kind === "coin" && options.coin) data.push(`data-coin="${attr(options.coin)}"`);
  if (options.kind !== "coin" && options.rows !== WIDGET_ROWS.default) data.push(`data-rows="${options.rows}"`);
  if (options.kind === "leaderboard" && options.window !== "all") data.push(`data-window="${options.window}"`);
  if (options.theme !== "dark") data.push(`data-theme="${options.theme}"`);
  return `<div ${data.join(" ")}></div>\n<script src="${origin}/embed.js" async></script>`;
}
