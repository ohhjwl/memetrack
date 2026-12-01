/**
 * Pure helpers for shareable results cards. No runtime imports, so the browser,
 * the server and `node --experimental-strip-types --test` can all use it.
 */

export type ShareBest = { symbol: string; pnl: number; pct: number };

export type ShareStats = {
  /** False when the trader doesn't exist, is banned, or hid themselves (for anyone but them). */
  found: boolean;
  id: string;
  name: string;
  /** Leaderboard rank among visible traders, all time. Null when hidden or not ranked. */
  rank: number | null;
  /** How many traders are ranked on the all-time board. */
  ranked: number;
  pnl: number;
  returnPct: number;
  trades: number;
  winRate: number | null;
  best: ShareBest | null;
  /** True when the trader is hidden from the board: the public link is off. */
  hidden: boolean;
  updatedAt: number;
};

export const SHARE_SITE = "https://www.memetrack.lol";

export function emptyShare(id: string): ShareStats {
  return { found: false, id, name: "", rank: null, ranked: 0, pnl: 0, returnPct: 0, trades: 0, winRate: null, best: null, hidden: false, updatedAt: 0 };
}

/** Return on cost for a closed trade. `proceeds` is what the sell brought in. */
export function tradePct(pnl: number, proceeds: number) {
  const cost = proceeds - pnl;
  return cost > 0 ? (pnl / cost) * 100 : 0;
}

export function signedPct(value: number) {
  if (!Number.isFinite(value)) return "0%";
  const digits = Math.abs(value) >= 100 ? 0 : 1;
  const text = Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${value < 0 ? "-" : "+"}${text}%`;
}

export function signedUsd(value: number) {
  if (!Number.isFinite(value)) return "$0";
  const abs = Math.abs(value);
  const text = abs >= 100_000 ? `${(abs / 1000).toFixed(0)}K` : abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${value < 0 ? "-" : "+"}$${text}`;
}

export function ordinalRank(rank: number | null) {
  return rank ? `#${rank.toLocaleString("en-US")}` : "Unranked";
}

/** Public page for a trader's card. Ids are the opaque 12-hex board ids. */
export function sharePath(id: string) {
  return `/s/${id}`;
}

export function shareImagePath(id: string, version = 0) {
  return `/api/share-image/${id}${version ? `?v=${version}` : ""}`;
}

/** Changes every 10 minutes, so X refetches the image now and then without busting caches per view. */
export function imageVersion(now = Date.now()) {
  return Math.floor(now / 600_000);
}

export function shareText(stats: Pick<ShareStats, "rank" | "returnPct" | "best">) {
  const parts = [`${signedPct(stats.returnPct)} on my MemeTrack paper account`];
  if (stats.rank) parts[0] += `, ranked ${ordinalRank(stats.rank)}`;
  if (stats.best && stats.best.pnl > 0) parts.push(`Best trade: $${stats.best.symbol} ${signedPct(stats.best.pct)}`);
  return `${parts.join(". ")}.`;
}

/** X (Twitter) compose link. Opens the post box with the text and link filled in. */
export function xIntentUrl(text: string, url: string) {
  const params = new URLSearchParams({ text, url });
  return `https://x.com/intent/post?${params.toString()}`;
}
