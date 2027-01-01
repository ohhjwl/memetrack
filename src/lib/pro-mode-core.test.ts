import assert from "node:assert/strict";
import { test } from "node:test";
import { bracketLegs, bracketOutcome, bracketProblem, DEFAULT_BRACKET } from "./bracket-core.ts";
import { packBubbles } from "./bubble-core.ts";
import { findCoins } from "./ca-detect-core.ts";
import { DEFAULT_PRO, gridCells, readPro, swapCell } from "./desk-mode-core.ts";
import { afterTurn, dcaProblem, dcaTurns, outOfBounds, sellSlice, startRun, type DcaPlan } from "./fast-dca-core.ts";
import { cleanSignedTx, cleanTip, MAX_JITO_TIP } from "./jito-core.ts";
import { coinSignals, mergeSignals, volumePace } from "./pro-signals-core.ts";
import { mergeTape, parseTape, passesTape, tapeTags, tapeTotals, volumeDelta, type TapeRow } from "./pro-tape-core.ts";
import type { Token } from "./market.ts";

const MINT = "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump";

test("a device starts in Lite, and junk storage never breaks it", () => {
  for (const raw of [null, "", "{", "[]", '"x"', '{"mode":"x","grid":9,"cells":[1],"lower":"no","jitoTip":-1}']) assert.equal(readPro(raw).mode, "lite");
  assert.deepEqual(readPro(null), DEFAULT_PRO);
  assert.deepEqual(readPro(JSON.stringify({ ...DEFAULT_PRO, mode: "pro", grid: 4, cells: ["solana:a"] })), { ...DEFAULT_PRO, mode: "pro", grid: 4, cells: ["solana:a"] });
  assert.deepEqual(readPro('{"chartTypes":["renko","footprint","nope"],"overlays":["vwap","x"],"box":3}'), { ...DEFAULT_PRO, chartTypes: ["renko", "candles", "candles", "candles"], overlays: ["vwap"] });
  assert.equal(readPro('{"jitoTip":999999999}').jitoTip, DEFAULT_PRO.jitoTip);
});

test("the chart grid never repeats a coin, and a clicked chart trades places", () => {
  assert.deepEqual(gridCells("a", ["b", "a"], ["b", "c", "d"], 4), ["a", "b", "c", "d"]);
  assert.deepEqual(gridCells("a", [], ["b"], 1), ["a"]);
  assert.deepEqual(gridCells("c", swapCell(["a", "b", "c", "d"], "a", "c"), ["z"], 4), ["c", "b", "a", "d"]);
});

test("bracket: 50% at +100%, 25% at +300%, stop 15%", () => {
  assert.equal(bracketProblem(DEFAULT_BRACKET), "");
  const paper = bracketLegs(DEFAULT_BRACKET, 2, false);
  assert.deepEqual(paper.map((leg) => [leg.kind, leg.price, leg.fraction, leg.trailPct]), [["limit", 4, 0.5, null], ["limit", 8, 0.25, null], ["stop", 1.7, 1, 15]]);
  // A wallet sells a share of what's left, so the second quarter is half of the remaining half.
  assert.deepEqual(bracketLegs(DEFAULT_BRACKET, 2, true).map((leg) => leg.fraction), [0.5, 0.5, 1]);
  const { best, worst } = bracketOutcome(DEFAULT_BRACKET);
  assert.ok(Math.abs(best - (0.5 * 2 + 0.25 * 4 + 0.25 * 0.85)) < 1e-9 && Math.abs(worst - 0.85) < 1e-9);
});

test("bracket refuses plans that can't be placed", () => {
  const none = { kind: "none" } as const;
  assert.match(bracketProblem({ tiers: [], stop: none }), /Add a take profit/);
  assert.match(bracketProblem({ tiers: [{ gain: 50, share: 80 }, { gain: 90, share: 40 }], stop: none }), /120%/);
  assert.match(bracketProblem({ tiers: [{ gain: 50, share: 10 }, { gain: 50, share: 10 }], stop: none }), /same gain/);
  assert.match(bracketProblem({ tiers: [], stop: { kind: "fixed", pct: 95 } }), /between 1% and 90%/);
  assert.deepEqual(bracketLegs(DEFAULT_BRACKET, 0, false), []);
});

const plan: DcaPlan = { side: "buy", fill: "wallet", size: 0.2, everySec: 30, forMin: 10, minMc: 0, maxMc: 0 };
test("DCA: 0.2 SOL every 30 seconds for 10 minutes is 20 buys", () => {
  assert.equal(dcaTurns(plan), 20);
  assert.equal(dcaProblem(plan), "");
  assert.match(dcaProblem({ ...plan, everySec: 5 }), /30 seconds/);
  assert.match(dcaProblem({ ...plan, forMin: 180 }), /360 orders/);
  assert.match(dcaProblem({ ...plan, size: 0.001 }), /0.01 SOL/);
  assert.match(dcaProblem({ ...plan, minMc: 5, maxMc: 5 }), /under the highest/);
});

test("DCA sells add up to the share asked for", () => {
  let bag = 1;
  for (let sold = 0; sold < 10; sold += 1) bag -= bag * sellSlice({ size: 50 }, sold, 10);
  assert.ok(Math.abs(bag - 0.5) < 1e-9);
  assert.equal(sellSlice({ size: 100 }, 9, 10), 1);
});

test("DCA keeps its bounds, pauses when told, and ends on time", () => {
  assert.match(outOfBounds({ minMc: 100, maxMc: 0 }, 50), /under/);
  assert.match(outOfBounds({ minMc: 0, maxMc: 100 }, 150), /over/);
  assert.match(outOfBounds({ minMc: 0, maxMc: 100 }, 0), /no market cap/);
  assert.equal(outOfBounds({ minMc: 10, maxMc: 100 }, 50), "");
  let run = startRun({ ...plan, forMin: 1 }, { id: "solana:x", symbol: "X" }, 1_000);
  run = afterTurn(run, { ok: false, reason: "no", pause: true }, 2_000);
  assert.deepEqual([run.status, run.turn, run.skipped], ["paused", 1, 1]);
  run = afterTurn({ ...run, status: "running" }, { ok: true }, 3_000);
  assert.deepEqual([run.status, run.filled], ["done", 1]);
  // A buy that landed after Stop still counts, and never restarts the run.
  assert.equal(afterTurn({ ...run, status: "stopped" }, { ok: true }, 4_000).status, "stopped");
});

test("contracts and tickers are found in any text", () => {
  assert.deepEqual(findCoins(`gm https://pump.fun/coin/${MINT} $wif and $SOL $100`), [{ kind: "solana", value: MINT }, { kind: "ticker", value: "WIF" }]);
  assert.deepEqual(findCoins("0x6982508145454Ce325dDbE47a25d4ec3d2311933 twice 0x6982508145454ce325ddbe47a25d4ec3d2311933").length, 1);
  assert.deepEqual(findCoins("a very ordinary sentence with thisisaverylongwordthatisnotanaddress in it"), []);
  assert.deepEqual(findCoins("So11111111111111111111111111111111111111112"), []);
});

const row = (over: Partial<TapeRow>): TapeRow => ({ id: "1", at: 60_000, side: "buy", usd: 100, amount: 1, price: 1, wallet: "w", tx: "t", ...over });
test("tape: parses, tags, filters and sums", () => {
  assert.deepEqual(parseTape(null, MINT), []);
  assert.deepEqual(parseTape({ data: [{ attributes: null }] }, MINT), []);
  const who = { dev: "dev", insiders: new Set(["in"]), snipers: new Set(["dev"]), mine: new Set(["me"]) };
  assert.deepEqual(tapeTags(row({ wallet: "dev", usd: 6_000 }), who, 0), ["dev", "sniper", "whale"]);
  assert.deepEqual(tapeTags(row({ wallet: "in", usd: 1_500 }), who, 50_000), ["insider", "whale"]);
  assert.equal(passesTape(row({ usd: 50 }), [], "all", 100), false);
  assert.equal(passesTape(row({}), ["dev"], "dev", 0), true);
  assert.deepEqual(mergeTape([row({ id: "a", at: 1 })], [row({ id: "b", at: 2 }), row({ id: "a", at: 1 })]).map((r) => r.id), ["b", "a"]);
  assert.deepEqual(volumeDelta([row({}), row({ side: "sell", usd: 150 }), row({ at: 120_000 })], (s) => s - (s % 60)), [{ time: 60, delta: -50 }, { time: 120, delta: 100 }]);
  assert.equal(tapeTotals([row({}), row({ side: "sell", usd: 300 })]).share, 0.25);
});

test("signals: volume spikes and graduation, first-seen time kept", () => {
  const token = { id: "solana:a", address: "a", chain: "solana", symbol: "A", pair: "p", price: 1, marketCap: 50_000, liquidity: 1, volume: 288_000, volumes: { m5: 8_000, h1: 12_000, h6: 0, h24: 288_000 }, change: { m5: 12, h1: 0, h6: 0, h24: 0 } } as unknown as Token;
  assert.equal(volumePace(token, "m5"), 8);
  assert.equal(volumePace({ volume: 0 } as Token, "m5"), 0);
  const first = coinSignals([token], () => 72, 1_000);
  assert.deepEqual(first.map((s) => s.kind), ["volume", "bonding"]);
  const later = mergeSignals(first, coinSignals([token], () => null, 9_000), 9_000);
  assert.deepEqual(later.map((s) => s.at), [1_000, 1_000]);
  assert.equal(mergeSignals(first, [], 1_000 + 31 * 60_000).length, 0);
});

test("bubbles stay inside the box and never overlap", () => {
  const out = packBubbles([20, 12, 9, 6, 5, 4, 3, 2, 1, 1].map((size, i) => ({ id: String(i), size })), 360, 220);
  assert.equal(out.length, 10);
  for (const a of out) {
    assert.ok(a.x - a.r >= -0.01 && a.x + a.r <= 360.01 && a.y - a.r >= -0.01 && a.y + a.r <= 220.01);
    for (const b of out) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r - 0.01);
  }
});

test("Jito tips are capped and only a signed transaction is relayed", () => {
  assert.equal(cleanTip(MAX_JITO_TIP * 5), MAX_JITO_TIP);
  assert.equal(cleanTip(0), 0);
  assert.equal(cleanTip(NaN), 0);
  assert.equal(cleanSignedTx("nope"), null);
  assert.equal(cleanSignedTx(null), null);
});
