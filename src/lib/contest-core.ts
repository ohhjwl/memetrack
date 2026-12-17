/**
 * Weekly paper-trading contest rules. Pure functions only, so the browser, the
 * server and `node --experimental-strip-types --test` can all use them.
 */

export const CONTEST_START_CASH = 10_000;
/** Plan days for 1st, 2nd and 3rd place. */
export const CONTEST_PRIZES = [14, 7, 3] as const;
/** Closed trades needed in the week to win a prize. */
export const CONTEST_MIN_SELLS = 3;
/** The account must be this old when the week ends to win a prize. Stops throwaway accounts. */
export const CONTEST_MIN_ACCOUNT_DAYS = 3;
/**
 * Standings kept for each finished week (prize winners are always kept). Big
 * enough that nearly every entrant keeps a season record of their own.
 */
export const CONTEST_RESULTS_KEPT = 500;
/** Most prize places a season can have. */
export const MAX_PRIZE_PLACES = 5;

/**
 * One prize place for a season: plan days the server adds by itself, plus an
 * optional reward the admin hands out by hand (for example "0.5 SOL").
 */
export type SeasonPrize = { place: number; planDays: number; reward: string };

/** The standing prizes when the admin hasn't set any: 14 / 7 / 3 plan days. */
export const DEFAULT_SEASON_PRIZES: SeasonPrize[] = CONTEST_PRIZES.map((planDays, index) => ({
  place: index + 1,
  planDays,
  reward: "",
}));
/** Smallest contest buy. Matches the leaderboard ledger. */
export const CONTEST_MIN_BUY = 5;

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

function num(value: unknown) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** Monday 00:00 UTC of the week holding `time`, as YYYY-MM-DD. */
export function weekOf(time: number) {
  const day = Math.floor(time / DAY_MS);
  // 1970-01-01 was a Thursday; shift so Monday is 0.
  const monday = day - ((day + 3) % 7);
  return new Date(monday * DAY_MS).toISOString().slice(0, 10);
}

export function isWeekKey(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && weekOf(Date.parse(`${value}T00:00:00Z`)) === value;
}

export function weekStartMs(week: string) {
  return Date.parse(`${week}T00:00:00Z`);
}

export function weekEndMs(week: string) {
  return weekStartMs(week) + WEEK_MS;
}

export function previousWeek(week: string) {
  return weekOf(weekStartMs(week) - DAY_MS);
}

/** "Dec 1 – Dec 7" for a week key. */
export function weekLabel(week: string) {
  const start = new Date(weekStartMs(week));
  const end = new Date(weekEndMs(week) - DAY_MS);
  const fmt = (date: Date) => date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return `${fmt(start)} – ${fmt(end)}`;
}

/** Plan days for a 1-based prize place, 0 past the last prize. */
export function prizeFor(place: number) {
  return CONTEST_PRIZES[place - 1] ?? 0;
}

/**
 * One coin's contest position may cost at most this share of its pool liquidity, so nobody "buys"
 * $10,000 of a coin with $2,000 in its pool at the quoted price (a fill no real trade could get).
 */
export const CONTEST_MAX_LIQUIDITY_SHARE = 0.05;

/**
 * Dollars a contest position in one coin can still grow by: 5% of the pool's liquidity minus what
 * is already in it. Unknown liquidity (0) means no cap, so a data hiccup never blocks a buy.
 */
export function contestBuyRoom(liquidityUsd: number, heldCost: number): number {
  const liq = num(liquidityUsd);
  if (!(liq > 0)) return Number.POSITIVE_INFINITY;
  return Math.max(0, liq * CONTEST_MAX_LIQUIDITY_SHARE - Math.max(0, num(heldCost)));
}

/**
 * How much of a buy the contest book takes. The contest book can be smaller
 * than the main paper book (it starts over each week), so a buy is capped at
 * the contest cash left, and at `room` (see contestBuyRoom). Returns 0 when it's too small to count.
 */
export function contestSpend(requested: number, cash: number, room = Number.POSITIVE_INFINITY) {
  const spend = Math.min(num(requested), num(cash), room >= 0 ? room : 0);
  return spend >= CONTEST_MIN_BUY ? Math.round(spend * 100) / 100 : 0;
}

export type ContestEntry = {
  userId: string;
  /** Opaque public id, the same one the leaderboard uses. */
  id: string;
  name: string;
  hidden: boolean;
  /** Who the account belongs to, for one prize per person (lower-cased email with aliases folded). */
  identity: string;
  createdAt: number;
  cash: number;
  positions: { tokenId: string; qty: number; lastPrice: number }[];
  trades: number;
  sells: number;
  wins: number;
};

export type ContestRow = {
  rank: number;
  id: string;
  name: string;
  pnl: number;
  returnPct: number;
  trades: number;
  winRate: number | null;
  me: boolean;
  /** Plan days this place would win if the week ended now (0 when it wouldn't). */
  prize: number;
  /** Prize place (1-based) if the week ended now, 0 when none. */
  place: number;
  /** Hand-paid reward for that place, "" when none. */
  reward: string;
};

export type Scored = {
  entry: ContestEntry;
  pnl: number;
  returnPct: number;
  winRate: number | null;
};

export function contestEquity(entry: Pick<ContestEntry, "cash" | "positions">, mark: (tokenId: string) => number) {
  let value = 0;
  for (const position of entry.positions) {
    const px = mark(position.tokenId);
    value += position.qty * (px > 0 ? px : position.lastPrice > 0 ? position.lastPrice : 0);
  }
  return entry.cash + value;
}

/** Everyone who traded this week, best first. Open positions are marked to market. */
export function scoreContest(entries: ContestEntry[], mark: (tokenId: string) => number): Scored[] {
  return entries
    .filter((entry) => entry.trades > 0)
    .map((entry) => {
      const pnl = Math.round((contestEquity(entry, mark) - CONTEST_START_CASH) * 100) / 100;
      return {
        entry,
        pnl,
        returnPct: Math.round((pnl / CONTEST_START_CASH) * 1000) / 10,
        winRate: entry.sells > 0 ? Math.round((entry.wins / entry.sells) * 100) : null,
      };
    })
    .sort((a, b) => b.pnl - a.pnl || b.entry.sells - a.entry.sells || a.entry.id.localeCompare(b.entry.id));
}

export type Ineligible = "hidden" | "few_trades" | "no_profit" | "new_account" | "same_person";

/**
 * Why a trader can't take a prize, or null when they can. `weekEnd` is when
 * the week closes; `taken` holds the identities that already won this week.
 */
export function prizeBlock(row: Scored, weekEnd: number, taken: Set<string>): Ineligible | null {
  if (row.entry.hidden) return "hidden";
  if (row.entry.sells < CONTEST_MIN_SELLS) return "few_trades";
  if (!(row.pnl > 0)) return "no_profit";
  if (!(row.entry.createdAt > 0) || weekEnd - row.entry.createdAt < CONTEST_MIN_ACCOUNT_DAYS * DAY_MS) return "new_account";
  if (row.entry.identity && taken.has(row.entry.identity)) return "same_person";
  return null;
}

/**
 * Prize place per user id. Places go to the best eligible traders in order, so
 * a hidden or too-new account in 1st hands 1st place to the next one down.
 */
export function awardPlaces(scored: Scored[], weekEnd: number, places: number = CONTEST_PRIZES.length): Map<string, number> {
  const out = new Map<string, number>();
  const taken = new Set<string>();
  const max = Math.max(0, Math.min(MAX_PRIZE_PLACES, Math.floor(places)));
  for (const row of scored) {
    if (out.size >= max) break;
    if (prizeBlock(row, weekEnd, taken)) continue;
    out.set(row.entry.userId, out.size + 1);
    if (row.entry.identity) taken.add(row.entry.identity);
  }
  return out;
}

/** Prize plan days per user id with the standing 14 / 7 / 3 prizes. */
export function awardPrizes(scored: Scored[], weekEnd: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const [userId, place] of awardPlaces(scored, weekEnd)) out.set(userId, prizeFor(place));
  return out;
}

export type ContestMine = {
  rank: number | null;
  pnl: number;
  returnPct: number;
  trades: number;
  sells: number;
  hidden: boolean;
  /** Why they wouldn't win a prize right now, if anything. */
  block: Ineligible | null;
};

/** Public board for the live week. Hidden traders are left out of the rows but still see themselves in `mine`. */
export function rankContest(
  scored: Scored[],
  weekEnd: number,
  viewerId: string | null,
  limit = 50,
  schedule: SeasonPrize[] = DEFAULT_SEASON_PRIZES,
): { rows: ContestRow[]; mine: ContestMine | null; entrants: number } {
  const places = awardPlaces(scored, weekEnd, schedule.length);
  const prizes = new Map<string, number>();
  for (const [userId, place] of places) prizes.set(userId, schedule[place - 1]?.planDays ?? 0);
  const visible = scored.filter((row) => !row.entry.hidden);
  const rows: ContestRow[] = visible.slice(0, limit).map((row, index) => ({
    rank: index + 1,
    id: row.entry.id,
    name: row.entry.name,
    pnl: row.pnl,
    returnPct: row.returnPct,
    trades: row.entry.trades,
    winRate: row.winRate,
    me: row.entry.userId === viewerId,
    prize: prizes.get(row.entry.userId) ?? 0,
    place: places.get(row.entry.userId) ?? 0,
    reward: schedule[(places.get(row.entry.userId) ?? 0) - 1]?.reward ?? "",
  }));
  let mine: ContestMine | null = null;
  if (viewerId) {
    const own = scored.find((row) => row.entry.userId === viewerId);
    if (own) {
      const at = visible.findIndex((row) => row.entry.userId === viewerId);
      const taken = new Set<string>();
      for (const row of scored) {
        if (row === own) break;
        if (places.has(row.entry.userId) && row.entry.identity) taken.add(row.entry.identity);
      }
      mine = {
        rank: at >= 0 ? at + 1 : null,
        pnl: own.pnl,
        returnPct: own.returnPct,
        trades: own.entry.trades,
        sells: own.entry.sells,
        hidden: own.entry.hidden,
        block: prizeBlock(own, weekEnd, taken),
      };
    }
  }
  return { rows, mine, entrants: scored.length };
}

/**
 * Rows kept as history for a finished week: the top finishers and every prize
 * winner. `prizes` maps user id to plan days; `places` (optional) to prize place.
 */
export function resultsToKeep(scored: Scored[], prizes: Map<string, number>, places?: Map<string, number>) {
  return scored
    .map((row, index) => ({
      row,
      rank: index + 1,
      prize: prizes.get(row.entry.userId) ?? 0,
      place: places?.get(row.entry.userId) ?? 0,
    }))
    .filter((item) => item.rank <= CONTEST_RESULTS_KEPT || item.prize > 0 || item.place > 0);
}

export function blockMessage(block: Ineligible | null, sells: number) {
  switch (block) {
    case "hidden":
      return "You're hidden from the leaderboard, so you can't win a prize. Turn it back on in Settings.";
    case "few_trades": {
      const left = Math.max(1, CONTEST_MIN_SELLS - sells);
      return `Close ${left} more paper ${left === 1 ? "trade" : "trades"} this week to qualify for a prize.`;
    }
    case "no_profit":
      return "Prizes go to traders who finish the week up.";
    case "new_account":
      return `Accounts need to be ${CONTEST_MIN_ACCOUNT_DAYS} days old by the end of the week to win a prize.`;
    case "same_person":
      return "Another of your accounts is already in a prize place.";
    default:
      return "";
  }
}

export type ContestWinner = {
  place: number;
  id: string;
  name: string;
  pnl: number;
  returnPct: number;
  /** Plan days won. */
  prize: number;
  /** Hand-paid reward, "" when none. */
  reward: string;
  me: boolean;
};
export type ContestWeek = { week: string; season: number; entrants: number; winners: ContestWinner[] };

/** One finished season from the viewer's side. */
export type MySeason = { week: string; season: number; rank: number; entrants: number; pnl: number; returnPct: number; sells: number; place: number };

/** Podium counts for one trader across every finished season. */
export type Trophies = { gold: number; silver: number; bronze: number; podiums: number; seasons: number; bestRank: number | null };

export type FameRow = { rank: number; id: string; name: string; gold: number; silver: number; bronze: number; podiums: number; totalPnl: number; me: boolean };

export type Contest = {
  week: string;
  /** Season number of this week (Season 1 = week of Nov 30, 2026). */
  season: number;
  endsAt: number;
  /** This week's prize places. */
  prizes: SeasonPrize[];
  minSells: number;
  rows: ContestRow[];
  mine: ContestMine | null;
  entrants: number;
  /** Finished weeks, newest first. */
  history: ContestWeek[];
  /** The viewer's prize from the last finished week, if they won one. */
  myLastWin: { week: string; place: number; prize: number; reward: string; rewardStatus: string; appliedAs: string } | null;
  /** The viewer's finished seasons, newest first. */
  mySeasons: MySeason[];
  /** The viewer's podium counts. */
  trophies: Trophies | null;
  /** Most podium finishes across all seasons. */
  hallOfFame: FameRow[];
  updatedAt: number;
};

export function placeLabel(place: number) {
  return place === 1 ? "1st" : place === 2 ? "2nd" : place === 3 ? "3rd" : `${place}th`;
}

export function timeLeft(ms: number) {
  if (ms <= 0) return "ending now";
  const minutes = Math.floor(ms / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${minutes % 60}m left`;
  return `${Math.max(1, minutes)}m left`;
}
