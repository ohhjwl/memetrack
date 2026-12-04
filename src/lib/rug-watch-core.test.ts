import { test } from "node:test";
import assert from "node:assert/strict";
import { addPoint, buildWatch, changeOver, classifyMove, holdingsMap, mergeMoves, readWatch, type DevMove, type MoveTx, type RugWatch } from "./rug-watch-core.ts";
import type { LaunchScan } from "./launch-check-core.ts";

const MINT = "Mint111111111111111111111111111111111111111";
const DEV = "DevWallet";
const POOL = "PoolPda";
const people = new Set([DEV, "Fresh1", "B1", "B2", "S1"]);
const isWallet = (owner: string) => people.has(owner);
const SUPPLY = 1_000_000_000;
const NOW = 1_800_000_000_000;

function bal(owner: string, amount: number) {
  return { mint: MINT, owner, uiTokenAmount: { uiAmount: amount } };
}

function tx(sig: string, rows: [string, number, number][], lamports?: [number, number], at = NOW / 1000): MoveTx {
  return {
    signature: sig,
    slot: 1,
    blockTime: at,
    meta: {
      err: null,
      fee: 5000,
      preTokenBalances: rows.map(([o, b]) => bal(o, b)),
      postTokenBalances: rows.map(([o, , a]) => bal(o, a)),
      preBalances: lamports ? [lamports[0]] : undefined,
      postBalances: lamports ? [lamports[1]] : undefined,
    },
    transaction: { message: { accountKeys: [{ pubkey: DEV, signer: true }] } },
  };
}

test("a dev sell into the pool reads as a sell with the SOL received", () => {
  const move = classifyMove(
    tx("s1", [
      [DEV, 50_000_000, 20_000_000],
      [POOL, 500_000_000, 530_000_000],
    ], [1e9, 3e9]),
    MINT,
    DEV,
    SUPPLY,
    isWallet,
  );
  assert.equal(move?.kind, "sell");
  assert.equal(move?.pct, 3);
  assert.ok(Math.abs((move?.sol ?? 0) - 2.000005) < 1e-9);
});

test("coins sent to a fresh wallet read as a transfer", () => {
  const move = classifyMove(tx("t1", [[DEV, 50_000_000, 0], ["Fresh1", 0, 50_000_000]], [1e9, 1e9 - 5000]), MINT, DEV, SUPPLY, isWallet);
  assert.equal(move?.kind, "transfer");
  assert.equal(move?.to, "Fresh1");
  assert.equal(move?.pct, 5);
});

test("dust and untouched balances are ignored, buys are kept", () => {
  assert.equal(classifyMove(tx("d", [[DEV, 100, 50]]), MINT, DEV, SUPPLY, isWallet), null);
  assert.equal(classifyMove(tx("n", [["B1", 0, 10_000_000]]), MINT, DEV, SUPPLY, isWallet), null);
  const buy = classifyMove(tx("b", [[DEV, 0, 20_000_000], [POOL, 500_000_000, 480_000_000]], [3e9, 1e9]), MINT, DEV, SUPPLY, isWallet);
  assert.equal(buy?.kind, "buy");
});

test("moves merge by signature, newest first", () => {
  const a: DevMove = { sig: "a", at: 1, kind: "sell", pct: 1, sol: null, to: null };
  const b: DevMove = { sig: "b", at: 2, kind: "sell", pct: 1, sol: null, to: null };
  assert.deepEqual(mergeMoves([a], [b, a]).map((m) => m.sig), ["b", "a"]);
});

test("history keeps one point a minute and two hours", () => {
  let points = addPoint([], { at: 0, dev: 1, bundle: 10, snipers: 5 });
  points = addPoint(points, { at: 10_000, dev: 1, bundle: 9, snipers: 5 });
  points = addPoint(points, { at: 20_000, dev: 1, bundle: 8, snipers: 5 });
  assert.equal(points.length, 2);
  assert.equal(points[1].bundle, 8);
  points = addPoint(points, { at: 3 * 3_600_000, dev: 0, bundle: 1, snipers: 0 });
  assert.equal(points.length, 1);
});

test("change over a window needs enough history", () => {
  const points = [
    { at: NOW - 14 * 60_000, dev: 0, bundle: 20, snipers: 8 },
    { at: NOW - 60_000, dev: 0, bundle: 12, snipers: 8 },
  ];
  assert.equal(changeOver(points, "bundle", 15 * 60_000, NOW), -8);
  assert.equal(changeOver([points[1]], "bundle", 15 * 60_000, NOW), null);
});

const scan: LaunchScan = {
  status: "done",
  deployer: DEV,
  openSlot: 10,
  openAt: null,
  devPct: 5,
  bundle: [
    { owner: "B1", pct: 10 },
    { owner: "B2", pct: 8 },
  ],
  bundlePct: 18,
  snipers: [{ owner: "S1", pct: 4 }],
  sniperPct: 4,
};

function watchWith(held: [string, number][], moves: DevMove[], prev: RugWatch | null = null, now = NOW) {
  return buildWatch({ mint: MINT, scan, deployer: DEV, supply: SUPPLY, held: new Map(held), moves, prev, now });
}

test("buildWatch sums groups and counts wallets that are out", () => {
  const watch = watchWith([[DEV, 20_000_000], ["B1", 100_000_000], ["B2", 0], ["S1", 0]], []);
  assert.equal(watch.dev.nowPct, 2);
  assert.equal(watch.bundle.nowPct, 10);
  assert.equal(watch.bundle.launchPct, 18);
  assert.equal(watch.bundle.exited, 1);
  assert.equal(watch.snipers.exited, 1);
  assert.equal(holdingsMap(watch)?.get("B2"), 0);
});

test("a recent dev sell flags Dev selling and costs points", () => {
  const sell: DevMove = { sig: "s", at: NOW - 4 * 60_000, kind: "sell", pct: 3, sol: 2, to: null };
  const read = readWatch(watchWith([[DEV, 20_000_000]], [sell]), NOW);
  assert.ok(read.flags.includes("Dev selling"));
  assert.ok(read.devMinus >= 15);
  assert.equal(read.devRecentPct, 3);
  // An old sell is history, not a live flag.
  const old = readWatch(watchWith([[DEV, 20_000_000]], [{ ...sell, at: NOW - 2 * 3_600_000 }]), NOW);
  assert.ok(!old.flags.includes("Dev selling"));
});

test("dev that sold everything is flagged sold out; transfers flag moving coins", () => {
  const sell: DevMove = { sig: "s", at: NOW - 60_000, kind: "sell", pct: 5, sol: 3, to: null };
  const read = readWatch(watchWith([[DEV, 0]], [sell]), NOW);
  assert.ok(read.flags.includes("Dev sold out"));
  assert.equal(read.cap, 45);
  const sent: DevMove = { sig: "t", at: NOW - 60_000, kind: "transfer", pct: 2, sol: null, to: "Fresh1" };
  assert.ok(readWatch(watchWith([[DEV, 30_000_000]], [sent]), NOW).flags.includes("Dev moving coins"));
});

test("bundle selling a big share inside 15 min flags Bundle dumping", () => {
  const first = watchWith([["B1", 100_000_000], ["B2", 80_000_000]], [], null, NOW - 12 * 60_000);
  const later = watchWith([["B1", 30_000_000], ["B2", 80_000_000]], [], first, NOW);
  const read = readWatch(later, NOW);
  assert.ok(read.flags.includes("Bundle dumping"));
  assert.ok(read.launchMinus > 0);
  // Holding steady is not dumping.
  const steady = readWatch(watchWith([["B1", 100_000_000], ["B2", 80_000_000]], [], first, NOW), NOW);
  assert.ok(!steady.flags.includes("Bundle dumping"));
});

test("insiders holding a quarter of supply get a flag", () => {
  const read = readWatch(watchWith([[DEV, 50_000_000], ["B1", 100_000_000], ["B2", 80_000_000], ["S1", 40_000_000]], []), NOW);
  assert.equal(Math.round(read.insiderPct), 27);
  assert.ok(read.flags.includes("Insiders hold 27%"));
  assert.deepEqual(readWatch(null), { flags: [], notes: [], devMinus: 0, launchMinus: 0, cap: null, insiderPct: 0, devRecentPct: 0 });
});
