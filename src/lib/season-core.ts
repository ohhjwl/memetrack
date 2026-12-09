/**
 * Leaderboard seasons: each weekly paper-trading contest is a numbered season.
 * Pure rules only (season numbers, prize schedules, trophies, hall of fame), so
 * the browser, the server and `node --test` share them.
 */
import {
  DEFAULT_SEASON_PRIZES,
  MAX_PRIZE_PLACES,
  isWeekKey,
  placeLabel,
  weekOf,
  weekStartMs,
  type FameRow,
  type SeasonPrize,
  type Trophies,
} from "./contest-core.ts";

export type { SeasonPrize, Trophies, FameRow } from "./contest-core.ts";

/** Season 1 is the week contests went live: Monday Nov 30, 2026. */
export const SEASON_ONE_WEEK = "2026-11-30";
/** Longest hand-paid reward text, e.g. "0.5 SOL + merch". */
export const MAX_REWARD_CHARS = 40;
/** Most plan days one place can win. */
export const MAX_PRIZE_DAYS = 90;

const WEEK_MS = 7 * 86_400_000;

/** 1-based season number of a week key; weeks before Season 1 give 0. */
export function seasonNumber(week: string) {
  if (!isWeekKey(week)) return 0;
  const n = Math.round((weekStartMs(week) - weekStartMs(SEASON_ONE_WEEK)) / WEEK_MS) + 1;
  return n >= 1 ? n : 0;
}

/** Week key of a season number (Season 1 = SEASON_ONE_WEEK). */
export function seasonWeek(season: number) {
  const n = Math.max(1, Math.floor(season));
  return weekOf(weekStartMs(SEASON_ONE_WEEK) + (n - 1) * WEEK_MS + 3_600_000);
}

export function seasonTitle(week: string) {
  const n = seasonNumber(week);
  return n ? `Season ${n}` : "Weekly contest";
}

/** Accepts a week key ("2026-12-07") or a season number ("2", "s2"). */
export function parseSeasonParam(value: unknown): string {
  const raw = String(value ?? "").trim().toLowerCase();
  if (isWeekKey(raw)) return raw;
  const match = /^s?(\d{1,4})$/.exec(raw);
  if (match) {
    const n = Number(match[1]);
    if (n >= 1) return seasonWeek(n);
  }
  return "";
}

/** A stored prize row: applies from `fromWeek` until a later schedule replaces it. */
export type PrizeRow = { fromWeek: string; place: number; planDays: number; reward: string };

function cleanReward(value: unknown) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    // eslint-disable-next-line no-control-regex -- strip control characters from admin text
    .replace(/[<>\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, MAX_REWARD_CHARS);
}

function cleanDays(value: unknown) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) ? Math.max(0, Math.min(MAX_PRIZE_DAYS, n)) : 0;
}

/**
 * Tidy prize places from the admin editor: at most 5 places, days 0–90,
 * reward text trimmed. Trailing places with nothing to win are dropped.
 */
export function cleanPrizes(input: unknown): SeasonPrize[] {
  const list = Array.isArray(input) ? input.slice(0, MAX_PRIZE_PLACES) : [];
  const out = list.map((item, index) => {
    const raw = (item ?? {}) as { planDays?: unknown; reward?: unknown };
    return { place: index + 1, planDays: cleanDays(raw.planDays), reward: cleanReward(raw.reward) };
  });
  while (out.length && out[out.length - 1].planDays === 0 && !out[out.length - 1].reward) out.pop();
  return out;
}

/** The prize places in force for a week: the newest schedule starting on or before it. */
export function scheduleFor(week: string, rows: PrizeRow[]): SeasonPrize[] {
  let from = "";
  for (const row of rows) if (row.fromWeek <= week && row.fromWeek > from) from = row.fromWeek;
  if (!from) return DEFAULT_SEASON_PRIZES.map((prize) => ({ ...prize }));
  return rows
    .filter((row) => row.fromWeek === from && row.place >= 1 && row.place <= MAX_PRIZE_PLACES)
    .sort((a, b) => a.place - b.place)
    .map((row, index) => ({ place: index + 1, planDays: cleanDays(row.planDays), reward: cleanReward(row.reward) }))
    .filter((prize) => prize.planDays > 0 || prize.reward);
}

/** "14 plan days + 0.5 SOL", "0.5 SOL", "14 plan days", or "" for nothing. */
export function prizeText(prize: Pick<SeasonPrize, "planDays" | "reward"> | null | undefined) {
  if (!prize) return "";
  const days = prize.planDays > 0 ? `${prize.planDays} plan ${prize.planDays === 1 ? "day" : "days"}` : "";
  return [days, prize.reward].filter(Boolean).join(" + ");
}

/** Short chip text for a standings row: "+14d", "+14d · 0.5 SOL", "0.5 SOL". */
export function prizeChip(planDays: number, reward: string) {
  return [planDays > 0 ? `+${planDays}d` : "", reward].filter(Boolean).join(" · ");
}

/** "Top 3 win 14 / 7 / 3 plan days" or a mixed summary when rewards are set. */
export function prizeSummary(prizes: SeasonPrize[]) {
  if (!prizes.length) return "No prizes this season";
  if (prizes.every((prize) => !prize.reward && prize.planDays > 0)) {
    return `Top ${prizes.length} win ${prizes.map((prize) => prize.planDays).join(" / ")} plan days`;
  }
  return `1st wins ${prizeText(prizes[0])}`;
}

export type RewardStatus = "" | "owed" | "sent" | "void";

export function isRewardStatus(value: unknown): value is Exclude<RewardStatus, ""> {
  return value === "owed" || value === "sent" || value === "void";
}

/** Solana signature (base58, 64–90 chars) or an empty string. */
export function cleanTx(value: unknown) {
  const raw = String(value ?? "").trim();
  return /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(raw) ? raw : "";
}

export function rewardStatusLabel(status: string) {
  if (status === "sent") return "Sent";
  if (status === "void") return "Void";
  if (status === "owed") return "Owed";
  return "";
}

/** One finished-season result for a trader, as stored. */
export type ResultLite = { week: string; rank: number; place: number };

export function trophiesOf(results: ResultLite[]): Trophies {
  const out: Trophies = { gold: 0, silver: 0, bronze: 0, podiums: 0, seasons: 0, bestRank: null };
  const weeks = new Set<string>();
  for (const row of results) {
    if (weeks.has(row.week)) continue;
    weeks.add(row.week);
    if (row.place === 1) out.gold += 1;
    else if (row.place === 2) out.silver += 1;
    else if (row.place === 3) out.bronze += 1;
    if (row.place >= 1 && row.place <= 3) out.podiums += 1;
    if (row.rank > 0 && (out.bestRank == null || row.rank < out.bestRank)) out.bestRank = row.rank;
  }
  out.seasons = weeks.size;
  return out;
}

/** "2× champion · 3 podiums" style line, "" when no podiums. */
export function trophyLine(trophies: Trophies | null | undefined) {
  if (!trophies || trophies.podiums === 0) return "";
  const parts: string[] = [];
  if (trophies.gold) parts.push(trophies.gold === 1 ? "Season champion" : `${trophies.gold}× season champion`);
  parts.push(`${trophies.podiums} ${trophies.podiums === 1 ? "podium" : "podiums"}`);
  return parts.join(" · ");
}

export type FameInput = { id: string; name: string; userId: string; place: number; pnl: number; week: string };

/**
 * Hall of fame: traders with the most podium finishes. Golds first, then
 * silvers, bronzes, then total P&L of those podium weeks. `limit` rows.
 */
export function hallOfFame(rows: FameInput[], viewerId: string | null, limit = 10): FameRow[] {
  const by = new Map<string, Omit<FameRow, "rank"> & { weeks: Set<string> }>();
  for (const row of rows) {
    if (!(row.place >= 1 && row.place <= 3) || !row.id) continue;
    const item = by.get(row.id) ?? {
      id: row.id,
      name: row.name,
      gold: 0,
      silver: 0,
      bronze: 0,
      podiums: 0,
      totalPnl: 0,
      me: row.userId === viewerId,
      weeks: new Set<string>(),
    };
    if (item.weeks.has(row.week)) continue;
    item.weeks.add(row.week);
    if (row.place === 1) item.gold += 1;
    else if (row.place === 2) item.silver += 1;
    else item.bronze += 1;
    item.podiums += 1;
    item.totalPnl = Math.round((item.totalPnl + row.pnl) * 100) / 100;
    by.set(row.id, item);
  }
  return [...by.values()]
    .sort((a, b) => b.gold - a.gold || b.silver - a.silver || b.bronze - a.bronze || b.totalPnl - a.totalPnl || a.id.localeCompare(b.id))
    .slice(0, limit)
    .map(({ weeks: _weeks, ...item }, index) => ({ ...item, rank: index + 1 }));
}

/** "1st place · Season 3" for a toast or a badge. */
export function finishLabel(place: number, week: string) {
  return `${placeLabel(place)} place · ${seasonTitle(week)}`;
}

/** Public season page path. */
export function seasonPath(week: string) {
  const n = seasonNumber(week);
  return n ? `/seasons/${n}` : "/seasons";
}
