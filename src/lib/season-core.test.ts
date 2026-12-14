import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanPrizes,
  cleanTx,
  hallOfFame,
  parseSeasonParam,
  prizeChip,
  prizeSummary,
  prizeText,
  scheduleFor,
  seasonNumber,
  seasonPath,
  seasonWeek,
  trophiesOf,
  trophyLine,
} from "./season-core.ts";
import { DEFAULT_SEASON_PRIZES, awardPlaces, rankContest, resultsToKeep, scoreContest, weekEndMs, type ContestEntry } from "./contest-core.ts";

const DAY = 86_400_000;

test("season numbers count weeks from Nov 30, 2026", () => {
  assert.equal(seasonNumber("2026-11-30"), 1);
  assert.equal(seasonNumber("2026-12-07"), 2);
  assert.equal(seasonNumber("2027-01-04"), 6);
  assert.equal(seasonNumber("2026-11-23"), 0);
  assert.equal(seasonNumber("2026-12-08"), 0, "not a Monday");
  assert.equal(seasonWeek(1), "2026-11-30");
  assert.equal(seasonWeek(6), "2027-01-04");
  for (let n = 1; n < 120; n += 7) assert.equal(seasonNumber(seasonWeek(n)), n);
});

test("season links accept numbers and week keys", () => {
  assert.equal(parseSeasonParam("2"), "2026-12-07");
  assert.equal(parseSeasonParam("s3"), "2026-12-14");
  assert.equal(parseSeasonParam("2026-12-07"), "2026-12-07");
  assert.equal(parseSeasonParam("0"), "");
  assert.equal(parseSeasonParam("../x"), "");
  assert.equal(seasonPath("2026-12-07"), "/seasons/2");
});

test("cleanPrizes caps places, days and text", () => {
  const out = cleanPrizes([
    { planDays: 500, reward: "  0.5   SOL <b>" },
    { planDays: -3, reward: "" },
    { planDays: "7", reward: "x".repeat(80) },
    { planDays: 0, reward: "" },
    {},
    {},
    { planDays: 3 },
  ]);
  assert.equal(out.length, 3, "6th+ place dropped, trailing empties trimmed");
  assert.deepEqual(out[0], { place: 1, planDays: 90, reward: "0.5 SOL b" });
  assert.deepEqual(out[1], { place: 2, planDays: 0, reward: "" });
  assert.equal(out[2].planDays, 7);
  assert.equal(out[2].reward.length, 40);
  assert.deepEqual(cleanPrizes("nope"), []);
});

test("scheduleFor picks the newest schedule on or before the week", () => {
  assert.deepEqual(scheduleFor("2026-12-07", []), DEFAULT_SEASON_PRIZES);
  const rows = [
    { fromWeek: "2026-12-07", place: 1, planDays: 30, reward: "1 SOL" },
    { fromWeek: "2026-12-07", place: 2, planDays: 14, reward: "" },
    { fromWeek: "2026-12-21", place: 0, planDays: 0, reward: "" },
  ];
  assert.deepEqual(scheduleFor("2026-11-30", rows), DEFAULT_SEASON_PRIZES);
  assert.deepEqual(scheduleFor("2026-12-14", rows), [
    { place: 1, planDays: 30, reward: "1 SOL" },
    { place: 2, planDays: 14, reward: "" },
  ]);
  assert.deepEqual(scheduleFor("2026-12-21", rows), [], "place-0 marker = no prizes");
});

test("prize text", () => {
  assert.equal(prizeText({ planDays: 14, reward: "" }), "14 plan days");
  assert.equal(prizeText({ planDays: 1, reward: "0.5 SOL" }), "1 plan day + 0.5 SOL");
  assert.equal(prizeText({ planDays: 0, reward: "0.5 SOL" }), "0.5 SOL");
  assert.equal(prizeChip(7, ""), "+7d");
  assert.equal(prizeChip(7, "0.1 SOL"), "+7d · 0.1 SOL");
  assert.equal(prizeSummary(DEFAULT_SEASON_PRIZES), "Top 3 win 14 / 7 / 3 plan days");
  assert.equal(prizeSummary([{ place: 1, planDays: 14, reward: "1 SOL" }]), "1st wins 14 plan days + 1 SOL");
  assert.equal(prizeSummary([]), "No prizes this season");
});

test("solana signatures only", () => {
  const sig = "5".repeat(88);
  assert.equal(cleanTx(sig), sig);
  assert.equal(cleanTx("0xabc"), "");
  assert.equal(cleanTx(`${sig}<`), "");
});

test("trophies and hall of fame", () => {
  const t = trophiesOf([
    { week: "2026-11-30", rank: 1, place: 1 },
    { week: "2026-12-07", rank: 4, place: 3 },
    { week: "2026-12-14", rank: 9, place: 0 },
    { week: "2026-12-14", rank: 9, place: 0 },
  ]);
  assert.deepEqual(t, { gold: 1, silver: 0, bronze: 1, podiums: 2, seasons: 3, bestRank: 1 });
  assert.equal(trophyLine(t), "Season champion · 2 podiums");
  assert.equal(trophyLine({ ...t, gold: 0, bronze: 0, podiums: 0 }), "");

  const fame = hallOfFame(
    [
      { id: "a", name: "A", userId: "ua", place: 2, pnl: 100, week: "w1" },
      { id: "a", name: "A", userId: "ua", place: 2, pnl: 100, week: "w2" },
      { id: "b", name: "B", userId: "ub", place: 1, pnl: 50, week: "w1" },
      { id: "c", name: "C", userId: "uc", place: 2, pnl: 900, week: "w3" },
      { id: "c", name: "C", userId: "uc", place: 2, pnl: 900, week: "w3" },
      { id: "d", name: "D", userId: "ud", place: 4, pnl: 900, week: "w3" },
      { id: "", name: "Private", userId: "ue", place: 1, pnl: 900, week: "w3" },
    ],
    "uc",
  );
  assert.deepEqual(
    fame.map((row) => [row.rank, row.id, row.gold, row.silver, row.podiums]),
    [
      [1, "b", 1, 0, 1],
      [2, "a", 0, 2, 2],
      [3, "c", 0, 1, 1],
    ],
  );
  assert.equal(fame[2].me, true);
});

function entry(id: string, cash: number, extra: Partial<ContestEntry> = {}): ContestEntry {
  return {
    userId: `u-${id}`,
    id: id.padEnd(12, "0"),
    name: `Trader ${id}`,
    hidden: false,
    identity: `${id}@x.com`,
    createdAt: Date.parse("2026-11-01T00:00:00Z"),
    cash,
    positions: [],
    trades: 6,
    sells: 3,
    wins: 2,
    ...extra,
  };
}

test("a custom schedule changes places, plan days and rewards on the board", () => {
  const week = "2026-12-07";
  const end = weekEndMs(week);
  const scored = scoreContest(
    [entry("a", 12_000), entry("b", 11_500, { hidden: true }), entry("c", 11_000), entry("d", 10_500), entry("e", 10_200), entry("f", 10_100)],
    () => 0,
  );
  const schedule = [
    { place: 1, planDays: 30, reward: "1 SOL" },
    { place: 2, planDays: 0, reward: "0.5 SOL" },
    { place: 3, planDays: 7, reward: "" },
    { place: 4, planDays: 3, reward: "" },
  ];
  const board = rankContest(scored, end, null, 50, schedule);
  const byId = Object.fromEntries(board.rows.map((row) => [row.id[0], row]));
  assert.equal(byId.a.place, 1);
  assert.equal(byId.a.prize, 30);
  assert.equal(byId.a.reward, "1 SOL");
  assert.equal(byId.c.place, 2, "hidden b hands 2nd to c");
  assert.equal(byId.c.reward, "0.5 SOL");
  assert.equal(byId.e.place, 4);
  assert.equal(byId.f.place, 0);

  const places = awardPlaces(scored, end, schedule.length);
  const days = new Map([...places].map(([user, place]) => [user, schedule[place - 1].planDays]));
  const kept = resultsToKeep(scored, days, places);
  assert.equal(kept.find((item) => item.row.entry.userId === "u-c")?.place, 2);
  assert.equal(kept.find((item) => item.row.entry.userId === "u-c")?.prize, 0, "reward-only place keeps 0 plan days");

  assert.equal(awardPlaces(scored, end, 0).size, 0, "no prizes");
  assert.equal(awardPlaces(scored, end, 99).size, 5, "capped at 5 places");
  assert.ok(end - Date.parse("2026-11-01T00:00:00Z") > 3 * DAY);
});
