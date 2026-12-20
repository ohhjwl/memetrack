import type { Sql } from "@/lib/db";
import { publicName } from "@/lib/leaderboard-core";
import { rankContest, weekEndMs, weekOf, type ContestWeek, type FameRow, type SeasonPrize } from "@/lib/contest-core";
import {
  cleanPrizes,
  cleanTx,
  seasonNumber,
  type RewardStatus,
} from "@/lib/season-core";
import { emptySeasonCard, type SeasonCard } from "@/lib/season-card-core";
import {
  forgetSeasonPrizes,
  loadHallOfFame,
  loadHistory,
  prizesForWeek,
  scoredWeek,
  settleDueContests,
} from "@/lib/contest.server";

/**
 * Public leaderboard seasons (no sign-in): the live season, every finished
 * season's final standings, and the hall of fame. Hidden or banned traders are
 * never named; in finished standings they show as "Private trader".
 */

export type SeasonRow = {
  rank: number;
  /** Public board id, "" for a private trader. */
  id: string;
  name: string;
  pnl: number;
  returnPct: number;
  trades: number;
  winRate: number | null;
  /** Prize place, 0 = none. */
  place: number;
  prize: number;
  reward: string;
};

export type SeasonsOverview = {
  current: { week: string; season: number; endsAt: number; entrants: number; prizes: SeasonPrize[]; rows: SeasonRow[] };
  past: ContestWeek[];
  hallOfFame: FameRow[];
};

export type SeasonDetail = {
  week: string;
  season: number;
  state: "live" | "final" | "none";
  endsAt: number;
  entrants: number;
  prizes: SeasonPrize[];
  rows: SeasonRow[];
  /** Newest finished season and the live one, for prev/next links. */
  latest: number;
};

function num(value: unknown) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

async function settleQuietly(sql: Sql) {
  try {
    await settleDueContests(sql);
  } catch (err) {
    console.error("[seasons] settle failed", err);
  }
}

async function liveRows(sql: Sql, week: string, limit: number) {
  const { scored } = await scoredWeek(sql, week);
  const prizes = await prizesForWeek(sql, week);
  const board = rankContest(scored, weekEndMs(week), null, limit, prizes);
  const rows: SeasonRow[] = board.rows.map((row) => ({
    rank: row.rank,
    id: row.id,
    name: row.name,
    pnl: row.pnl,
    returnPct: row.returnPct,
    trades: row.trades,
    winRate: row.winRate,
    place: row.place,
    prize: row.prize,
    reward: row.reward,
  }));
  return { rows, entrants: board.entrants, prizes };
}

export async function buildSeasonsOverview(sql: Sql): Promise<SeasonsOverview> {
  await settleQuietly(sql);
  const week = weekOf(Date.now());
  const live = await liveRows(sql, week, 25);
  const [past, fame] = await Promise.all([loadHistory(sql, null, 12), loadHallOfFame(sql, null, 10)]);
  return {
    current: { week, season: seasonNumber(week), endsAt: weekEndMs(week), entrants: live.entrants, prizes: live.prizes, rows: live.rows },
    past,
    hallOfFame: fame,
  };
}

export async function buildSeasonDetail(sql: Sql, week: string): Promise<SeasonDetail> {
  await settleQuietly(sql);
  const current = weekOf(Date.now());
  const latest = seasonNumber(current);
  const base = { week, season: seasonNumber(week), endsAt: week ? weekEndMs(week) : 0, latest };
  if (!week || week > current) return { ...base, state: "none", entrants: 0, prizes: [], rows: [] };
  if (week === current) {
    const live = await liveRows(sql, week, 100);
    return { ...base, state: "live", entrants: live.entrants, prizes: live.prizes, rows: live.rows };
  }
  const header = await sql<{ entrants: number }>`select entrants from contest_weeks where week = ${week}`;
  if (!header.length) return { ...base, state: "none", entrants: 0, prizes: [], rows: [] };
  const rows = await sql<{
    tid: string;
    rank: number;
    pnl: number;
    return_pct: number;
    trades: number;
    sells: number;
    wins: number;
    place: number;
    prize_days: number;
    reward: string;
    display_name: string | null;
    hidden: boolean | null;
    banned: boolean | null;
  }>`
    select left(md5(r.user_id), 12) as tid, r.rank, r.pnl, r.return_pct, r.trades, r.sells, r.wins, r.place, r.prize_days, r.reward,
      p.display_name, p.leaderboard_hidden as hidden, p.banned
    from contest_results r
    left join profiles p on p.user_id = r.user_id
    where r.week = ${week}
    order by r.rank asc
    limit 100
  `;
  const list: SeasonRow[] = rows.map((row) => {
    const shown = !row.hidden && !row.banned;
    const sells = num(row.sells);
    return {
      rank: num(row.rank),
      id: shown ? row.tid : "",
      name: shown ? publicName(row.display_name, row.tid) : "Private trader",
      pnl: num(row.pnl),
      returnPct: num(row.return_pct),
      trades: num(row.trades),
      winRate: sells > 0 ? Math.round((num(row.wins) / sells) * 100) : null,
      place: num(row.place),
      prize: num(row.prize_days),
      reward: row.reward ?? "",
    };
  });
  // The prizes that were actually handed out that week, by place.
  const prizes: SeasonPrize[] = list
    .filter((row) => row.place > 0)
    .sort((a, b) => a.place - b.place)
    .map((row) => ({ place: row.place, planDays: row.prize, reward: row.reward }));
  return { ...base, state: "final", entrants: num(header[0].entrants), prizes, rows: list };
}

/**
 * One trader's finished season as a card. Public lookups go by the board id and
 * never resolve a hidden or banned trader; the owner (by user id) still gets
 * their own card, flagged `hidden`, so they can download the image.
 */
export async function buildSeasonCard(sql: Sql, ref: { week: string; id?: string; userId?: string }): Promise<SeasonCard> {
  const empty = emptySeasonCard(ref.id ?? "", ref.week);
  if (!ref.week || (!ref.id && !ref.userId)) return empty;
  type CardRow = {
    tid: string;
    rank: number;
    pnl: number;
    return_pct: number;
    sells: number;
    wins: number;
    place: number;
    entrants: number | null;
    display_name: string | null;
    hidden: boolean | null;
    banned: boolean | null;
  };
  const rows = ref.userId
    ? await sql<CardRow>`
        select left(md5(r.user_id), 12) as tid, r.rank, r.pnl, r.return_pct, r.sells, r.wins, r.place, w.entrants,
          p.display_name, p.leaderboard_hidden as hidden, p.banned
        from contest_results r
        join contest_weeks w on w.week = r.week
        left join profiles p on p.user_id = r.user_id
        where r.week = ${ref.week} and r.user_id = ${ref.userId}
        limit 1
      `
    : await sql<CardRow>`
        select left(md5(r.user_id), 12) as tid, r.rank, r.pnl, r.return_pct, r.sells, r.wins, r.place, w.entrants,
          p.display_name, p.leaderboard_hidden as hidden, p.banned
        from contest_results r
        join contest_weeks w on w.week = r.week
        left join profiles p on p.user_id = r.user_id
        where r.week = ${ref.week} and left(md5(r.user_id), 12) = ${ref.id ?? ""}
        limit 1
      `;
  const row = rows[0];
  if (!row || row.banned) return empty;
  const hidden = Boolean(row.hidden);
  if (hidden && !ref.userId) return empty;
  const sells = num(row.sells);
  return {
    found: true,
    id: row.tid,
    name: publicName(row.display_name, row.tid),
    week: ref.week,
    season: seasonNumber(ref.week),
    rank: num(row.rank),
    entrants: num(row.entrants),
    pnl: num(row.pnl),
    returnPct: num(row.return_pct),
    sells,
    winRate: sells > 0 ? Math.round((num(row.wins) / sells) * 100) : null,
    place: num(row.place),
    hidden,
  };
}

/* ---------------------------------------------------------------- admin --- */

export type AwardRecord = {
  week: string;
  season: number;
  place: number;
  userId: string;
  name: string;
  email: string;
  pnl: number;
  planDays: number;
  /** How the plan days landed: days / credit / none / pending / "". */
  appliedAs: string;
  reward: string;
  rewardStatus: RewardStatus;
  rewardTx: string;
  rewardAt: number;
  /** First saved wallet of the winner, to send a hand-paid reward to. */
  wallet: string;
};

export type SeasonAdmin = {
  week: string;
  season: number;
  thisWeek: SeasonPrize[];
  nextWeek: SeasonPrize[];
  awards: AwardRecord[];
};

export async function buildSeasonAdmin(sql: Sql): Promise<SeasonAdmin> {
  await settleQuietly(sql);
  const week = weekOf(Date.now());
  const next = weekOf(weekEndMs(week) + 3_600_000);
  const [thisWeek, nextWeek] = await Promise.all([prizesForWeek(sql, week), prizesForWeek(sql, next)]);
  const rows = await sql<{
    week: string;
    place: number;
    user_id: string;
    pnl: number;
    prize_days: number;
    applied_as: string;
    reward: string;
    reward_status: string;
    reward_tx: string;
    reward_at: unknown;
    display_name: string | null;
    email: string | null;
    wallet: string | null;
  }>`
    select r.week, r.place, r.user_id, r.pnl, r.prize_days, r.applied_as, r.reward, r.reward_status, r.reward_tx, r.reward_at,
      p.display_name, u.email,
      (select w.address from saved_wallets w where w.user_id = r.user_id order by w.position limit 1) as wallet
    from contest_results r
    left join profiles p on p.user_id = r.user_id
    left join "user" u on u.id = r.user_id
    where r.place > 0
    order by (r.reward_status = 'owed') desc, r.week desc, r.place asc
    limit 60
  `;
  return {
    week,
    season: seasonNumber(week),
    thisWeek,
    nextWeek,
    awards: rows.map((row) => ({
      week: row.week,
      season: seasonNumber(row.week),
      place: num(row.place),
      userId: row.user_id,
      name: publicName(row.display_name, row.user_id.slice(0, 12)),
      email: row.email ?? "",
      pnl: num(row.pnl),
      planDays: num(row.prize_days),
      appliedAs: row.applied_as ?? "",
      reward: row.reward ?? "",
      rewardStatus: (["owed", "sent", "void"].includes(row.reward_status) ? row.reward_status : "") as RewardStatus,
      rewardTx: row.reward_tx ?? "",
      rewardAt: row.reward_at ? Date.parse(String(row.reward_at instanceof Date ? row.reward_at.toISOString() : row.reward_at)) || 0 : 0,
      wallet: row.wallet ?? "",
    })),
  };
}

/**
 * Save prize places from this week or next week on. Saving for this week
 * also drops any schedule queued for later weeks, so what the admin sees is
 * what runs. An empty list means "no prizes" (stored as a place-0 marker).
 */
export async function saveSeasonPrizes(sql: Sql, input: unknown, from: "this" | "next") {
  const prizes = cleanPrizes(input);
  const week = weekOf(Date.now());
  const fromWeek = from === "next" ? weekOf(weekEndMs(week) + 3_600_000) : week;
  await sql`delete from season_prizes where from_week >= ${fromWeek}`;
  if (!prizes.length) {
    await sql`insert into season_prizes (from_week, place, plan_days, reward) values (${fromWeek}, 0, 0, '')`;
  }
  for (const prize of prizes) {
    await sql`
      insert into season_prizes (from_week, place, plan_days, reward)
      values (${fromWeek}, ${prize.place}, ${prize.planDays}, ${prize.reward})
    `;
  }
  forgetSeasonPrizes();
  return { fromWeek, prizes };
}

export async function setRewardStatus(sql: Sql, week: string, userId: string, status: Exclude<RewardStatus, "">, tx: unknown) {
  const signature = status === "sent" ? cleanTx(tx) : "";
  const rows = await sql<{ week: string }>`
    update contest_results
    set reward_status = ${status}, reward_tx = ${signature}, reward_at = ${status === "owed" ? null : new Date().toISOString()}
    where week = ${week} and user_id = ${userId} and place > 0 and reward <> ''
    returning week
  `;
  return rows.length > 0;
}
