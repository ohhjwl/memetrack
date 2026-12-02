import { test } from "node:test";
import assert from "node:assert/strict";
import { devHistory, devHistoryPenalty, isDead, launchPart, pastMints, scanLaunch, type EarlyTx } from "./launch-check-core.ts";

const MINT = "Mint111111111111111111111111111111111111111";
const CURVE = "CurvePda"; // off curve: a program account
const DEV = "DevWallet";
const wallets = new Set([DEV, "A", "B", "C", "S1", "S2", "Late"]);
const isWallet = (owner: string) => wallets.has(owner);

function bal(owner: string, amount: number) {
  return { mint: MINT, owner, uiTokenAmount: { uiAmount: amount } };
}

/** One transaction where each [owner, before, after] row moves the coin. */
function tx(slot: number, payer: string, rows: [string, number, number][], err?: unknown): EarlyTx {
  return {
    slot,
    blockTime: 1_700_000_000 + slot,
    meta: { err, preTokenBalances: rows.filter((r) => r[1] > 0).map(([o, b]) => bal(o, b)), postTokenBalances: rows.map(([o, , a]) => bal(o, a)) },
    transaction: { message: { accountKeys: [{ pubkey: payer, signer: true }] } },
  };
}

const SUPPLY = 1_000_000_000;

test("pump-style launch: dev buy, same-slot bundle, snipers", () => {
  const txs = [
    // create + dev buy: curve ends with the rest, net positive, so trading has not opened yet
    tx(100, DEV, [[CURVE, 0, 970_000_000], [DEV, 0, 30_000_000]]),
    tx(100, "A", [[CURVE, 970_000_000, 920_000_000], ["A", 0, 50_000_000]]),
    tx(100, "B", [[CURVE, 920_000_000, 880_000_000], ["B", 0, 40_000_000]]),
    tx(102, "S1", [[CURVE, 880_000_000, 870_000_000], ["S1", 0, 10_000_000]]),
    tx(104, "S2", [[CURVE, 870_000_000, 865_000_000], ["S2", 0, 5_000_000]]),
    tx(104, "C", [[CURVE, 865_000_000, 860_000_000], ["C", 0, 5_000_000]], { failed: true }),
    tx(200, "Late", [[CURVE, 865_000_000, 855_000_000], ["Late", 0, 10_000_000]]),
  ];
  const scan = scanLaunch({ mint: MINT, txs: txs.reverse(), supply: SUPPLY, isWallet, complete: true });
  assert.equal(scan.status, "done");
  assert.equal(scan.deployer, DEV);
  assert.equal(scan.openSlot, 100);
  assert.equal(Math.round(scan.devPct), 3);
  assert.deepEqual(scan.bundle.map((r) => r.owner), ["A", "B"]);
  assert.equal(Math.round(scan.bundlePct), 9);
  assert.deepEqual(scan.snipers.map((r) => r.owner), ["S1", "S2"]);
  assert.equal(scan.sniperPct.toFixed(1), "1.5");
});

test("deployer handing coins to wallets before the pool opens counts as bundle", () => {
  const txs = [
    tx(10, DEV, [[DEV, 0, SUPPLY]]),
    tx(11, DEV, [[DEV, SUPPLY, 900_000_000], ["A", 0, 100_000_000]]),
    tx(20, DEV, [[DEV, 900_000_000, 100_000_000], ["Pool", 0, 800_000_000]]),
    tx(25, "B", [["Pool", 800_000_000, 780_000_000], ["B", 0, 20_000_000]]),
    tx(40, "Late", [["Pool", 780_000_000, 770_000_000], ["Late", 0, 10_000_000]]),
  ];
  const scan = scanLaunch({ mint: MINT, txs, supply: SUPPLY, isWallet, complete: true });
  assert.equal(scan.openSlot, 25);
  assert.deepEqual(scan.bundle.map((r) => r.owner), ["A", "B"]);
  assert.equal(scan.snipers.length, 0);
  assert.equal(Math.round(scan.devPct), 100);
});

test("busy coins and empty scans stay unscored", () => {
  const busy = scanLaunch({ mint: MINT, txs: [], supply: SUPPLY, isWallet, complete: false });
  assert.equal(busy.status, "busy");
  assert.equal(launchPart(busy, null).score, null);
  assert.equal(launchPart(null, null).score, null);
});

test("launch part flags heavy bundles and lets sold-out bundles count for less", () => {
  const scan = scanLaunch({
    mint: MINT,
    txs: [
      tx(1, DEV, [[CURVE, 0, SUPPLY]]),
      ...["A", "B", "C"].map((o, i) => tx(2, o, [[CURVE, SUPPLY - i * 1e8, SUPPLY - (i + 1) * 1e8], [o, 0, 1e8]])),
    ],
    supply: SUPPLY,
    isWallet,
    complete: true,
  });
  assert.equal(Math.round(scan.bundlePct), 30);
  const holding = launchPart(scan, new Map([["A", 10], ["B", 10], ["C", 10]]));
  const sold = launchPart(scan, new Map([["Z", 5]]));
  assert.ok(holding.flags.includes("Bundled launch"));
  assert.ok((holding.score ?? 100) < (sold.score ?? 0));
  assert.ok(sold.notes.some((n) => n.includes("out of the top holders")));
  const clean = launchPart({ ...scan, bundle: [], bundlePct: 0 }, null);
  assert.equal(clean.score, 100);
});

test("past coins: parse RugCheck creatorTokens and judge dead ones", () => {
  const raw = [
    { mint: "So11111111111111111111111111111111111111112", createdAt: "2026-11-01T00:00:00Z" },
    "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    { mint: "bad" },
    { mint: MINT },
  ];
  const rows = pastMints(raw, MINT);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].mint, "So11111111111111111111111111111111111111112");
  const now = Date.parse("2026-12-02T00:00:00Z");
  const old = now - 3 * 86_400_000;
  assert.equal(isDead({ mint: "x", marketCap: 3_000, liquidity: 500, createdAt: old, found: true }, now), true);
  assert.equal(isDead({ mint: "x", marketCap: 3_000, liquidity: 500, createdAt: now - 3_600_000, found: true }, now), false);
  assert.equal(isDead({ mint: "x", marketCap: 0, liquidity: 0, createdAt: old, found: false }, now), true);
  assert.equal(isDead({ mint: "x", marketCap: 80_000, liquidity: 9_000, createdAt: old, found: true }, now), false);
});

test("dev history penalty", () => {
  const now = Date.parse("2026-12-02T00:00:00Z");
  const old = now - 5 * 86_400_000;
  const dead = (i: number) => ({ mint: `d${i}`, marketCap: 1000, liquidity: 0, createdAt: old, found: true });
  const serial = devHistory(DEV, [dead(1), dead(2), dead(3), dead(4), { mint: "ok", marketCap: 2e6, liquidity: 1e5, createdAt: old, found: true }], 9, false, now);
  assert.equal(serial.checked, 5);
  assert.equal(serial.dead, 4);
  assert.equal(serial.total, 9);
  const penalty = devHistoryPenalty(serial);
  assert.ok(penalty.flags.includes("Dev's past coins died"));
  assert.equal(penalty.cap, 45);
  assert.ok(penalty.notes.some((n) => n.startsWith("Best earlier coin")));
  assert.ok(devHistoryPenalty({ ...serial, ruggedFlag: true }).flags.includes("Dev rugged before"));
  assert.equal(devHistoryPenalty(devHistory(DEV, [], 0)).minus, 0);
  assert.equal(devHistoryPenalty(null).notes.length, 0);
});
