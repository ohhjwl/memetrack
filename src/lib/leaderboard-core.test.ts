import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanSyncFills, dailyBuckets, fillsToSync, isPublicId, pricesFromPairs, publicName, rankBoard, type StandingInput } from "./leaderboard-core.ts";

const SOL = "solana:So11111111111111111111111111111111111111112";

function fill(id: string, side: "buy" | "sell", qty: number, usd: number, time = 1) {
  return {
    id,
    time,
    side,
    tokenId: SOL,
    symbol: "SOL",
    address: "So11111111111111111111111111111111111111112",
    chain: "solana",
    usd,
    qty,
    source: "quick",
  };
}

test("fillsToSync sends only new fills, oldest first, with sell fractions", () => {
  const prev = { lots: [{ tokenId: SOL, qty: 10 }], fills: [fill("a", "buy", 10, 100)] };
  const next = {
    lots: [{ tokenId: SOL, qty: 2.5 }],
    // newest first, like the paper book
    fills: [fill("c", "sell", 2.5, 30, 3), fill("b", "sell", 5, 60, 2), ...prev.fills],
  };
  const out = fillsToSync(prev, next);
  assert.deepEqual(
    out.map((row) => [row.id, row.side, row.fraction]),
    [
      ["b", "sell", 0.5],
      ["c", "sell", 0.5],
    ],
  );
});

test("fillsToSync rounds a near-full sell up to the whole position", () => {
  const prev = { lots: [{ tokenId: SOL, qty: 3 }], fills: [] };
  const next = { lots: [], fills: [fill("x", "sell", 2.9999, 10)] };
  assert.equal(fillsToSync(prev, next)[0].fraction, 1);
});

test("fillsToSync returns nothing when the book only reloaded", () => {
  const book = { lots: [], fills: [fill("a", "buy", 1, 10)] };
  assert.deepEqual(fillsToSync(book, { ...book, fills: [...book.fills] }), []);
});

test("cleanSyncFills drops junk and rebuilds token ids from chain and address", () => {
  const out = cleanSyncFills([
    { id: "ok", side: "buy", chain: "Solana", address: "So11111111111111111111111111111111111111112", usd: 25.555, tokenId: "evil" },
    { id: "bad-side", side: "short", chain: "solana", address: "So11111111111111111111111111111111111111112" },
    { id: "short-addr", side: "buy", chain: "solana", address: "abc" },
    { id: "sell", side: "sell", chain: "solana", address: "So11111111111111111111111111111111111111112", fraction: 7 },
    null,
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[0].tokenId, SOL);
  assert.equal(out[0].usd, 25.56);
  assert.equal(out[1].fraction, 1);
  assert.equal(cleanSyncFills("nope").length, 0);
});

test("pricesFromPairs uses the deepest pool", () => {
  const prices = pricesFromPairs([
    { chainId: "solana", baseToken: { address: "A" }, priceUsd: "1", liquidity: { usd: 10 } },
    { chainId: "solana", baseToken: { address: "A" }, priceUsd: "2", liquidity: { usd: 1000 } },
    { chainId: "solana", baseToken: { address: "B" }, priceUsd: "0" },
  ]);
  assert.equal(prices.get("solana:A"), 2);
  assert.equal(prices.has("solana:B"), false);
});

function person(over: Partial<StandingInput>): StandingInput {
  return {
    userId: "u",
    id: "0123456789ab",
    name: "",
    hidden: false,
    cash: 10_000,
    positions: [],
    trades: 1,
    sells: 0,
    wins: 0,
    realized7d: 0,
    trades7d: 0,
    sells7d: 0,
    wins7d: 0,
    ...over,
  };
}

test("rankBoard marks open positions to market and hides opted-out traders", () => {
  const people = [
    person({ userId: "a", id: "aaaaaaaaaaaa", name: "Alice", cash: 9_000, positions: [{ tokenId: SOL, qty: 10, lastPrice: 100 }] }),
    person({ userId: "b", id: "bbbbbbbbbbbb", cash: 10_500, sells: 2, wins: 1 }),
    person({ userId: "c", id: "cccccccccccc", cash: 20_000, hidden: true }),
    person({ userId: "d", id: "dddddddddddd", trades: 0 }),
  ];
  const board = rankBoard(people, "all", (id) => (id === SOL ? 300 : 0), "c");
  assert.deepEqual(
    board.rows.map((row) => [row.rank, row.id, row.pnl]),
    [
      [1, "aaaaaaaaaaaa", 2000],
      [2, "bbbbbbbbbbbb", 500],
    ],
  );
  assert.equal(board.rows[0].name, "Alice");
  assert.equal(board.rows[1].name, "Trader BBBB");
  assert.equal(board.rows[1].winRate, 50);
  assert.deepEqual(board.mine, { rank: null, pnl: 10_000, returnPct: 100, trades: 1, hidden: true });
});

test("rankBoard falls back to the last price when a coin has no live quote", () => {
  const board = rankBoard([person({ cash: 0, positions: [{ tokenId: SOL, qty: 1, lastPrice: 9_000 }] })], "all", () => 0, null);
  assert.equal(board.rows[0].pnl, -1_000);
  assert.equal(board.mine, null);
});

test("rankBoard 7d ranks closed P&L and needs a sell in the window", () => {
  const board = rankBoard(
    [
      person({ userId: "a", id: "a", realized7d: 50, sells7d: 1, trades7d: 2, wins7d: 1 }),
      person({ userId: "b", id: "b", realized7d: 0, sells7d: 0, trades7d: 3 }),
      person({ userId: "c", id: "c", realized7d: 120, sells7d: 2, trades7d: 2, wins7d: 1 }),
    ],
    "7d",
    () => 0,
    "a",
  );
  assert.deepEqual(
    board.rows.map((row) => row.id),
    ["c", "a"],
  );
  assert.equal(board.rows[1].me, true);
});

test("dailyBuckets puts today last and ignores old days", () => {
  const now = Date.UTC(2026, 10, 30, 12);
  const days = dailyBuckets(
    [
      { pnl: 10, time: now - 1000 },
      { pnl: -4, time: now - 86_400_000 },
      { pnl: 99, time: now - 200 * 86_400_000 },
    ],
    now,
  );
  assert.equal(days.length, 84);
  assert.equal(days[83], 10);
  assert.equal(days[82], -4);
  assert.equal(days.reduce((a, b) => a + b, 0), 6);
});

test("publicName never falls back to an account name", () => {
  assert.equal(publicName("  Moon Desk ", "3fa9c0d1e2b4"), "Moon Desk");
  assert.equal(publicName("", "3fa9c0d1e2b4"), "Trader 3FA9");
  assert.equal(isPublicId("3fa9c0d1e2b4"), true);
  assert.equal(isPublicId("alice"), false);
});
