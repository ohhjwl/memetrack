import { test } from "node:test";
import assert from "node:assert/strict";
import { addPoint, buildWatch, changeOver, classifyMove, funderOf, holdingsMap, liquidityDrain, mergeMoves, readFunding, readWatch, rugEvents, type DevMove, type MoveTx, type RugWatch } from "./rug-watch-core.ts";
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

test("liquidity falling 60%+ and $3k+ inside 15 min reads as drained", () => {
  const points = [
    { at: NOW - 10 * 60_000, dev: 0, bundle: 0, snipers: 0, liq: 40_000 },
    { at: NOW, dev: 0, bundle: 0, snipers: 0, liq: 9_000 },
  ];
  const drain = liquidityDrain(points, NOW);
  assert.ok(drain && Math.round(drain.share * 100) === 78);
  // A small pool losing a few hundred dollars is noise; an old peak is history.
  assert.equal(liquidityDrain([{ ...points[0], liq: 2_000 }, { ...points[1], liq: 500 }], NOW), null);
  assert.equal(liquidityDrain([{ ...points[0], at: NOW - 40 * 60_000 }, points[1]], NOW), null);
  const watch = { ...watchWith([], []), points };
  const read = readWatch(watch, NOW);
  assert.equal(read.flags[0], "Liquidity drained");
  assert.equal(read.cap, 20);
});

test("funder is the account that paid the wallet its first SOL", () => {
  const first: MoveTx = {
    signature: "f",
    slot: 1,
    meta: { err: null, preBalances: [5e9, 0, 1], postBalances: [3e9 - 5000, 2e9, 1] },
    transaction: { message: { accountKeys: [{ pubkey: DEV }, { pubkey: "B1" }, { pubkey: "System" }] } },
  };
  assert.equal(funderOf(first, "B1"), DEV);
  assert.equal(funderOf(first, "B2"), null);
});

test("dev-funded and linked early wallets are flagged; busy funders are ignored", () => {
  const funding = {
    checkedAt: NOW,
    openAt: NOW - 30 * 60_000,
    wallets: [
      { owner: "B1", funder: DEV, firstAt: NOW - 3_600_000, old: false },
      { owner: "S1", funder: "Hub", firstAt: NOW - 3_600_000, old: false },
      { owner: "S2", funder: "Hub", firstAt: NOW - 3_600_000, old: false },
      { owner: "S3", funder: "Hub", firstAt: NOW - 3_600_000, old: false },
      { owner: "S4", funder: "Binance", firstAt: null, old: true },
    ],
  };
  const holdings = { B1: 4, S1: 1, S2: 1, S3: 1 };
  const links = readFunding(funding, DEV, holdings, NOW);
  assert.deepEqual(links.devFunded, ["B1"]);
  assert.equal(links.devFundedPct, 4);
  assert.equal(links.clusters[0].owners.length, 3);
  assert.equal(links.fresh, 4);
  assert.equal(readFunding({ ...funding, busy: ["Hub"] }, DEV, holdings, NOW).clusters.length, 0);
  const read = readWatch({ ...watchWith([], []), funding }, NOW);
  assert.ok(read.flags.includes("Dev-funded wallets"));
  assert.ok(read.flags.includes("Linked wallets"));
});

test("rug events: fresh dev sells by signature, drains and dumps once per bucket", () => {
  const sell: DevMove = { sig: "s9", at: NOW - 2 * 60_000, kind: "sell", pct: 3, sol: 2.5, to: null };
  const old: DevMove = { ...sell, sig: "s1", at: NOW - 3_600_000 };
  const dust: DevMove = { ...sell, sig: "s2", pct: 0.1 };
  const events = rugEvents(watchWith([[DEV, 8_000_000]], [sell, old, dust]), "GRAVY", NOW);
  assert.deepEqual(events.map((e) => e.key), ["rug:dev:s9"]);
  assert.equal(events[0].title, "GRAVY dev sold 3.0% of supply");
  assert.match(events[0].body, /2\.50 SOL · dev holds 0\.8% now/);
  const drained = { ...watchWith([], []), points: [
    { at: NOW - 5 * 60_000, dev: 0, bundle: 0, snipers: 0, liq: 50_000 },
    { at: NOW, dev: 0, bundle: 0, snipers: 0, liq: 5_000 },
  ] };
  assert.equal(rugEvents(drained, "GRAVY", NOW)[0].kind, "drain");
  assert.deepEqual(rugEvents(null, "X"), []);
});
