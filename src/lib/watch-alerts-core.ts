/**
 * Per-coin watchlist alerts (pure rules, shared by the server, the desk and tests).
 *
 * Each starred coin can carry its own rule on top of the account-wide
 * "starred coin moves" setting:
 *   - move   : its own % and window (replaces the account-wide move for that coin)
 *   - volume : a volume spike, the last 5 min or 1 h traded at N x its 24 h pace
 *   - mute   : no move / volume alerts for this coin at all
 * Price and market-cap targets stay in `alert_targets` (the chart bell).
 */

export type WatchMoveWindow = "m5" | "h1" | "h6" | "h24";
export type WatchVolWindow = "m5" | "h1";

export type WatchAlertRule = {
  tokenId: string;
  symbol: string;
  moveOn: boolean;
  movePct: number;
  moveWindow: WatchMoveWindow;
  volOn: boolean;
  /** Spike multiple: window volume vs the coin's average for that window over 24 h. */
  volMult: number;
  volWindow: WatchVolWindow;
  /** Smallest window volume (USD) that can alert, so dead coins don't spam. */
  volMin: number;
  muted: boolean;
};

export type WatchQuote = {
  id: string;
  symbol: string;
  price: number;
  marketCap: number;
  change: Record<WatchMoveWindow, number>;
  volume: { m5: number; h1: number; h24: number };
};

export const WATCH_ALERT_MAX = 200;
export const VOL_MULTS = [2, 3, 5, 10] as const;
export const VOL_MINS = [1_000, 5_000, 25_000, 100_000] as const;
export const MOVE_PCTS = [5, 10, 15, 25, 50, 100] as const;

const ID_RE = /^[a-z0-9-]{2,20}:[A-Za-z0-9]{20,64}$/;
const WINDOW_MIN: Record<WatchVolWindow, number> = { m5: 5, h1: 60 };
/** One volume alert per coin per window per this long. */
export const VOL_COOLDOWN_MS: Record<WatchVolWindow, number> = { m5: 60 * 60_000, h1: 3 * 60 * 60_000 };

export const isWatchTokenId = (value: unknown): value is string => typeof value === "string" && ID_RE.test(value);
const isMoveWindow = (v: unknown): v is WatchMoveWindow => v === "m5" || v === "h1" || v === "h6" || v === "h24";
const isVolWindow = (v: unknown): v is WatchVolWindow => v === "m5" || v === "h1";

function clamp(value: unknown, min: number, max: number, fallback: number) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

export function defaultWatchRule(tokenId: string, symbol = "?"): WatchAlertRule {
  return {
    tokenId,
    symbol,
    moveOn: true,
    movePct: 15,
    moveWindow: "h1",
    volOn: true,
    volMult: 3,
    volWindow: "h1",
    volMin: 5_000,
    muted: false,
  };
}

/** Anything (form input, a db row) into a valid rule, or null when the coin id is bad. */
export function cleanWatchRule(input: unknown): WatchAlertRule | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const tokenId = raw.tokenId ?? raw.token_id;
  if (!isWatchTokenId(tokenId)) return null;
  const base = defaultWatchRule(tokenId);
  const symbol = typeof raw.symbol === "string" && raw.symbol.trim() ? raw.symbol.trim().slice(0, 24) : base.symbol;
  const pick = <T>(camel: string, snake: string, fallback: T) => (raw[camel] !== undefined ? raw[camel] : raw[snake] !== undefined ? raw[snake] : fallback);
  const moveWindow = pick("moveWindow", "move_window", base.moveWindow);
  const volWindow = pick("volWindow", "vol_window", base.volWindow);
  return {
    tokenId,
    symbol,
    moveOn: pick("moveOn", "move_on", base.moveOn) === true,
    movePct: Math.round(clamp(pick("movePct", "move_pct", base.movePct), 1, 1000, base.movePct) * 10) / 10,
    moveWindow: isMoveWindow(moveWindow) ? moveWindow : base.moveWindow,
    volOn: pick("volOn", "vol_on", base.volOn) === true,
    volMult: Math.round(clamp(pick("volMult", "vol_mult", base.volMult), 1.5, 50, base.volMult) * 10) / 10,
    volWindow: isVolWindow(volWindow) ? volWindow : base.volWindow,
    volMin: Math.round(clamp(pick("volMin", "vol_min", base.volMin), 0, 10_000_000, base.volMin)),
    muted: pick("muted", "muted", false) === true,
  };
}

/**
 * How fast the coin is trading now vs its own 24 h pace. Null when there is
 * no 24 h history to compare with (brand-new coins would always "spike").
 */
export function volumeRatio(quote: Pick<WatchQuote, "volume">, window: WatchVolWindow): { ratio: number; vol: number; pace: number } | null {
  const vol = Math.max(0, quote.volume[window] || 0);
  const day = Math.max(0, quote.volume.h24 || 0);
  // Average volume per window over the day, the spike's own volume taken out.
  const rest = Math.max(0, day - vol);
  const slots = (24 * 60) / WINDOW_MIN[window] - 1;
  const pace = rest / slots;
  if (!(pace > 0)) return null;
  return { ratio: vol / pace, vol, pace };
}

export type WatchHit =
  | { kind: "move"; key: string; up: boolean; change: number; window: WatchMoveWindow }
  | { kind: "vol"; key: string; ratio: number; vol: number; window: WatchVolWindow };

const MOVE_MS: Record<WatchMoveWindow, number> = { m5: 5 * 60_000, h1: 60 * 60_000, h6: 6 * 60 * 60_000, h24: 24 * 60 * 60_000 };

/**
 * What a coin's own rule fires right now. Keys are cooldown keys for
 * alert_log: the move key matches the account-wide one's shape so one move
 * never alerts twice, and the volume key changes once per cooldown.
 */
export function watchHits(rule: WatchAlertRule, quote: WatchQuote, now: number): WatchHit[] {
  if (rule.muted) return [];
  const hits: WatchHit[] = [];
  if (rule.moveOn) {
    const change = quote.change[rule.moveWindow] ?? 0;
    if (Math.abs(change) >= rule.movePct) {
      const up = change > 0;
      const bucket = Math.floor(now / MOVE_MS[rule.moveWindow]);
      hits.push({ kind: "move", key: `move:${rule.tokenId}:${rule.moveWindow}:${up ? "u" : "d"}:${bucket}`, up, change, window: rule.moveWindow });
    }
  }
  if (rule.volOn) {
    const spike = volumeRatio(quote, rule.volWindow);
    if (spike && spike.vol >= rule.volMin && spike.ratio >= rule.volMult) {
      const bucket = Math.floor(now / VOL_COOLDOWN_MS[rule.volWindow]);
      hits.push({ kind: "vol", key: `vol:${rule.tokenId}:${rule.volWindow}:${bucket}`, ratio: spike.ratio, vol: spike.vol, window: rule.volWindow });
    }
  }
  return hits;
}

const WINDOW_TEXT: Record<WatchMoveWindow, string> = { m5: "5 min", h1: "1 hour", h6: "6 hours", h24: "24 hours" };

export function compactUsd(n: number) {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

/** Title and body for a volume spike alert. */
export function volumeAlertText(symbol: string, hit: Extract<WatchHit, { kind: "vol" }>, quote: Pick<WatchQuote, "change" | "marketCap">) {
  const move = quote.change[hit.window] ?? 0;
  const sign = move >= 0 ? "+" : "";
  return {
    title: `${symbol} volume spike: ${hit.ratio >= 10 ? Math.round(hit.ratio) : hit.ratio.toFixed(1)}x normal`,
    body: `${compactUsd(hit.vol)} traded in the last ${WINDOW_TEXT[hit.window]} · price ${sign}${move.toFixed(1)}% · MC ${compactUsd(quote.marketCap)}`,
  };
}

/** One-line summary for the bell / list ("±15% in 1h · 3x volume"). */
export function describeWatchRule(rule: WatchAlertRule): string {
  if (rule.muted) return "Muted";
  const parts: string[] = [];
  if (rule.moveOn) parts.push(`±${rule.movePct}% in ${WINDOW_TEXT[rule.moveWindow].replace(" hours", "h").replace(" hour", "h").replace(" min", "m")}`);
  if (rule.volOn) parts.push(`${rule.volMult}x volume (${rule.volWindow === "m5" ? "5m" : "1h"})`);
  return parts.length ? parts.join(" · ") : "Off";
}

/** True when the rule sends anything at all. */
export const ruleActive = (rule: WatchAlertRule | null | undefined) => Boolean(rule && !rule.muted && (rule.moveOn || rule.volOn));
