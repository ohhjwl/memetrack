import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CONTEST_MIN_SELLS,
  awardPrizes,
  blockMessage,
  contestSpend,
  contestBuyRoom,
  isWeekKey,
  previousWeek,
  rankContest,
  resultsToKeep,
  scoreContest,
  timeLeft,
  weekEndMs,
  weekLabel,
  weekOf,
  type ContestEntry,
} from "./contest-core.ts";

const DAY = 86_400_000;
const WEEK = "2026-11-30"; // a Monday
const END = weekEndMs(WEEK);

function entry(id: string, cash: number, extra: Partial<ContestEntry> = {}): ContestEntry {
  return {
    userId: `u-${id}`,
    id: id.padEnd(12, "0"),
    name: `Trader ${id}`,
    hidden: false,
    identity: `${id}@x.com`,
    createdAt: END - 30 * DAY,
    cash,
    positions: [],
    trades: 6,
    sells: CONTEST_MIN_SELLS,
    wins: 2,
    ...extra,
  };
}

test("weeks start on Monday 00:00 UTC", () => {
  assert.equal(weekOf(Date.parse("2026-11-30T00:00:00Z")), WEEK);
  assert.equal(weekOf(Date.parse("2026-12-06T23:59:59Z")), WEEK);
  assert.equal(weekOf(Date.parse("2026-12-07T00:00:00Z")), "2026-12-07");
  assert.equal(weekOf(Date.parse("2026-11-29T23:59:59Z")), "2026-11-23");
  assert.equal(previousWeek(WEEK), "2026-11-23");
  assert.equal(END, Date.parse("2026-12-07T00:00:00Z"));
  assert.ok(isWeekKey(WEEK));
  assert.ok(!isWeekKey("2026-12-01"));
  assert.equal(weekLabel(WEEK), "Nov 30 – Dec 6");
});

test("contest buys are capped at contest cash and need $5", () => {
  assert.equal(contestSpend(100, 10_000), 100);
  assert.equal(contestSpend(500, 120.555), 120.56);
  assert.equal(contestSpend(500, 3), 0);
  assert.equal(contestSpend(2, 10_000), 0);
});

test("open positions are marked to market, falling back to the last price", () => {
  const scored = scoreContest(
    [
      entry("a", 9_000, { positions: [{ tokenId: "solana:x", qty: 100, lastPrice: 5 }] }),
      entry("b", 9_000, { positions: [{ tokenId: "solana:y", qty: 100, lastPrice: 30 }] }),
      entry("c", 10_000, { trades: 0 }),
    ],
    (id) => (id === "solana:x" ? 20 : 0),
  );
  assert.deepEqual(
    scored.map((row) => [row.entry.id.slice(0, 1), row.pnl]),
    [
      ["b", 2_000],
      ["a", 1_000],
    ],
  );
  assert.equal(scored[0].returnPct, 20);
});

test("prizes skip hidden, new, losing, thin and duplicate accounts", () => {
  const scored = scoreContest(
    [
      entry("hid", 15_000, { hidden: true }),
      entry("new", 14_000, { createdAt: END - DAY }),
      entry("few", 13_000, { sells: 1 }),
      entry("one", 12_000),
      entry("dup", 11_500, { identity: "one@x.com" }),
      entry("two", 11_000),
      entry("three", 10_500),
      entry("four", 10_400),
      entry("loss", 9_000),
    ],
    () => 0,
  );
  const prizes = awardPrizes(scored, END);
  assert.deepEqual([...prizes.entries()], [
    ["u-one", 14],
    ["u-two", 7],
    ["u-three", 3],
  ]);
  const board = rankContest(scored, END, "u-new");
  assert.equal(board.rows[0].name, "Trader new"); // hidden trader isn't shown
  assert.equal(board.rows[0].prize, 0);
  assert.equal(board.rows.find((row) => row.name === "Trader one")?.prize, 14);
  assert.equal(board.mine?.rank, 1);
  assert.equal(board.mine?.block, "new_account");
  assert.match(blockMessage("few_trades", 1), /Close 2 more paper trades/);
  const hiddenView = rankContest(scored, END, "u-hid");
  assert.equal(hiddenView.mine?.rank, null);
  assert.equal(hiddenView.mine?.hidden, true);
  assert.equal(rankContest(scored, END, "u-dup").mine?.block, "same_person");
  // History keeps the top 10 and every winner.
  assert.equal(resultsToKeep(scored, prizes).length, scored.length);
});

test("no one wins when no one qualifies", () => {
  const scored = scoreContest([entry("a", 9_500), entry("b", 12_000, { sells: 0 })], () => 0);
  assert.equal(awardPrizes(scored, END).size, 0);
});

test("countdown text", () => {
  assert.equal(timeLeft(2 * DAY + 3 * 3_600_000), "2d 3h left");
  assert.equal(timeLeft(90 * 60_000), "1h 30m left");
  assert.equal(timeLeft(10_000), "1m left");
  assert.equal(timeLeft(-1), "ending now");
});

test("contest buys are capped at 5% of pool liquidity per coin", () => {
  assert.equal(contestBuyRoom(2_000, 0), 100);
  assert.equal(contestBuyRoom(2_000, 80), 20);
  assert.equal(contestBuyRoom(2_000, 500), 0);
  assert.equal(contestBuyRoom(0, 0), Number.POSITIVE_INFINITY);
  assert.equal(contestSpend(10_000, 10_000, contestBuyRoom(2_000, 0)), 100);
  assert.equal(contestSpend(10_000, 10_000, contestBuyRoom(2_000, 98)), 0);
  assert.equal(contestSpend(300, 10_000, contestBuyRoom(1_000_000, 0)), 300);
});
