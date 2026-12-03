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
  /** Window the numbers cover. For "all", pnl/returnPct are equity; otherwise closed trades in the window. */
  period: SharePeriod;
  /** Closed sells in the window (all time for "all"). */
  sells: number;
};

export const SHARE_SITE = "https://www.memetrack.lol";

export function emptyShare(id: string): ShareStats {
  return { found: false, id, name: "", rank: null, ranked: 0, pnl: 0, returnPct: 0, trades: 0, winRate: null, best: null, hidden: false, updatedAt: 0, period: "all", sells: 0 };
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

/* ------------------------------------------------------------------------ */
/* Periods, single-trade and open-position cards                             */
/* ------------------------------------------------------------------------ */

/** Window a results card covers. "all" is equity since the account started; the rest are closed trades. */
export type SharePeriod = "all" | "30d" | "7d" | "1d";

export const SHARE_PERIODS: { id: SharePeriod; label: string; long: string; days: number }[] = [
  { id: "all", label: "All time", long: "all time", days: 0 },
  { id: "30d", label: "30D", long: "last 30 days", days: 30 },
  { id: "7d", label: "7D", long: "last 7 days", days: 7 },
  { id: "1d", label: "24H", long: "last 24 hours", days: 1 },
];

export function parsePeriod(value: unknown): SharePeriod {
  return SHARE_PERIODS.some((period) => period.id === value) ? (value as SharePeriod) : "all";
}

export function periodInfo(period: SharePeriod) {
  return SHARE_PERIODS.find((item) => item.id === period) ?? SHARE_PERIODS[0];
}

/** Server trade ids are bigserial numbers. */
export function isTradeId(value: unknown): value is string {
  return typeof value === "string" && /^[1-9][0-9]{0,17}$/.test(value);
}

/**
 * Closed-trade totals for a window. `pct` is return on what those sells cost
 * (sum P&L / sum cost), since a window has no starting balance of its own.
 */
export function periodTotals(sells: { pnl: number; usd: number }[]) {
  let pnl = 0;
  let cost = 0;
  let wins = 0;
  for (const sell of sells) {
    const p = Number.isFinite(sell.pnl) ? sell.pnl : 0;
    const usd = Number.isFinite(sell.usd) ? sell.usd : 0;
    pnl += p;
    cost += Math.max(0, usd - p);
    if (p > 0) wins += 1;
  }
  return {
    pnl,
    pct: cost > 0 ? (pnl / cost) * 100 : 0,
    sells: sells.length,
    wins,
    winRate: sells.length ? Math.round((wins / sells.length) * 100) : null,
  };
}

/** One closed sell, or an open position, as a flex card. */
export type ShareTrade = {
  found: boolean;
  /** Board id of the trader. */
  id: string;
  /** Server trade id for a closed sell; "" for an open position. */
  tradeId: string;
  open: boolean;
  name: string;
  rank: number | null;
  hidden: boolean;
  symbol: string;
  chain: string;
  address: string;
  /** Closed: realized P&L. Open: unrealized at the mark. */
  pnl: number;
  pct: number;
  /** Exit (or mark) value over cost, e.g. 3.2 for a 3.2x. */
  multiple: number;
  cost: number;
  value: number;
  entryPrice: number;
  exitPrice: number;
  /** Market caps from today's supply; 0 when unknown. */
  entryMc: number;
  exitMc: number;
  time: number;
};

export function emptyTrade(id: string, tradeId = ""): ShareTrade {
  return {
    found: false,
    id,
    tradeId,
    open: false,
    name: "",
    rank: null,
    hidden: false,
    symbol: "",
    chain: "",
    address: "",
    pnl: 0,
    pct: 0,
    multiple: 0,
    cost: 0,
    value: 0,
    entryPrice: 0,
    exitPrice: 0,
    entryMc: 0,
    exitMc: 0,
    time: 0,
  };
}

/**
 * Card numbers from a ledger row. A sell row stores proceeds (`usd`), realized
 * P&L and the fill price; cost and entry follow from those. `supply` (from
 * market cap / price today) turns prices into market caps.
 */
export function tradeFigures(input: { usd: number; pnl: number; qty: number; price: number; supply?: number }) {
  const value = Math.max(0, input.usd);
  const pnl = Number.isFinite(input.pnl) ? input.pnl : 0;
  const cost = Math.max(0, value - pnl);
  const qty = input.qty > 0 ? input.qty : 0;
  const entryPrice = qty > 0 ? cost / qty : 0;
  const exitPrice = input.price > 0 ? input.price : qty > 0 ? value / qty : 0;
  const supply = input.supply && input.supply > 0 ? input.supply : 0;
  return {
    pnl,
    cost,
    value,
    pct: cost > 0 ? (pnl / cost) * 100 : 0,
    multiple: cost > 0 ? value / cost : 0,
    entryPrice,
    exitPrice,
    entryMc: supply ? entryPrice * supply : 0,
    exitMc: supply ? exitPrice * supply : 0,
  };
}

export function multipleText(multiple: number) {
  if (!(multiple > 0)) return "";
  if (multiple >= 100) return `${Math.round(multiple)}x`;
  if (multiple >= 10) return `${multiple.toFixed(1)}x`;
  return `${multiple.toFixed(2)}x`;
}

/** "$45.2K", "$1.20M", "$3.4B" for market caps. */
export function compactUsd(value: number) {
  if (!(value > 0) || !Number.isFinite(value)) return "—";
  const units: [number, string][] = [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ];
  for (const [size, unit] of units) {
    if (value >= size) {
      const n = value / size;
      return `$${n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2)}${unit}`;
    }
  }
  return `$${value.toFixed(2)}`;
}

/** Token price with enough digits for sub-cent memecoins: $0.0₄5123 style is avoided for fonts, so plain significant digits. */
export function priceUsd(value: number) {
  if (!(value > 0) || !Number.isFinite(value)) return "—";
  if (value >= 1) return `$${value.toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
  return `$${value.toPrecision(3)}`;
}

/** Public page for one closed trade. */
export function tradePath(id: string, tradeId: string) {
  return `/s/${id}/${tradeId}`;
}

export function tradeImagePath(id: string, tradeId: string, version = 0) {
  return `/api/share-image/trade/${id}/${tradeId}${version ? `?v=${version}` : ""}`;
}

export function periodSharePath(id: string, period: SharePeriod) {
  return period === "all" ? sharePath(id) : `${sharePath(id)}?p=${period}`;
}

export function periodImagePath(id: string, period: SharePeriod, version = 0) {
  const params = new URLSearchParams();
  if (period !== "all") params.set("p", period);
  if (version) params.set("v", String(version));
  const query = params.toString();
  return `/api/share-image/${id}${query ? `?${query}` : ""}`;
}

export function periodShareText(stats: Pick<ShareStats, "rank" | "returnPct" | "pnl" | "best">, period: SharePeriod) {
  if (period === "all") return shareText(stats);
  const info = periodInfo(period);
  const parts = [`${signedUsd(stats.pnl)} (${signedPct(stats.returnPct)}) closed on MemeTrack paper, ${info.long}`];
  if (stats.rank) parts[0] += `, ranked ${ordinalRank(stats.rank)}`;
  if (stats.best && stats.best.pnl > 0) parts.push(`Best trade: $${stats.best.symbol} ${signedPct(stats.best.pct)}`);
  return `${parts.join(". ")}.`;
}

export function tradeShareText(trade: Pick<ShareTrade, "open" | "symbol" | "pct" | "multiple" | "entryMc" | "exitMc">) {
  const symbol = `$${trade.symbol}`;
  const multiple = trade.multiple >= 1.5 ? ` (${multipleText(trade.multiple)})` : "";
  const head = trade.open
    ? `Holding ${symbol} at ${signedPct(trade.pct)}${multiple} on MemeTrack paper`
    : `Closed ${symbol} for ${signedPct(trade.pct)}${multiple} on MemeTrack paper`;
  const mc =
    trade.entryMc > 0 && trade.exitMc > 0
      ? trade.open
        ? `Bought at ${compactUsd(trade.entryMc)} MC, now ${compactUsd(trade.exitMc)}.`
        : `Bought at ${compactUsd(trade.entryMc)} MC, sold at ${compactUsd(trade.exitMc)}.`
      : "";
  return mc ? `${head}. ${mc}` : `${head}.`;
}
