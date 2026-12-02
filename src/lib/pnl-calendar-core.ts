/**
 * P&L calendar maths, kept free of React and storage so it can be tested with node --test.
 *
 * Two sources feed the calendar:
 * - paper: every paper sell already carries its realized P&L.
 * - wallet: real swaps. Saved wallets' full on-chain history (wallet-history-core, exact amounts,
 *   SOL at that day's price) plus swaps logged on this device (live-fills, price when sent). A
 *   sell's P&L is measured against the running average cost of earlier buys of the same coin from
 *   the same wallet. Coins with no known buy (transfers in) have no cost, so only the part covered
 *   by known buys counts.
 *
 * Days are local calendar days, keyed "YYYY-MM-DD".
 */

export type PnlSource = "paper" | "wallet";

export type ClosedTrade = {
  id: string;
  time: number;
  tokenId: string;
  symbol: string;
  /** What the sell brought in, in dollars. */
  usd: number;
  pnl: number;
  source: PnlSource;
};

type PaperFillLike = {
  id: string;
  time: number;
  side: "buy" | "sell";
  tokenId: string;
  symbol: string;
  usd: number;
  pnl: number;
};

type LiveFillLike = {
  id: string;
  time: number;
  side: "buy" | "sell";
  wallet: string;
  tokenId: string;
  symbol: string;
  price: number;
  usd: number;
};

export function paperClosed(fills: PaperFillLike[]): ClosedTrade[] {
  return fills
    .filter((fill) => fill.side === "sell" && Number.isFinite(fill.pnl) && fill.time > 0)
    .map((fill) => ({
      id: `p:${fill.id}`,
      time: fill.time,
      tokenId: fill.tokenId,
      symbol: fill.symbol,
      usd: fill.usd,
      pnl: fill.pnl,
      source: "paper" as const,
    }));
}

export function walletClosed(fills: LiveFillLike[]): ClosedTrade[] {
  const books = new Map<string, { qty: number; cost: number }>();
  const out: ClosedTrade[] = [];
  for (const fill of [...fills].sort((a, b) => a.time - b.time)) {
    if (!(fill.price > 0) || !(fill.usd > 0)) continue;
    const key = `${fill.wallet}|${fill.tokenId}`;
    const book = books.get(key) ?? { qty: 0, cost: 0 };
    const units = fill.usd / fill.price;
    if (fill.side === "buy") {
      book.qty += units;
      book.cost += fill.usd;
      books.set(key, book);
      continue;
    }
    if (book.qty <= 0) continue;
    const matched = Math.min(units, book.qty);
    const avg = book.cost / book.qty;
    const proceeds = fill.usd * (matched / units);
    out.push({
      id: `w:${fill.id}`,
      time: fill.time,
      tokenId: fill.tokenId,
      symbol: fill.symbol,
      usd: proceeds,
      pnl: proceeds - avg * matched,
      source: "wallet",
    });
    // A sell that takes (almost) everything closes the position, so dust doesn't skew the next entry.
    if (matched >= book.qty * 0.995) {
      book.qty = 0;
      book.cost = 0;
    } else {
      book.cost -= avg * matched;
      book.qty -= matched;
    }
    books.set(key, book);
  }
  return out;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function dayKey(time: number | Date) {
  const date = typeof time === "number" ? new Date(time) : time;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function keyOf(year: number, month: number, day: number) {
  return `${year}-${pad(month + 1)}-${pad(day)}`;
}

export type DayStat = {
  key: string;
  pnl: number;
  trades: number;
  wins: number;
  losses: number;
  volume: number;
  items: ClosedTrade[];
};

export function groupByDay(trades: ClosedTrade[]) {
  const days = new Map<string, DayStat>();
  for (const trade of trades) {
    const key = dayKey(trade.time);
    const day = days.get(key) ?? { key, pnl: 0, trades: 0, wins: 0, losses: 0, volume: 0, items: [] };
    day.pnl += trade.pnl;
    day.trades += 1;
    day.volume += trade.usd;
    if (trade.pnl > 0) day.wins += 1;
    else if (trade.pnl < 0) day.losses += 1;
    day.items.push(trade);
    days.set(key, day);
  }
  for (const day of days.values()) day.items.sort((a, b) => b.time - a.time);
  return days;
}

/** Weeks of the month, each 7 slots of a day number or null, starting on Sunday (0) or Monday (1). */
export function monthWeeks(year: number, month: number, weekStart: 0 | 1 = 0) {
  const lead = (new Date(year, month, 1).getDay() - weekStart + 7) % 7;
  const count = new Date(year, month + 1, 0).getDate();
  const cells: Array<number | null> = Array.from({ length: lead }, () => null);
  for (let day = 1; day <= count; day += 1) cells.push(day);
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: Array<Array<number | null>> = [];
  for (let at = 0; at < cells.length; at += 7) weeks.push(cells.slice(at, at + 7));
  return weeks;
}

export function weekdayLabels(weekStart: 0 | 1 = 0) {
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return [...names.slice(weekStart), ...names.slice(0, weekStart)];
}

export type PeriodStats = {
  pnl: number;
  trades: number;
  wins: number;
  losses: number;
  /** Share of closed trades that made money, 0–100, or null with no trades. */
  winRate: number | null;
  greenDays: number;
  redDays: number;
  tradingDays: number;
  best: DayStat | null;
  worst: DayStat | null;
  avgDay: number;
  volume: number;
  /** Longest run of consecutive green trading days (days with no trades don't break it). */
  greenStreak: number;
};

export function periodStats(days: DayStat[]): PeriodStats {
  const sorted = [...days].filter((day) => day.trades > 0).sort((a, b) => a.key.localeCompare(b.key));
  let pnl = 0;
  let trades = 0;
  let wins = 0;
  let losses = 0;
  let volume = 0;
  let greenDays = 0;
  let redDays = 0;
  let best: DayStat | null = null;
  let worst: DayStat | null = null;
  let run = 0;
  let greenStreak = 0;
  for (const day of sorted) {
    pnl += day.pnl;
    trades += day.trades;
    wins += day.wins;
    losses += day.losses;
    volume += day.volume;
    if (day.pnl > 0) {
      greenDays += 1;
      run += 1;
      greenStreak = Math.max(greenStreak, run);
    } else {
      if (day.pnl < 0) redDays += 1;
      run = 0;
    }
    if (day.pnl > 0 && (!best || day.pnl > best.pnl)) best = day;
    if (day.pnl < 0 && (!worst || day.pnl < worst.pnl)) worst = day;
  }
  return {
    pnl,
    trades,
    wins,
    losses,
    winRate: trades ? (wins / trades) * 100 : null,
    greenDays,
    redDays,
    tradingDays: sorted.length,
    best,
    worst,
    avgDay: sorted.length ? pnl / sorted.length : 0,
    volume,
    greenStreak,
  };
}

export function daysInMonth(days: Map<string, DayStat>, year: number, month: number) {
  const prefix = `${year}-${pad(month + 1)}-`;
  return [...days.values()].filter((day) => day.key.startsWith(prefix));
}

export function daysInYear(days: Map<string, DayStat>, year: number) {
  const prefix = `${year}-`;
  return [...days.values()].filter((day) => day.key.startsWith(prefix));
}

/** 0–1 strength for shading a cell, on a square-root scale so one huge day doesn't wash out the rest. */
export function intensity(value: number, scale: number) {
  if (!value || !(scale > 0)) return 0;
  return Math.min(1, Math.sqrt(Math.abs(value) / scale));
}
