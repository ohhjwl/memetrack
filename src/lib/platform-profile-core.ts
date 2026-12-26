/**
 * Trader profiles from other platforms (pump.fun, Fomo, Axiom, Hyperliquid), parsed into one shape
 * the profile viewer can draw. Pure: no I/O, tested with node --test.
 *
 * Every number comes from a documented public API; what a provider doesn't publish stays null and
 * the viewer leaves it out.
 * - pump.fun, Fomo: copy.top `/v1/traders/{handle}` plus `/backtest` (what $100 a trade, a few
 *   seconds behind them, would have made). copy.top's API has no daily realized P&L for these two,
 *   so their curve is that copy simulation and is labelled as one.
 * - Hyperliquid: copy.top `/v1/hyperliquid/...`, with a real day-by-day history.
 * - Axiom: Solana Tracker `/v2/pnl/wallets/{wallet}/performance` and `/positions`, real daily P&L.
 */
import { asFraction, num, PLATFORMS, safeProfileUrl, shortWallet, text, type PlatformId } from "./platform-board-core.ts";

export type DayPnl = { /** YYYY-MM-DD, UTC. */ day: string; pnl: number };

export type ProfileCurve = {
  /** realized = the trader's own closed P&L; copy = a simulation of copying them. */
  kind: "realized" | "copy";
  /** Every day from the first to the last, oldest first (quiet days are 0). */
  days: DayPnl[];
  note: string;
};

export type ProfileBadge = { label: string; tone: "good" | "warn" | "bad"; detail: string };

export type ProfileTopTrade = { symbol: string; chain: string; address: string | null; pnl: number; /** Fraction. */ ret: number | null; time: number | null };

export type ProfilePosition = {
  symbol: string;
  chain: string;
  address: string | null;
  value: number;
  pnl: number | null;
  /** Return as a fraction. */
  ret: number | null;
  openedAt: number | null;
  /** The coin no longer trades. */
  dead?: boolean;
  /** Perps: "Short 15x · entry $43,770 · liq $57,218". */
  detail?: string;
  /** Closed positions, where the provider says. */
  invested?: number | null;
  holdMin?: number | null;
  buys?: number | null;
  sells?: number | null;
};

export type ProfileTrade = {
  id: string;
  time: number;
  side: "buy" | "sell";
  /** What to print on the chip when buy / sell isn't the right word (perps). */
  label?: string;
  symbol: string;
  chain: string;
  address: string | null;
  usd: number;
  marketCap: number | null;
  /** `marketCap` is from the moment of the trade, so it can be compared with now. */
  capAtTrade?: boolean;
  pnl: number | null;
};

export type ProfileThesis = { id: string; time: number; symbol: string; chain: string; address: string | null; text: string; ret: number | null; usd: number | null; /** Market cap where they got in, and at the provider's last look. */ entryCap: number | null; cap: number | null };

export type CopySim = { sizeUsd: number; delaySec: number; positions: number; pnl: number; roi: number | null; traderRoi: number | null; winRate: number | null; maxDrawdown: number | null; capped: boolean; /** Dollars lost to being late. */ delayCost: number | null };

/** What a coin looks like right now, from DexScreener. */
export type CoinNow = { marketCap: number; liquidity: number; change24: number };

export type PerpCoin = { coin: string; closes: number; pnl: number; winRate: number | null };
/** Hyperliquid only: how they trade and what it costs them. */
export type PerpStyle = {
  longShare: number | null;
  leverage: number | null;
  leveragePeak: number | null;
  tradesPerDay: number | null;
  takerShare: number | null;
  /** Over the daily history (up to 90 days). */
  fees: number | null;
  funding: number | null;
  liquidations: number | null;
  /** Closes of the last 30 days by market. */
  coins: PerpCoin[];
};

export type PlatformProfile = {
  platform: PlatformId;
  id: string;
  name: string;
  avatar: string | null;
  /** Realized P&L over the last 7 and 30 days, USD. */
  realized7: number | null;
  realized30: number | null;
  unrealized: number | null;
  roi: number | null;
  winRate: number | null;
  closed: number | null;
  holdMin: number | null;
  followers: number | null;
  copiers: number | null;
  openCount: number | null;
  accountValue: number | null;
  volume: number | null;
  profitFactor: number | null;
  maxDrawdownPct: number | null;
  /** copy.top's verdict on how safe they are to copy. */
  fairPlay: "clean" | "watch" | "flagged" | null;
  badges: ProfileBadge[];
  curve: ProfileCurve | null;
  top: ProfileTopTrade[];
  /** Biggest losers, worst first. */
  worst: ProfileTopTrade[];
  open: ProfilePosition[];
  closedPositions: ProfilePosition[];
  trades: ProfileTrade[];
  theses: ProfileThesis[];
  sim: CopySim | null;
  /** Coin pictures by Solana mint, where DexScreener has one. */
  images: Record<string, string>;
  /** Market now by Solana mint, where DexScreener has one. */
  coins: Record<string, CoinNow>;
  perps: PerpStyle | null;
  source: string;
  url: string;
  fetchedAt: string;
};

export type ProfileStatus = "ok" | "not-found" | "needs-key" | "unavailable";
export type ProfileAnswer = { status: ProfileStatus; profile: PlatformProfile | null; /** The server can follow this trader's live trades. */ canCopy: boolean };

/* ---------- ids ---------- */

export type ProfileRef = { platform: PlatformId; id: string };

const HANDLE = /^[A-Za-z0-9_.-]{1,64}$/;
const WALLET = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const EVM = /^0x[a-fA-F0-9]{40}$/;

export function isProfileId(platform: PlatformId, id: string) {
  if (platform === "axiom") return WALLET.test(id);
  if (platform === "hyperliquid") return EVM.test(id);
  // "." and ".." would change the request path.
  return HANDLE.test(id) && !/^\.+$/.test(id);
}

/** "pumpfun:pf_ab12" for links, copy rules and the desk's open-profile state. */
export function refKey(ref: ProfileRef) {
  return `${ref.platform}:${ref.id}`;
}

export function parseRef(value: unknown): ProfileRef | null {
  if (typeof value !== "string") return null;
  const cut = value.indexOf(":");
  if (cut < 1) return null;
  const platform = value.slice(0, cut) as PlatformId;
  const id = value.slice(cut + 1);
  return PLATFORMS.includes(platform) && isProfileId(platform, id) ? { platform, id } : null;
}

/* ---------- small readers ---------- */

type Obj = Record<string, unknown>;

function obj(value: unknown): Obj {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Obj) : {};
}

function list(value: unknown): Obj[] {
  return Array.isArray(value) ? value.filter((item): item is Obj => Boolean(item) && typeof item === "object") : [];
}

function when(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : null;
  if (typeof value !== "string") return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

/** copy.top chain names → the DexScreener ids the desk uses. */
const CHAIN_IDS: Record<string, string> = { bnb: "bsc", eth: "ethereum" };

export function deskChain(value: unknown): string {
  const chain = text(value, 24)?.toLowerCase() ?? "";
  return CHAIN_IDS[chain] ?? chain;
}

function address(value: unknown): string | null {
  const id = text(value, 80);
  return id && /^[A-Za-z0-9]{20,80}$/.test(id) ? id : null;
}

function httpsImage(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function usd(value: number) {
  return `$${value.toLocaleString("en-US", { maximumFractionDigits: value >= 1000 ? 0 : value >= 1 ? 2 : 6 })}`;
}

/* ---------- days ---------- */

const DAY_MS = 86_400_000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function dayKey(time: number) {
  return new Date(time).toISOString().slice(0, 10);
}

/** Sort, add up repeats and put a 0 on every quiet day, through `end` when given. Max ~400 days. */
export function fillDays(rows: DayPnl[], end?: string): DayPnl[] {
  const sums = new Map<string, number>();
  for (const row of rows) if (DAY.test(row.day) && Number.isFinite(Date.parse(row.day)) && Number.isFinite(row.pnl)) sums.set(row.day, (sums.get(row.day) ?? 0) + row.pnl);
  if (sums.size === 0) return [];
  const keys = [...sums.keys()].sort();
  const last = end && DAY.test(end) && end > keys[keys.length - 1] ? end : keys[keys.length - 1];
  const stop = Date.parse(last);
  const out: DayPnl[] = [];
  for (let at = Math.max(Date.parse(keys[0]), stop - 400 * DAY_MS); at <= stop; at += DAY_MS) {
    const day = dayKey(at);
    out.push({ day, pnl: sums.get(day) ?? 0 });
  }
  return out;
}

/** A running total → what each day added. */
export function dailyFromEquity(rows: { day: string; pnl: number }[]): DayPnl[] {
  const sorted = rows.filter((row) => DAY.test(row.day) && Number.isFinite(row.pnl)).sort((a, b) => a.day.localeCompare(b.day));
  return sorted.map((row, i) => ({ day: row.day, pnl: row.pnl - (i > 0 ? sorted[i - 1].pnl : 0) }));
}

export type CurveStats = { total: number; best: DayPnl | null; worst: DayPnl | null; green: number; red: number; /** Biggest drop from a high, in dollars (0 or more). */ drawdown: number };

export function curveStats(days: DayPnl[]): CurveStats {
  let total = 0;
  let peak = 0;
  let drawdown = 0;
  let best: DayPnl | null = null;
  let worst: DayPnl | null = null;
  let green = 0;
  let red = 0;
  for (const row of days) {
    total += row.pnl;
    peak = Math.max(peak, total);
    drawdown = Math.max(drawdown, peak - total);
    if (row.pnl > 0) green += 1;
    if (row.pnl < 0) red += 1;
    if (row.pnl > 0 && (!best || row.pnl > best.pnl)) best = row;
    if (row.pnl < 0 && (!worst || row.pnl < worst.pnl)) worst = row;
  }
  return { total, best, worst, green, red, drawdown };
}

/* ---------- copy.top: pump.fun and Fomo ---------- */

const TONES: Record<string, ProfileBadge["tone"]> = { loss: "bad", warn: "warn", gain: "good", good: "good" };

function blank(platform: PlatformId, id: string, at: number): PlatformProfile {
  return {
    platform,
    id,
    name: id,
    avatar: null,
    realized7: null,
    realized30: null,
    unrealized: null,
    roi: null,
    winRate: null,
    closed: null,
    holdMin: null,
    followers: null,
    copiers: null,
    openCount: null,
    accountValue: null,
    volume: null,
    profitFactor: null,
    maxDrawdownPct: null,
    fairPlay: null,
    badges: [],
    curve: null,
    top: [],
    worst: [],
    open: [],
    closedPositions: [],
    trades: [],
    theses: [],
    sim: null,
    images: {},
    coins: {},
    perps: null,
    source: "copy.top",
    url: "https://copy.top",
    fetchedAt: new Date(at).toISOString(),
  };
}

export function parseBacktest(answer: unknown): { sim: CopySim; curve: ProfileCurve | null; top: ProfileTopTrade[]; worst: ProfileTopTrade[] } | null {
  const raw = obj(answer);
  const pnl = num(raw.pnl_usd);
  const size = num(raw.size_usd) ?? 100;
  const positions = num(raw.positions) ?? 0;
  if (pnl == null || positions < 1) return null;
  const delay = num(raw.delay_s) ?? 5;
  const capped = typeof raw.capped === "string" && raw.capped.length > 0;
  // `equity_by_day` is a running total.
  const days = fillDays(dailyFromEquity(list(raw.equity_by_day).map((row) => ({ day: String(row.day ?? ""), pnl: num(row.pnl_usd) ?? Number.NaN }))));
  const ends = (rows: unknown, sign: 1 | -1) =>
    list(rows)
      .map((row): ProfileTopTrade | null => {
        const gain = num(row.pnl_usd);
        const symbol = text(row.symbol, 24);
        if (gain == null || gain * sign <= 0 || !symbol) return null;
        return { symbol, chain: deskChain(row.chain), address: address(row.token), pnl: gain, ret: size > 0 ? gain / size : null, time: when(row.closed_at) };
      })
      .filter((row): row is ProfileTopTrade => row !== null);
  return {
    sim: {
      sizeUsd: size,
      delaySec: delay,
      positions,
      pnl,
      roi: num(raw.roi),
      traderRoi: num(raw.trader_roi_same_positions),
      winRate: asFraction(raw.win_rate),
      maxDrawdown: num(raw.max_drawdown_usd),
      capped,
      delayCost: num(raw.delay_cost_usd),
    },
    curve: days.length
      ? {
          kind: "copy",
          days,
          note: `Simulated by copy.top: $${size} into each trade, ${delay}s after them${capped ? `, their latest ${positions} closed trades` : ""}. Fees not counted.`,
        }
      : null,
    top: ends(raw.best, 1),
    worst: ends(raw.worst, -1),
  };
}

export function parseCopyTopProfile(platform: "pumpfun" | "fomo", answer: unknown, backtest: unknown, at = Date.now()): PlatformProfile | null {
  const raw = obj(answer);
  const trader = obj(raw.trader);
  const id = text(trader.handle, 64);
  if (!id || !isProfileId(platform, id)) return null;
  const fair = trader.fairPlay;
  const back = parseBacktest(backtest);
  return {
    ...blank(platform, id, at),
    name: text(trader.name) ?? id,
    realized30: num(trader.realized),
    unrealized: num(trader.unrealized),
    roi: num(trader.roi),
    winRate: asFraction(trader.winRate),
    closed: num(trader.closed),
    holdMin: num(trader.holdMin),
    followers: num(trader.followers),
    copiers: num(trader.copiers),
    openCount: num(trader.openN),
    fairPlay: fair === "clean" || fair === "watch" || fair === "flagged" ? fair : null,
    badges: list(trader.badges)
      .map((row) => ({ label: text(row.label, 40) ?? "", tone: TONES[String(row.tone)] ?? "warn", detail: text(row.detail, 160) ?? "" }))
      .filter((row) => row.label)
      .slice(0, 5),
    curve: back?.curve ?? null,
    sim: back?.sim ?? null,
    top: back?.top ?? [],
    worst: back?.worst ?? [],
    open: list(raw.open_positions).map((row) => ({
      symbol: text(row.symbol, 24) ?? "?",
      chain: deskChain(row.chain),
      address: address(row.token),
      value: num(row.valueUsd) ?? 0,
      pnl: num(row.pnlUsd),
      ret: num(row.ret),
      openedAt: when(row.openedAt),
      dead: row.dead === true,
    })),
    trades: list(raw.latest_trades)
      .map((row, i): ProfileTrade | null => {
        const time = when(row.at);
        if (time == null || (row.side !== "buy" && row.side !== "sell")) return null;
        return {
          id: `${time}:${i}`,
          time,
          side: row.side,
          symbol: text(row.symbol, 24) ?? "?",
          chain: deskChain(row.chain),
          address: address(row.token),
          usd: num(row.usd) ?? 0,
          marketCap: num(row.mcap),
          capAtTrade: true,
          pnl: null,
        };
      })
      .filter((row): row is ProfileTrade => row !== null),
    theses: list(raw.theses)
      .map((row, i): ProfileThesis | null => {
        const body = text(row.text, 600);
        const time = when(row.at);
        if (!body || time == null) return null;
        return { id: text(row.id, 80) ?? String(i), time, symbol: text(row.symbol, 24) ?? "?", chain: deskChain(row.chain), address: address(row.token), text: body, ret: num(row.sinceRet), usd: num(row.sinceUsd), entryCap: num(row.entryMcap), cap: num(row.mcap) };
      })
      .filter((row): row is ProfileThesis => row !== null),
    url: safeProfileUrl(trader.url, "copy.top", `https://copy.top/t/${encodeURIComponent(id)}`),
  };
}

/* ---------- copy.top: Hyperliquid ---------- */

export function parseHyperliquid(id: string, answer: unknown, history: unknown, closed: unknown, at = Date.now()): PlatformProfile | null {
  const raw = obj(answer);
  const profile = obj(raw.profile);
  const metrics = obj(profile.metrics);
  const live = obj(raw.live);
  if (!raw.profile && !raw.live) return null;
  // Net of trading costs, with funding, as the provider defines it. Today isn't in the archive yet.
  const days = fillDays(
    list(obj(history).daily).map((row) => ({
      day: String(row.day ?? ""),
      pnl: (num(row.pnl_usd) ?? Number.NaN) - (num(row.trading_costs_usd) ?? 0) + (num(row.funding_usd) ?? 0),
    })),
    days1(at),
  );
  const ends = obj(closed);
  const roi = num(metrics.roi30d);
  const month = list(profile.windows).find((row) => row.window === "30d");
  const totals = obj(obj(history).totals);
  const perp = (row: Obj, sign: 1 | -1): ProfileTopTrade | null => {
    const gain = num(row.pnl_usd);
    const size = num(row.size_usd);
    const coin = text(row.coin, 24);
    if (gain == null || gain * sign <= 0 || !coin) return null;
    // size_usd is what the close was worth, so the money in is size minus gain on a long, plus on a short.
    const cost = size == null ? 0 : /short/i.test(String(row.dir)) ? size + gain : size - gain;
    return { symbol: coin, chain: "hyperliquid", address: null, pnl: gain, ret: cost > 0 ? gain / cost : null, time: when(row.t) };
  };
  return {
    ...blank("hyperliquid", id, at),
    name: text(profile.displayName) ?? `${id.slice(0, 6)}…${id.slice(-4)}`,
    realized7: num(ends.pnl_7d_usd),
    realized30: num(ends.pnl_30d_usd),
    unrealized: list(live.positions).length ? list(live.positions).reduce((sum, row) => sum + (num(row.unrealizedPnl) ?? 0), 0) : null,
    roi,
    winRate: num(ends.win_rate_pct) != null ? num(ends.win_rate_pct)! / 100 : num(metrics.winRate),
    closed: num(ends.closes),
    holdMin: num(metrics.medianHoldMin),
    openCount: list(live.positions).length,
    accountValue: num(profile.accountValue) ?? num(live.accountValue),
    volume: num(month?.volume),
    profitFactor: num(metrics.profitFactor),
    maxDrawdownPct: num(metrics.maxDd30dPct),
    badges: (Array.isArray(metrics.tags) ? metrics.tags : [])
      .map((tag) => text(tag, 20))
      .filter((tag): tag is string => Boolean(tag))
      .slice(0, 4)
      .map((label) => ({ label, tone: "good" as const, detail: "" })),
    curve: days.length ? { kind: "realized", days, note: "Closed P&L per day after trading costs, funding included. Updates once a day." } : null,
    top: list(ends.best)
      .map((row) => perp(row, 1))
      .filter((row): row is ProfileTopTrade => row !== null)
      .slice(0, 5),
    worst: list(ends.worst)
      .map((row) => perp(row, -1))
      .filter((row): row is ProfileTopTrade => row !== null)
      .slice(0, 5),
    perps: {
      longShare: num(metrics.longShare),
      leverage: num(metrics.leverageUsual),
      leveragePeak: num(metrics.leveragePeak),
      tradesPerDay: num(metrics.tradesPerDay),
      takerShare: num(metrics.takerRatio),
      fees: num(totals.trading_costs_usd),
      funding: num(totals.funding_usd),
      liquidations: num(totals.liquidations),
      coins: list(ends.by_coin)
        .map((row): PerpCoin | null => {
          const coin = text(row.coin, 24);
          const pnl = num(row.pnl_usd);
          const rate = num(row.win_rate_pct);
          return coin && pnl != null ? { coin, closes: num(row.closes) ?? 0, pnl, winRate: rate == null ? null : rate / 100 } : null;
        })
        .filter((row): row is PerpCoin => row !== null)
        .sort((a, b) => Math.abs(b.pnl) - Math.abs(a.pnl))
        .slice(0, 8),
    },
    open: list(live.positions).map((row) => {
      const size = num(row.size) ?? 0;
      const entry = num(row.entryPx);
      const liq = num(row.liquidationPx);
      const pnl = num(row.unrealizedPnl);
      const notional = entry != null ? Math.abs(size) * entry : 0;
      return {
        symbol: text(row.coin, 24) ?? "?",
        chain: "hyperliquid",
        address: null,
        value: Math.abs(num(row.positionValue) ?? 0),
        pnl,
        ret: pnl != null && notional > 0 ? pnl / notional : null,
        openedAt: null,
        detail: [`${size < 0 ? "Short" : "Long"}${num(row.leverage) ? ` ${num(row.leverage)}x` : ""}`, entry != null ? `entry ${usd(entry)}` : "", liq != null && liq > 0 ? `liq ${usd(liq)}` : ""]
          .filter(Boolean)
          .join(" · "),
      };
    }),
    trades: list(ends.latest)
      .map((row, i): ProfileTrade | null => {
        const time = when(row.t);
        if (time == null) return null;
        const dir = text(row.dir, 24) ?? "Close";
        return { id: `${time}:${i}`, time, side: /short/i.test(dir) ? "buy" : "sell", label: dir, symbol: text(row.coin, 24) ?? "?", chain: "hyperliquid", address: null, usd: num(row.size_usd) ?? 0, marketCap: null, pnl: num(row.pnl_usd) };
      })
      .filter((row): row is ProfileTrade => row !== null),
    url: `https://copy.top/t/hl/${id}`,
  };
}

/** Yesterday (UTC): the last full day an archive can hold. */
function days1(at: number) {
  return dayKey(at - DAY_MS);
}

/* ---------- Solana Tracker: Axiom ---------- */

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

/** Sum of the last `n` UTC days ending today. */
export function sumLast(days: DayPnl[], n: number, at: number) {
  const from = dayKey(at - (n - 1) * DAY_MS);
  return days.reduce((sum, row) => (row.day >= from ? sum + row.pnl : sum), 0);
}

/** How many closed and open positions we ask Solana Tracker for. */
export const TRACKER_CLOSED_MAX = 100;
export const TRACKER_OPEN_MAX = 50;

/**
 * `positions` is the wallet's best closed results of the last 30 days, `holding` what it holds now worth $1 or more.
 * A busy wallet fills the first list with winners only, so a full list says nothing about win rate,
 * number of trades or hold time: those stay empty (the caller may know them from the board).
 */
export function parseTrackerProfile(wallet: string, performance: unknown, positions: unknown, holding: unknown, trades: ProfileTrade[], at = Date.now()): PlatformProfile | null {
  const perf = obj(performance);
  const held = obj(positions);
  const rows = list(held.positions);
  const openRows = list(obj(holding).positions);
  const openKnown = Array.isArray(obj(holding).positions);
  // How many matched, even when the list is cut off. `stats.holding` would count every worthless leftover too.
  const heldCount = num(obj(obj(holding).stats).filtered);
  const capped = rows.length >= TRACKER_CLOSED_MAX;
  const days = fillDays(
    list(perf.days).map((row) => ({ day: String(row.date ?? ""), pnl: num(row.realizedPnl) ?? 0 })),
    dayKey(at),
  );
  if (!days.length && !rows.length && !openRows.length) return null;
  const identity = obj(perf.identity ?? held.identity);
  const shape = (row: Obj, value: number, gain: number | null, ret: number | null): ProfilePosition => {
    const meta = obj(row.meta);
    const mint = address(row.token);
    return { symbol: text(meta.symbol, 24) ?? (mint ? shortWallet(mint) : "?"), chain: "solana", address: mint, value, pnl: gain, ret, openedAt: when(obj(row.timing).firstBuy) };
  };
  const open: ProfilePosition[] = [];
  const done: ProfilePosition[] = [];
  const holds: number[] = [];
  let unrealized = 0;
  let wins = 0;
  for (const row of openRows) {
    const value = num(obj(row.current).value) ?? 0;
    const paper = num(obj(row.pnl).unrealized);
    const basis = num(obj(row.current).costBasis);
    if (value >= 1) {
      unrealized += paper ?? 0;
      open.push(shape(row, value, paper, paper != null && basis && basis > 0 ? paper / basis : null));
    }
  }
  for (const row of rows) {
    const gain = obj(row.pnl);
    const invested = num(row.invested) ?? 0;
    const made = num(gain.realized);
    if ((num(obj(row.counts).sells) ?? 0) > 0 && made != null) {
      const hold = num(obj(row.timing).holdTimeSecs);
      done.push({
        ...shape(row, num(row.proceeds) ?? 0, made, invested > 0 ? made / invested : null),
        invested: invested > 0 ? invested : null,
        holdMin: hold == null ? null : hold / 60,
        buys: num(obj(row.counts).buys),
        sells: num(obj(row.counts).sells),
      });
      if (made > 0) wins += 1;
      if (hold != null) holds.push(hold / 60);
    }
  }
  open.sort((a, b) => b.value - a.value);
  done.sort((a, b) => (b.pnl ?? 0) - (a.pnl ?? 0));
  const asTrade = (row: ProfilePosition): ProfileTopTrade => ({ symbol: row.symbol, chain: row.chain, address: row.address, pnl: row.pnl ?? 0, ret: row.ret, time: null });
  return {
    ...blank("axiom", wallet, at),
    name: text(identity.name) ?? shortWallet(wallet),
    avatar: httpsImage(identity.avatar),
    realized7: days.length ? sumLast(days, 7, at) : null,
    realized30: days.length ? sumLast(days, 30, at) : null,
    unrealized: open.length && openRows.length < TRACKER_OPEN_MAX ? unrealized : null,
    winRate: done.length && !capped ? wins / done.length : null,
    closed: capped ? null : done.length || null,
    holdMin: capped ? null : median(holds),
    openCount: !openKnown ? null : openRows.length < TRACKER_OPEN_MAX ? open.length : heldCount,
    volume: num(obj(perf.totals).volume),
    curve: days.length ? { kind: "realized", days, note: "Closed P&L per day for this wallet, from Solana Tracker." } : null,
    top: done
      .filter((row) => (row.pnl ?? 0) > 0)
      .slice(0, 5)
      .map(asTrade),
    // A full list holds the best results only, so its last rows aren't their worst.
    worst: capped
      ? []
      : done
          .filter((row) => (row.pnl ?? 0) < 0)
          .slice(-5)
          .reverse()
          .map(asTrade),
    open,
    closedPositions: done,
    trades,
    source: "Solana Tracker",
    url: `https://www.solanatracker.io/wallet/${wallet}`,
  };
}

/* ---------- search ---------- */

export type TraderHit = ProfileRef & { name: string };

export function parseSearch(answer: unknown): TraderHit[] {
  const out: TraderHit[] = [];
  for (const row of list(obj(answer).traders)) {
    const id = text(row.handle, 64);
    const platforms = Array.isArray(row.platforms) ? row.platforms : [];
    const platform = platforms.includes("pumpfun") ? "pumpfun" : platforms.includes("fomo") ? "fomo" : null;
    if (!id || !platform || !isProfileId(platform, id)) continue;
    out.push({ platform, id, name: text(row.name) ?? id });
  }
  return out.slice(0, 8);
}

/** A pasted wallet needs no lookup: 0x… is a Hyperliquid account, base58 a Solana wallet. */
export function hitFromAddress(query: string): TraderHit | null {
  const value = query.trim();
  if (EVM.test(value)) return { platform: "hyperliquid", id: value.toLowerCase(), name: `${value.slice(0, 6)}…${value.slice(-4)}` };
  if (WALLET.test(value)) return { platform: "axiom", id: value, name: shortWallet(value) };
  return null;
}

/* ---------- live trades of one trader, for copying ---------- */

export type TapeTrade = { ref: string; time: number; side: "buy" | "sell"; chain: string; address: string; symbol: string; usd: number };

/** `/v1/trades?traders=<handle>` rows, oldest first, only this trader's and only newer than `after`. */
export function parseTape(answer: unknown, handle: string, after: number): TapeTrade[] {
  const out: TapeTrade[] = [];
  const seen = new Map<string, number>();
  for (const row of list(obj(answer).trades)) {
    const time = when(row.at);
    const token = address(row.token);
    const chain = deskChain(row.chain);
    if (String(row.handle).toLowerCase() !== handle.toLowerCase() || time == null || time <= after || !token || !chain || (row.side !== "buy" && row.side !== "sell")) continue;
    // No trade id is given: same moment, coin, side and size is one trade, numbered if it repeats.
    const base = `${time}:${token}:${row.side}:${num(row.usd) ?? 0}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.push({ ref: n ? `${base}:${n}` : base, time, side: row.side, chain, address: token, symbol: text(row.symbol, 24) ?? "?", usd: num(row.usd) ?? 0 });
  }
  return out.sort((a, b) => a.time - b.time);
}
