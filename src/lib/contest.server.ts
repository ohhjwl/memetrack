import type { Sql } from "@/lib/db";
import { publicName } from "@/lib/leaderboard-core";
import { emailIdentity } from "@/lib/referrals-core";
import {
  CONTEST_MIN_SELLS,
  CONTEST_START_CASH,
  awardPlaces,
  contestBuyRoom,
  contestSpend,
  placeLabel,
  rankContest,
  resultsToKeep,
  scoreContest,
  weekEndMs,
  weekOf,
  type Contest,
  type ContestEntry,
  type ContestWeek,
  type FameRow,
  type MySeason,
  type Scored,
  type SeasonPrize,
} from "@/lib/contest-core";
import {
  hallOfFame,
  scheduleFor,
  seasonNumber,
  trophiesOf,
  type PrizeRow,
} from "@/lib/season-core";

/**
 * Weekly contests, server side. Every fill the leaderboard ledger accepts is
 * mirrored into the current week's contest book at the same server price.
 * Finished weeks are settled once: standings are saved as history and the
 * top eligible traders get plan days through the referral reward path.
 */

const BOARD_TTL_MS = 60_000;
const HISTORY_WEEKS = 8;

type Cache = {
  boards: Map<string, { at: number; entries: ContestEntry[]; marks: Map<string, number> }>;
  settledThrough: string;
  prizes?: { at: number; rows: PrizeRow[] };
};
const globalRef = globalThis as typeof globalThis & { __contestCache__?: Cache };
const cache: Cache = (globalRef.__contestCache__ ??= { boards: new Map(), settledThrough: "" });
const PRIZES_TTL_MS = 60_000;

/** Every stored prize schedule row. Cached a minute; `forgetSeasonPrizes` clears it after an edit. */
export async function loadPrizeRows(sql: Sql): Promise<PrizeRow[]> {
  const now = Date.now();
  if (cache.prizes && now - cache.prizes.at < PRIZES_TTL_MS) return cache.prizes.rows;
  let rows: PrizeRow[] = [];
  try {
    const raw = await sql<{ from_week: string; place: number; plan_days: number; reward: string }>`
      select from_week, place, plan_days, reward from season_prizes order by from_week, place
    `;
    rows = raw.map((row) => ({
      fromWeek: row.from_week,
      place: num(row.place),
      planDays: num(row.plan_days),
      reward: row.reward ?? "",
    }));
  } catch (err) {
    // Table missing before migration 0035 runs: fall back to the standing prizes.
    console.error("[seasons] prize schedule unavailable", err);
  }
  cache.prizes = { at: now, rows };
  return rows;
}

export function forgetSeasonPrizes() {
  cache.prizes = undefined;
}

export async function prizesForWeek(sql: Sql, week: string): Promise<SeasonPrize[]> {
  return scheduleFor(week, await loadPrizeRows(sql));
}

function num(value: unknown) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function ms(value: unknown) {
  if (value instanceof Date) return value.getTime();
  const t = Date.parse(String(value ?? ""));
  return Number.isFinite(t) ? t : 0;
}

export function forgetContestBoards() {
  cache.boards.clear();
}

export type ContestFill =
  | { side: "buy"; tokenId: string; price: number; usd: number; liquidity?: number }
  | { side: "sell"; tokenId: string; price: number; fraction: number };

/**
 * Mirror one accepted ledger fill into this week's contest book. Buys are
 * capped at the contest cash left. Sells of positions bought before the week
 * started are ignored, so old winners can't be cashed in for the contest.
 */
export async function recordContestFill(
  sql: Sql,
  userId: string,
  fill: ContestFill,
  now = Date.now(),
) {
  if (!(fill.price > 0)) return;
  const week = weekOf(now);
  await sql`
    insert into contest_accounts (week, user_id, cash) values (${week}, ${userId}, ${CONTEST_START_CASH})
    on conflict (week, user_id) do nothing
  `;
  if (fill.side === "buy") {
    const [rows, held] = await Promise.all([
      sql<{
        cash: number;
      }>`select cash from contest_accounts where week = ${week} and user_id = ${userId}`,
      sql<{
        cost: number;
      }>`select cost from contest_positions where week = ${week} and user_id = ${userId} and token_id = ${fill.tokenId}`,
    ]);
    const room = contestBuyRoom(num(fill.liquidity), num(held[0]?.cost));
    const spend = contestSpend(fill.usd, num(rows[0]?.cash), room);
    if (!spend) return;
    const debited = await sql<{ cash: number }>`
      update contest_accounts set cash = cash - ${spend}, trades = trades + 1, updated_at = now()
      where week = ${week} and user_id = ${userId} and cash >= ${spend - 0.001}
      returning cash
    `;
    if (!debited.length) return;
    const qty = spend / fill.price;
    await sql`
      insert into contest_positions (week, user_id, token_id, qty, cost, last_price)
      values (${week}, ${userId}, ${fill.tokenId}, ${qty}, ${spend}, ${fill.price})
      on conflict (week, user_id, token_id) do update
        set qty = contest_positions.qty + excluded.qty,
            cost = contest_positions.cost + excluded.cost,
            last_price = excluded.last_price
    `;
    forgetContestBoards();
    return;
  }

  const part = fill.fraction >= 0.999 ? 1 : fill.fraction;
  if (!(part > 0)) return;
  // Take the sold part in one statement so two sells arriving together can't both be paid.
  let qty = 0;
  let cost = 0;
  if (part === 1) {
    const taken = await sql<{ qty: number; cost: number }>`
      delete from contest_positions where week = ${week} and user_id = ${userId} and token_id = ${fill.tokenId} and qty > 0
      returning qty, cost
    `;
    qty = num(taken[0]?.qty);
    cost = num(taken[0]?.cost);
  } else {
    const left = await sql<{ qty: number; cost: number }>`
      update contest_positions set qty = qty * ${1 - part}, cost = cost * ${1 - part}, last_price = ${fill.price}
      where week = ${week} and user_id = ${userId} and token_id = ${fill.tokenId} and qty > 0
      returning qty, cost
    `;
    if (left[0]) {
      qty = (num(left[0].qty) / (1 - part)) * part;
      cost = (num(left[0].cost) / (1 - part)) * part;
    }
  }
  // Nothing held this week (bought before it started): ignored.
  if (!(qty > 0)) return;
  const proceeds = qty * fill.price;
  const pnl = proceeds - cost;
  await sql`
    update contest_accounts
    set cash = cash + ${proceeds}, trades = trades + 1, sells = sells + 1,
        wins = wins + ${pnl > 0 ? 1 : 0}, realized = realized + ${pnl}, updated_at = now()
    where week = ${week} and user_id = ${userId}
  `;
  forgetContestBoards();
}

async function loadEntries(sql: Sql, week: string): Promise<ContestEntry[]> {
  const rows = await sql<{
    user_id: string;
    tid: string;
    cash: number;
    trades: number;
    sells: number;
    wins: number;
    display_name: string | null;
    hidden: boolean | null;
    email: string | null;
    created_at: unknown;
  }>`
    select c.user_id, left(md5(c.user_id), 12) as tid, c.cash, c.trades, c.sells, c.wins,
      p.display_name, p.leaderboard_hidden as hidden, u.email, u."createdAt" as created_at
    from contest_accounts c
    join profiles p on p.user_id = c.user_id and p.banned = false
    left join "user" u on u.id = c.user_id
    where c.week = ${week} and c.trades > 0
  `;
  if (!rows.length) return [];
  const positions = await sql<{
    user_id: string;
    token_id: string;
    qty: number;
    last_price: number;
  }>`
    select user_id, token_id, qty, last_price from contest_positions where week = ${week} and qty > 0
  `;
  const byUser = new Map<string, ContestEntry["positions"]>();
  for (const row of positions) {
    const list = byUser.get(row.user_id) ?? [];
    list.push({ tokenId: row.token_id, qty: num(row.qty), lastPrice: num(row.last_price) });
    byUser.set(row.user_id, list);
  }
  return rows.map((row) => ({
    userId: row.user_id,
    id: row.tid,
    name: publicName(row.display_name, row.tid),
    hidden: row.hidden === true,
    identity: row.email ? emailIdentity(row.email) : "",
    createdAt: ms(row.created_at),
    cash: num(row.cash),
    positions: byUser.get(row.user_id) ?? [],
    trades: num(row.trades),
    sells: num(row.sells),
    wins: num(row.wins),
  }));
}

async function marksFor(entries: ContestEntry[]) {
  const ids = entries.flatMap((entry) => entry.positions.map((position) => position.tokenId));
  if (!ids.length) return new Map<string, number>();
  const { livePrices } = await import("@/lib/paper-ledger.server");
  return livePrices(ids);
}

export async function scoredWeek(
  sql: Sql,
  week: string,
  fresh = false,
): Promise<{ scored: Scored[]; at: number }> {
  const now = Date.now();
  let entry = fresh ? undefined : cache.boards.get(week);
  if (!entry || now - entry.at > BOARD_TTL_MS) {
    const entries = await loadEntries(sql, week);
    entry = { at: now, entries, marks: await marksFor(entries) };
    cache.boards.set(week, entry);
    if (cache.boards.size > 4) cache.boards.delete(cache.boards.keys().next().value as string);
  }
  const marks = entry.marks;
  return {
    scored: scoreContest(entry.entries, (tokenId) => marks.get(tokenId) ?? 0),
    at: entry.at,
  };
}

export type SettleReport = { settled: string[]; prizes: number };

/**
 * Settle every finished week that hasn't been settled yet. Safe to call from
 * many places at once: the contest_weeks insert lets only one caller hand out
 * prizes for a week. Open positions are marked at the time of settlement,
 * which is within a minute or two of the week's end when the scheduler runs.
 */
export async function settleDueContests(sql: Sql, now = Date.now()): Promise<SettleReport> {
  const report: SettleReport = { settled: [], prizes: 0 };
  const current = weekOf(now);
  if (cache.settledThrough === current) return report;
  const due = await sql<{ week: string }>`
    select distinct c.week from contest_accounts c
    left join contest_weeks w on w.week = c.week
    where c.week < ${current} and w.week is null
    order by c.week
    limit 8
  `;
  for (const { week } of due) {
    const { scored } = await scoredWeek(sql, week, true);
    const end = weekEndMs(week);
    const claimed = await sql<{ week: string }>`
      insert into contest_weeks (week, entrants) values (${week}, ${scored.length})
      on conflict (week) do nothing returning week
    `;
    if (!claimed.length) continue;
    const schedule = await prizesForWeek(sql, week);
    const places = awardPlaces(scored, end, schedule.length);
    const prizes = new Map<string, number>();
    for (const [userId, place] of places) prizes.set(userId, schedule[place - 1]?.planDays ?? 0);
    for (const item of resultsToKeep(scored, prizes, places)) {
      const reward = item.place ? (schedule[item.place - 1]?.reward ?? "") : "";
      await sql`
        insert into contest_results (week, user_id, rank, pnl, return_pct, trades, sells, wins, prize_days, place, reward, reward_status)
        values (${week}, ${item.row.entry.userId}, ${item.rank}, ${item.row.pnl}, ${item.row.returnPct},
          ${item.row.entry.trades}, ${item.row.entry.sells}, ${item.row.entry.wins}, ${item.prize}, ${item.place},
          ${reward}, ${reward ? "owed" : ""})
        on conflict (week, user_id) do nothing
      `;
    }
    report.settled.push(week);
    report.prizes += await payPrizes(sql, week);
  }
  // Retry prizes a crash may have left unpaid.
  const unpaid = await sql<{ week: string }>`
    select distinct week from contest_results where prize_days > 0 and applied_as = '' and week < ${current}
  `;
  for (const { week } of unpaid) report.prizes += await payPrizes(sql, week);
  // Contest positions of settled weeks are no longer needed.
  if (report.settled.length) {
    await sql`delete from contest_positions where week < ${current} and week in (select week from contest_weeks)`;
  }
  cache.settledThrough = current;
  return report;
}

async function payPrizes(sql: Sql, week: string) {
  const { grantPlanDays } = await import("@/lib/referrals.server");
  const winners = await sql<{ user_id: string; prize_days: number; place: number }>`
    select user_id, prize_days, place from contest_results where week = ${week} and prize_days > 0 and applied_as = ''
  `;
  let paid = 0;
  for (const winner of winners) {
    // Claim the prize first so a second settler can't pay it twice.
    const claim = await sql<{ user_id: string }>`
      update contest_results set applied_as = 'pending'
      where week = ${week} and user_id = ${winner.user_id} and applied_as = ''
      returning user_id
    `;
    if (!claim.length) continue;
    const place = num(winner.place);
    try {
      const applied = await grantPlanDays(
        sql,
        winner.user_id,
        num(winner.prize_days),
        `Season ${seasonNumber(week) || "?"} (weekly contest): ${placeLabel(place || 1)} place, week of ${week}`,
      );
      await sql`update contest_results set applied_as = ${applied.appliedAs} where week = ${week} and user_id = ${winner.user_id}`;
      paid += 1;
    } catch (err) {
      console.error("[contest] prize failed", week, err);
      await sql`update contest_results set applied_as = '' where week = ${week} and user_id = ${winner.user_id} and applied_as = 'pending'`;
    }
  }
  return paid;
}

export async function loadHistory(
  sql: Sql,
  viewerId: string | null,
  limit = HISTORY_WEEKS,
): Promise<ContestWeek[]> {
  const weeks = await sql<{ week: string; entrants: number }>`
    select week, entrants from contest_weeks order by week desc limit ${limit}
  `;
  if (!weeks.length) return [];
  const keys = weeks.map((row) => row.week);
  const winners = await sql<{
    week: string;
    user_id: string;
    tid: string;
    pnl: number;
    return_pct: number;
    prize_days: number;
    place: number;
    reward: string;
    display_name: string | null;
    hidden: boolean | null;
    banned: boolean | null;
  }>`
    select r.week, r.user_id, left(md5(r.user_id), 12) as tid, r.pnl, r.return_pct, r.prize_days, r.place, r.reward,
      p.display_name, p.leaderboard_hidden as hidden, p.banned
    from contest_results r
    left join profiles p on p.user_id = r.user_id
    where r.week = any(${keys}) and r.place > 0
    order by r.week desc, r.place asc
  `;
  return weeks.map((row) => {
    const list = winners.filter((winner) => winner.week === row.week);
    return {
      week: row.week,
      season: seasonNumber(row.week),
      entrants: num(row.entrants),
      winners: list.map((winner, index) => {
        // Someone who has since hidden themselves (or was banned) stays private in history.
        const shown = !winner.hidden && !winner.banned;
        return {
          place: num(winner.place) || index + 1,
          id: shown ? winner.tid : "",
          name: shown ? publicName(winner.display_name, winner.tid) : "Private trader",
          pnl: num(winner.pnl),
          returnPct: num(winner.return_pct),
          prize: num(winner.prize_days),
          reward: winner.reward ?? "",
          me: winner.user_id === viewerId,
        };
      }),
    };
  });
}

export async function buildContest(sql: Sql, viewerId: string | null): Promise<Contest> {
  try {
    await settleDueContests(sql);
  } catch (err) {
    console.error("[contest] settle failed", err);
  }
  const week = weekOf(Date.now());
  const endsAt = weekEndMs(week);
  const { scored, at } = await scoredWeek(sql, week);
  const prizes = await prizesForWeek(sql, week);
  const board = rankContest(scored, endsAt, viewerId, 50, prizes);
  const history = await loadHistory(sql, viewerId);

  let myLastWin: Contest["myLastWin"] = null;
  if (viewerId) {
    const last = history[0];
    const mine = last?.winners.find((winner) => winner.me);
    if (last && mine) {
      const rows = await sql<{ applied_as: string; reward_status: string }>`
        select applied_as, reward_status from contest_results where week = ${last.week} and user_id = ${viewerId}
      `;
      myLastWin = {
        week: last.week,
        place: mine.place,
        prize: mine.prize,
        reward: mine.reward,
        rewardStatus: rows[0]?.reward_status ?? "",
        appliedAs: rows[0]?.applied_as ?? "",
      };
    }
  }
  const mySeasons = viewerId ? await loadMySeasons(sql, viewerId) : [];
  const trophies = viewerId ? trophiesOf(mySeasons) : null;
  const fame = await loadHallOfFame(sql, viewerId);

  return {
    week,
    season: seasonNumber(week),
    endsAt,
    prizes,
    minSells: CONTEST_MIN_SELLS,
    rows: board.rows,
    mine: board.mine,
    entrants: board.entrants,
    history,
    myLastWin,
    mySeasons,
    trophies,
    hallOfFame: fame,
    updatedAt: at,
  };
}

/** The viewer's own finished seasons, newest first (up to 26). */
export async function loadMySeasons(sql: Sql, userId: string, limit = 26): Promise<MySeason[]> {
  const rows = await sql<{
    week: string;
    rank: number;
    entrants: number;
    pnl: number;
    return_pct: number;
    sells: number;
    place: number;
  }>`
    select r.week, r.rank, w.entrants, r.pnl, r.return_pct, r.sells, r.place
    from contest_results r join contest_weeks w on w.week = r.week
    where r.user_id = ${userId}
    order by r.week desc limit ${limit}
  `;
  return rows.map((row) => ({
    week: row.week,
    season: seasonNumber(row.week),
    rank: num(row.rank),
    entrants: num(row.entrants),
    pnl: num(row.pnl),
    returnPct: num(row.return_pct),
    sells: num(row.sells),
    place: num(row.place),
  }));
}

/** Podium counts for one user across every finished season. */
export async function loadTrophies(sql: Sql, userId: string) {
  const rows = await sql<{ week: string; rank: number; place: number }>`
    select week, rank, place from contest_results where user_id = ${userId}
  `;
  return trophiesOf(
    rows.map((row) => ({ week: row.week, rank: num(row.rank), place: num(row.place) })),
  );
}

/** Hall of fame across every finished season. Hidden or banned traders are left out. */
export async function loadHallOfFame(
  sql: Sql,
  viewerId: string | null,
  limit = 10,
): Promise<FameRow[]> {
  const rows = await sql<{
    week: string;
    user_id: string;
    tid: string;
    place: number;
    pnl: number;
    display_name: string | null;
  }>`
    select r.week, r.user_id, left(md5(r.user_id), 12) as tid, r.place, r.pnl, p.display_name
    from contest_results r
    join profiles p on p.user_id = r.user_id and p.banned = false and coalesce(p.leaderboard_hidden, false) = false
    where r.place between 1 and 3
  `;
  return hallOfFame(
    rows.map((row) => ({
      id: row.tid,
      name: publicName(row.display_name, row.tid),
      userId: row.user_id,
      place: num(row.place),
      pnl: num(row.pnl),
      week: row.week,
    })),
    viewerId,
    limit,
  );
}
