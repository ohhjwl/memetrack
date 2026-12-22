/**
 * Cross-platform trader leaderboards (pump.fun, Axiom, Fomo, Hyperliquid): pure parsing and ranking.
 *
 * Every row comes from a public data provider; nothing here is made up.
 * - pump.fun and Fomo: copy.top `GET /v1/traders` (free, no key). Its rows carry
 *   `platforms: ["pumpfun" | "fomo"]`, so a mixed answer can be split per platform.
 * - Hyperliquid: copy.top `GET /v1/hyperliquid/traders`.
 * - Axiom: Solana Tracker `GET /v2/pnl/leaderboard/top?platform=axiom` (needs a free key,
 *   `SOLANA_TRACKER_API_KEY`). Without the key the Axiom tab says so instead of guessing.
 */

export const PLATFORMS = ["pumpfun", "fomo", "axiom", "hyperliquid"] as const;
export type PlatformId = (typeof PLATFORMS)[number];
export type PlatformWindow = "7d" | "30d";

export const PLATFORM_LABEL: Record<PlatformId, string> = {
  pumpfun: "pump.fun",
  axiom: "Axiom",
  fomo: "Fomo",
  hyperliquid: "Hyperliquid",
};

export type PlatformSource = "copy.top" | "Solana Tracker";

export const PLATFORM_SOURCE: Record<PlatformId, { name: PlatformSource; url: string }> = {
  pumpfun: { name: "copy.top", url: "https://copy.top" },
  fomo: { name: "copy.top", url: "https://copy.top" },
  hyperliquid: { name: "copy.top", url: "https://copy.top" },
  axiom: { name: "Solana Tracker", url: "https://www.solanatracker.io/leaderboard/axiom" },
};

export type PlatformRow = {
  rank: number;
  /** Profile id: copy.top handle, Solana wallet (Axiom) or 0x address (Hyperliquid). */
  id: string;
  /** Display name the provider gives (pump.fun / Fomo username, Solana Tracker identity) or a short wallet. */
  name: string;
  /** Solana wallet, when the provider gives one (Axiom). Opens in the MemeTrack wallet tracker. */
  wallet: string | null;
  /** Profit from positions closed in the window, USD. */
  realized: number;
  /** Realized plus open positions at the current price, USD, when the provider has it. */
  total: number | null;
  /** Return on money put in, as a fraction (0.12 = +12%). */
  roi: number | null;
  /** Share of winning trades or tokens, 0..1. */
  winRate: number | null;
  /** Closed trades (copy.top) or all trades (Solana Tracker) in the window. */
  trades: number | null;
  /** Provider badge such as "flipper", shown small next to the name. */
  tag: string | null;
  /** Public profile on the provider's site. */
  url: string;
};

export type PlatformBoardStatus = "ok" | "needs-key" | "unavailable";

export type PlatformBoard = {
  platform: PlatformId;
  window: PlatformWindow;
  status: PlatformBoardStatus;
  rows: PlatformRow[];
  source: PlatformSource;
  sourceUrl: string;
  /** ISO time the provider answered (or the cache was filled). */
  fetchedAt: string;
  /** Provider caveat to show under the list, if any. */
  note: string | null;
};

export const BOARD_SIZE = 50;
/** Most rows copy.top gives in one answer. */
export const COPY_TOP_MAX = 20;

export function cleanPlatform(value: unknown): PlatformId {
  return PLATFORMS.includes(value as PlatformId) ? (value as PlatformId) : "pumpfun";
}

export function cleanPlatformWindow(value: unknown): PlatformWindow {
  return value === "30d" ? "30d" : "7d";
}

export function cleanPlatformInput(input: unknown): {
  platform: PlatformId;
  window: PlatformWindow;
} {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  return { platform: cleanPlatform(raw.platform), window: cleanPlatformWindow(raw.window) };
}

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isSolanaAddress(value: unknown): value is string {
  return typeof value === "string" && BASE58.test(value);
}

export function num(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

export function text(value: unknown, max = 40): string | null {
  if (typeof value !== "string") return null;
  // Drop control characters and trim; names come from other sites.
  const clean = [...value]
    .filter((ch) => ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) !== 127)
    .join("")
    .trim();
  return clean ? clean.slice(0, max) : null;
}

/** 0.37 or 37 → 0.37. Providers disagree on percent vs fraction. */
export function asFraction(value: unknown): number | null {
  const n = num(value);
  if (n == null) return null;
  return Math.abs(n) > 1 ? n / 100 : n;
}

export function shortWallet(address: string) {
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

/** Keep only http(s) links on the provider's own host, without tracking params. */
export function safeProfileUrl(value: unknown, host: string, fallback: string): string {
  if (typeof value !== "string") return fallback;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || (url.hostname !== host && !url.hostname.endsWith(`.${host}`))) return fallback;
    for (const key of [...url.searchParams.keys()]) if (key.startsWith("utm_")) url.searchParams.delete(key);
    return url.toString();
  } catch {
    return fallback;
  }
}

function rank(rows: Omit<PlatformRow, "rank">[]): PlatformRow[] {
  return rows
    .sort((a, b) => b.realized - a.realized)
    .slice(0, BOARD_SIZE)
    .map((row, index) => ({ ...row, rank: index + 1 }));
}

/* ---------- copy.top (pump.fun, Fomo) ---------- */

export type CopyTopTrader = {
  handle?: unknown;
  name?: unknown;
  platforms?: unknown;
  pnl?: unknown;
  realized?: unknown;
  unrealized?: unknown;
  roi?: unknown;
  winRate?: unknown;
  closed?: unknown;
  badges?: unknown;
  url?: unknown;
};

export type CopyTopAnswer = { window?: unknown; traders?: unknown; note?: unknown };

export function copyTopUrl(platform: PlatformId, window: PlatformWindow, filtered: boolean) {
  const params = new URLSearchParams({
    window,
    sort: "realized",
    limit: String(COPY_TOP_MAX),
  });
  if (filtered) params.set("platform", platform);
  return `https://copy.top/v1/traders?${params.toString()}`;
}

/** Rows for one platform from a copy.top answer. Rows tagged with other platforms are left out. */
export function parseCopyTop(answer: CopyTopAnswer | null | undefined, platform: PlatformId): PlatformRow[] {
  const list = Array.isArray(answer?.traders) ? (answer.traders as CopyTopTrader[]) : [];
  const rows: Omit<PlatformRow, "rank">[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const platforms = Array.isArray(item.platforms) ? item.platforms.filter((p): p is string => typeof p === "string") : [];
    if (!platforms.includes(platform)) continue;
    const handle = text(item.handle, 64);
    const realized = num(item.realized);
    if (!handle || realized == null || seen.has(handle)) continue;
    seen.add(handle);
    const badge = Array.isArray(item.badges) ? (item.badges[0] as { label?: unknown } | undefined) : undefined;
    rows.push({
      id: handle,
      name: text(item.name) ?? handle,
      wallet: null,
      realized,
      total: num(item.pnl),
      roi: num(item.roi),
      winRate: asFraction(item.winRate),
      trades: num(item.closed),
      tag: text(badge?.label, 16),
      url: safeProfileUrl(item.url, "copy.top", `https://copy.top/t/${encodeURIComponent(handle)}`),
    });
  }
  return rank(rows);
}

/* ---------- copy.top (Hyperliquid) ---------- */

export function hyperliquidUrl(window: PlatformWindow) {
  return `https://copy.top/v1/hyperliquid/traders?window=${window}&sort=pnl&limit=${COPY_TOP_MAX}`;
}

export function parseHyperliquidBoard(answer: { traders?: unknown } | null | undefined): PlatformRow[] {
  const list = Array.isArray(answer?.traders) ? (answer.traders as Record<string, unknown>[]) : [];
  const rows: Omit<PlatformRow, "rank">[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const id = item && typeof item === "object" && typeof item.address === "string" ? item.address.toLowerCase() : "";
    const pnl = num(item?.pnl);
    if (!/^0x[a-f0-9]{40}$/.test(id) || pnl == null || seen.has(id)) continue;
    seen.add(id);
    rows.push({
      id,
      name: text(item.displayName) ?? `${id.slice(0, 6)}…${id.slice(-4)}`,
      wallet: null,
      realized: pnl,
      total: pnl,
      roi: num(item.roi),
      winRate: num(item.winRate),
      trades: null,
      tag: text(item.style, 16),
      url: `https://copy.top/t/hl/${id}`,
    });
  }
  return rank(rows);
}

export const HYPERLIQUID_NOTE = "Account P&L for the window, open positions included.";

/* ---------- Solana Tracker (Axiom) ---------- */

export type TrackerTrader = {
  wallet?: unknown;
  period?: { realized?: unknown; roi?: unknown; volume?: unknown } | null;
  ending?: { pnl?: { realized?: unknown; total?: unknown } | null } | null;
  invested?: unknown;
  counts?: { trades?: unknown } | null;
  winRate?: unknown;
  identity?: { name?: unknown } | null;
};

export type TrackerAnswer = { traders?: unknown };

export function trackerUrl(window: PlatformWindow) {
  const params = new URLSearchParams({
    platform: "axiom",
    days: window === "30d" ? "30" : "7",
    sort: "realized",
    direction: "desc",
    limit: String(BOARD_SIZE),
  });
  return `https://data.solanatracker.io/v2/pnl/leaderboard/top?${params.toString()}`;
}

export function parseTracker(answer: TrackerAnswer | null | undefined): PlatformRow[] {
  const list = Array.isArray(answer?.traders) ? (answer.traders as TrackerTrader[]) : [];
  const rows: Omit<PlatformRow, "rank">[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const wallet = item.wallet;
    if (!isSolanaAddress(wallet) || seen.has(wallet)) continue;
    const realized = num(item.period?.realized);
    if (realized == null) continue;
    seen.add(wallet);
    const invested = num(item.invested);
    const roi = invested && invested > 0 ? realized / invested : asFraction(item.period?.roi);
    rows.push({
      id: wallet,
      name: text(item.identity?.name) ?? shortWallet(wallet),
      wallet,
      realized,
      total: null,
      roi,
      winRate: asFraction(item.winRate),
      trades: num(item.counts?.trades),
      tag: null,
      url: `https://www.solanatracker.io/wallet/${wallet}`,
    });
  }
  return rank(rows);
}

export function emptyBoard(platform: PlatformId, window: PlatformWindow, status: PlatformBoardStatus, at = new Date()): PlatformBoard {
  const source = PLATFORM_SOURCE[platform];
  return {
    platform,
    window,
    status,
    rows: [],
    source: source.name,
    sourceUrl: source.url,
    fetchedAt: at.toISOString(),
    note: null,
  };
}

export const COPY_TOP_NOTE = "Realized P&L is for the window. ROI and win rate are 30-day figures from copy.top.";
