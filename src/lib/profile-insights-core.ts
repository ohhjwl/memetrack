/**
 * The detail under a platform trader's chart, worked out from what the provider already sent.
 * Pure: no I/O, tested with node --test. Nothing here guesses: a part without enough data is null or
 * empty and the viewer leaves it out.
 */
import { curveStats, type DayPnl, type ProfilePosition, type ProfileTrade } from "./platform-profile-core.ts";

const DAY_MS = 86_400_000;

/* ---------- days ---------- */

export type WeekdayRow = { name: string; /** Days with a result. */ days: number; avg: number; green: number };
export type WeekRow = { from: string; to: string; pnl: number; green: number; red: number };
export type DayBreakdown = {
  /** Days with a result; quiet days don't count in the averages. */
  active: number;
  avg: number;
  median: number;
  greenRate: number;
  /** Money made on green days per $1 lost on red days. Null with no red day. */
  profitFactor: number | null;
  avgGreen: number | null;
  avgRed: number | null;
  greenRun: number;
  redRun: number;
  drawdown: number;
  /** Share of all green-day money that came from the best day. */
  bestShare: number | null;
  weekdays: WeekdayRow[];
  weeks: WeekRow[];
};

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function weekday(day: string) {
  return (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
}

function middle(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

export function dayBreakdown(days: DayPnl[]): DayBreakdown | null {
  const active = days.filter((row) => row.pnl !== 0);
  if (active.length < 2) return null;
  const green = active.filter((row) => row.pnl > 0).map((row) => row.pnl);
  const red = active.filter((row) => row.pnl < 0).map((row) => row.pnl);
  const won = sum(green);
  const lost = -sum(red);
  let greenRun = 0;
  let redRun = 0;
  let run = 0;
  // A quiet day neither extends nor ends a run.
  for (const row of active) {
    run = row.pnl > 0 ? Math.max(run, 0) + 1 : Math.min(run, 0) - 1;
    greenRun = Math.max(greenRun, run);
    redRun = Math.max(redRun, -run);
  }
  const weekdays = WEEKDAYS.map((name, i) => {
    const rows = active.filter((row) => weekday(row.day) === i);
    return { name, days: rows.length, avg: rows.length ? sum(rows.map((row) => row.pnl)) / rows.length : 0, green: rows.filter((row) => row.pnl > 0).length };
  });
  const weeks = new Map<string, WeekRow>();
  for (const row of days) {
    const key = new Date(Date.parse(row.day) - weekday(row.day) * DAY_MS).toISOString().slice(0, 10);
    const week = weeks.get(key) ?? { from: row.day, to: row.day, pnl: 0, green: 0, red: 0 };
    week.to = row.day;
    week.pnl += row.pnl;
    if (row.pnl > 0) week.green += 1;
    if (row.pnl < 0) week.red += 1;
    weeks.set(key, week);
  }
  const stats = curveStats(days);
  return {
    active: active.length,
    avg: (won - lost) / active.length,
    median: middle(active.map((row) => row.pnl)),
    greenRate: green.length / active.length,
    profitFactor: lost > 0 ? won / lost : null,
    avgGreen: green.length ? won / green.length : null,
    avgRed: red.length ? -lost / red.length : null,
    greenRun,
    redRun,
    drawdown: stats.drawdown,
    bestShare: won > 0 ? Math.max(...green) / won : null,
    weekdays,
    weeks: [...weeks.values()].reverse(),
  };
}

/* ---------- buckets ---------- */

export type Bucket = { label: string; count: number };
export type ResultBucket = Bucket & { pnl: number; wins: number };

const RETURNS: [string, number][] = [
  ["Down 50%+", -0.5],
  ["Down 0–50%", 0],
  ["Up 0–50%", 0.5],
  ["Up 50–100%", 1],
  ["2x to 5x", 4],
  ["5x+", Infinity],
];

const HOLDS: [string, number][] = [
  ["Under 5 min", 5],
  ["5–30 min", 30],
  ["30 min – 4 h", 240],
  ["4–24 h", 1440],
  ["1–7 days", 10_080],
  ["Over 7 days", Infinity],
];

const CAPS: [string, number][] = [
  ["Under $25K", 25_000],
  ["$25K–$100K", 100_000],
  ["$100K–$1M", 1_000_000],
  ["$1M–$10M", 10_000_000],
  ["Over $10M", Infinity],
];

/** Counts per range, each up to (not including) its limit. */
function tally(edges: [string, number][], values: number[]): Bucket[] {
  const out = edges.map(([label]) => ({ label, count: 0 }));
  for (const value of values) out[edges.findIndex(([, limit]) => value < limit)].count += 1;
  return out;
}

const numbers = (values: (number | null | undefined)[]) => values.filter((value): value is number => value != null && Number.isFinite(value));

/* ---------- open positions ---------- */

export type OpenBook = {
  value: number;
  /** Shares of the listed value, 0–1. */
  top1: number;
  top3: number;
  up: number;
  down: number;
  dead: number;
  best: ProfilePosition | null;
  worst: ProfilePosition | null;
  returns: Bucket[];
  ages: Bucket[];
};

export function openBook(rows: ProfilePosition[], now: number): OpenBook | null {
  if (rows.length < 2) return null;
  const values = rows.map((row) => row.value).sort((a, b) => b - a);
  const value = sum(values);
  if (value <= 0) return null;
  const rated = rows.filter((row) => row.ret != null).sort((a, b) => (b.ret ?? 0) - (a.ret ?? 0));
  const ages = numbers(rows.map((row) => row.openedAt)).map((time) => Math.max(0, now - time) / 60_000);
  return {
    value,
    top1: values[0] / value,
    top3: sum(values.slice(0, 3)) / value,
    up: rated.filter((row) => (row.ret ?? 0) > 0).length,
    down: rated.filter((row) => (row.ret ?? 0) < 0).length,
    dead: rows.filter((row) => row.dead).length,
    best: rated[0] ?? null,
    worst: rated.length > 1 ? rated[rated.length - 1] : null,
    returns: rated.length ? tally(RETURNS, rated.map((row) => row.ret ?? 0)) : [],
    ages: ages.length ? tally(HOLDS, ages) : [],
  };
}

/* ---------- closed positions ---------- */

export type ClosedBook = {
  count: number;
  wins: number;
  avgWin: number | null;
  avgLoss: number | null;
  profitFactor: number | null;
  /** Average result of one closed position. */
  expectancy: number;
  avgSize: number | null;
  /** Share of all winnings from the best 3. */
  top3Share: number | null;
  winHold: number | null;
  lossHold: number | null;
  returns: Bucket[];
  holds: ResultBucket[];
};

/** Only for a complete list: a "best 100" list would show winners only. */
export function closedBook(rows: ProfilePosition[]): ClosedBook | null {
  const done = rows.filter((row): row is ProfilePosition & { pnl: number } => row.pnl != null);
  if (done.length < 5) return null;
  const wins = done.filter((row) => row.pnl > 0);
  const losses = done.filter((row) => row.pnl < 0);
  const won = sum(wins.map((row) => row.pnl));
  const lost = -sum(losses.map((row) => row.pnl));
  const sizes = numbers(done.map((row) => row.invested)).filter((size) => size > 0);
  const timed = done.filter((row) => row.holdMin != null);
  const holdOf = (list: ProfilePosition[]) => {
    const values = numbers(list.map((row) => row.holdMin));
    return values.length ? middle(values) : null;
  };
  return {
    count: done.length,
    wins: wins.length,
    avgWin: wins.length ? won / wins.length : null,
    avgLoss: losses.length ? -lost / losses.length : null,
    profitFactor: lost > 0 ? won / lost : null,
    expectancy: (won - lost) / done.length,
    avgSize: sizes.length ? sum(sizes) / sizes.length : null,
    top3Share: won > 0 ? sum(wins.map((row) => row.pnl).sort((a, b) => b - a).slice(0, 3)) / won : null,
    winHold: holdOf(wins),
    lossHold: holdOf(losses),
    returns: tally(RETURNS, numbers(done.map((row) => row.ret))),
    holds: HOLDS.map(([label, limit], i) => {
      const from = i ? HOLDS[i - 1][1] : -Infinity;
      const group = timed.filter((row) => (row.holdMin ?? 0) >= from && (row.holdMin ?? 0) < limit);
      return { label, count: group.length, pnl: sum(group.map((row) => row.pnl)), wins: group.filter((row) => row.pnl > 0).length };
    }).filter((row) => row.count > 0),
  };
}

/* ---------- latest trades ---------- */

export type TradeFlow = {
  buys: number;
  sells: number;
  buyUsd: number;
  sellUsd: number;
  avgUsd: number;
  biggest: ProfileTrade;
  coins: number;
  /** From the oldest to the newest listed trade, ms. */
  span: number;
  caps: Bucket[];
};

export function tradeFlow(rows: ProfileTrade[]): TradeFlow | null {
  if (rows.length < 2) return null;
  const buys = rows.filter((row) => row.side === "buy");
  const sells = rows.filter((row) => row.side === "sell");
  const times = rows.map((row) => row.time);
  const caps = numbers(rows.map((row) => row.marketCap));
  return {
    buys: buys.length,
    sells: sells.length,
    buyUsd: sum(buys.map((row) => row.usd)),
    sellUsd: sum(sells.map((row) => row.usd)),
    avgUsd: sum(rows.map((row) => row.usd)) / rows.length,
    biggest: rows.reduce((top, row) => (row.usd > top.usd ? row : top)),
    coins: new Set(rows.map((row) => row.address ?? row.symbol)).size,
    span: Math.max(...times) - Math.min(...times),
    caps: caps.length ? tally(CAPS, caps) : [],
  };
}
