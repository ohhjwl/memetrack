/**
 * Side by side comparison and trading habits for MemeTrack profiles, worked out from the public
 * trader card (paper trades, priced by the server). Pure, tested.
 */
import type { CardTrade, TraderCard } from "@/lib/leaderboard-core";

export type CompareRow = { label: string; a: number | null; b: number | null; unit: "usd" | "pct" | "count" | "ratio"; /** Which side is ahead. Null: a tie, or nothing to rank. */ ahead: "a" | "b" | null };

type Side = Pick<TraderCard, "pnl" | "returnPct" | "equity" | "winRate" | "sells" | "trades" | "bestTrade" | "worstTrade" | "volume" | "stats" | "followers" | "open" | "coins">;

export function compareCards(a: Side, b: Side): CompareRow[] {
  const closed = (card: Side, value: number | null | undefined) => (card.sells > 0 ? (value ?? null) : null);
  const row = (label: string, unit: CompareRow["unit"], pick: (card: Side) => number | null | undefined, ranked = true): CompareRow => {
    const x = pick(a) ?? null;
    const y = pick(b) ?? null;
    return { label, unit, a: x, b: y, ahead: !ranked || x === null || y === null || x === y ? null : x > y ? "a" : "b" };
  };
  return [
    row("All-time P&L", "usd", (card) => card.pnl),
    row("Return", "pct", (card) => card.returnPct),
    row("Equity", "usd", (card) => card.equity),
    row("Win rate", "pct", (card) => card.winRate),
    row("Profit factor", "ratio", (card) => closed(card, card.stats?.profitFactor)),
    row("Average return", "pct", (card) => closed(card, card.stats?.avgReturnPct)),
    row("Best trade", "usd", (card) => closed(card, card.bestTrade)),
    row("Worst trade", "usd", (card) => closed(card, card.worstTrade)),
    row("Best win streak", "count", (card) => card.stats?.bestStreak),
    // More trades or a bigger book isn't better or worse, so nobody is ahead on these.
    row("Trades", "count", (card) => card.trades, false),
    row("Coins traded", "count", (card) => card.coins?.length ?? 0, false),
    row("Open positions", "count", (card) => card.open.length, false),
    row("Volume", "usd", (card) => card.volume ?? 0, false),
  ];
}

/** Coins both traded, biggest combined result first. */
export function sharedCoins(a: Pick<TraderCard, "coins">, b: Pick<TraderCard, "coins">) {
  const theirs = new Map((b.coins ?? []).map((coin) => [`${coin.chain}:${coin.address}`, coin]));
  return (a.coins ?? [])
    .flatMap((coin) => {
      const other = theirs.get(`${coin.chain}:${coin.address}`);
      return other ? [{ symbol: coin.symbol, chain: coin.chain, address: coin.address, a: coin.realized, b: other.realized }] : [];
    })
    .sort((x, y) => Math.abs(y.a) + Math.abs(y.b) - Math.abs(x.a) - Math.abs(x.b));
}

export function runningTotal(days: number[]): number[] {
  let total = 0;
  return days.map((day) => (total += day));
}

export type HourBlock = { label: string; from: number; trades: number };
export type Habits = {
  trades: number;
  from: number;
  to: number;
  buys: number;
  avgBuy: number | null;
  biggestBuy: number | null;
  perDay: number;
  /** Eight 3-hour blocks in the viewer's time zone. */
  hours: HourBlock[];
  /** Middle time between a buy and the sell that used it up, minutes. Null under 3 matched sells. */
  hold: number | null;
  matched: number;
};

/** What the loaded trades say about how someone trades. Null under 3 trades: too little to call a habit. */
export function tradingHabits(trades: CardTrade[], hourOf: (time: number) => number = (time) => new Date(time).getHours()): Habits | null {
  if (trades.length < 3) return null;
  const rows = [...trades].sort((x, y) => x.time - y.time);
  const buys = rows.filter((trade) => trade.side === "buy");
  const hours: HourBlock[] = Array.from({ length: 8 }, (_, i) => ({ label: `${String(i * 3).padStart(2, "0")}:00`, from: i * 3, trades: 0 }));
  const open = new Map<string, number>();
  const holds: number[] = [];
  for (const trade of rows) {
    hours[Math.floor(hourOf(trade.time) / 3)].trades += 1;
    const id = `${trade.chain}:${trade.address}`;
    if (trade.side === "buy") {
      if (!open.has(id)) open.set(id, trade.time);
    } else if (open.has(id)) {
      holds.push((trade.time - open.get(id)!) / 60_000);
      open.delete(id);
    }
  }
  holds.sort((x, y) => x - y);
  const from = rows[0].time;
  const to = rows[rows.length - 1].time;
  return {
    trades: rows.length,
    from,
    to,
    buys: buys.length,
    avgBuy: buys.length ? buys.reduce((sum, trade) => sum + trade.usd, 0) / buys.length : null,
    biggestBuy: buys.length ? Math.max(...buys.map((trade) => trade.usd)) : null,
    perDay: rows.length / Math.max(1, (to - from) / 86_400_000),
    hours,
    hold: holds.length >= 3 ? holds[Math.floor(holds.length / 2)] : null,
    matched: holds.length,
  };
}
