import { test } from "node:test";
import assert from "node:assert/strict";
import {
  curveStats,
  dailyFromEquity,
  fillDays,
  hitFromAddress,
  parseBacktest,
  parseCopyTopProfile,
  parseHyperliquid,
  parseRef,
  parseSearch,
  parseTape,
  parseTrackerProfile,
  refKey,
} from "./platform-profile-core.ts";
import { cleanPlatformInput, parseHyperliquidBoard } from "./platform-board-core.ts";
import { cleanRule, sourceKindText, sourceText } from "./copy-trade-core.ts";

const AT = Date.parse("2026-12-22T04:15:00Z");
const WALLET = "3azG8rmtPnNUz77a6UqBKt1ykpk3JQpLLNTaoXW31b34";
const HL = "0xcf90cfecf74e631feea816d02e757c0c8e895c0e";
const COIN = "5kMez1eEsZ8FVTaukwrn2vyuGLEXGBCpfK5SRkqPpump";

// Shapes below are copied from real copy.top answers (2026-12-22).
const profile = {
  as_of: "2026-12-22T04:13:21.601Z",
  trader: {
    handle: "pf_fe663babfebd",
    name: "cupsey",
    platforms: ["pumpfun"],
    pnl: 42896,
    realized: 42896,
    unrealized: -20395,
    roi: 0.237,
    winRate: 0.41,
    closed: 3336,
    fairPlay: "flagged",
    badges: [{ label: "flipper", tone: "loss", detail: "59% of trades sold within 10 min" }],
    followers: 721884,
    copiers: 62,
    holdMin: 6,
    openN: 411,
    url: "https://copy.top/t/pf_fe663babfebd?utm_source=mcp",
  },
  open_positions: [
    { chain: "solana", openedAt: "2026-12-20T23:51:36.766Z", pnlUsd: null, ret: 8.103, symbol: "Cheese", token: COIN, valueUsd: 9334 },
    { chain: "bnb", dead: true, openedAt: null, pnlUsd: null, ret: -1, symbol: "MRV", token: "0xb20000000000000000000065ed91aad9b9c8a833", valueUsd: 0 },
  ],
  latest_trades: [
    { at: "2026-12-22T04:01:13.033Z", chain: "solana", mcap: 1033, side: "sell", symbol: "HEDGEHOG", token: COIN, usd: 41 },
    { at: "not a date", chain: "solana", side: "buy", symbol: "X", token: COIN, usd: 1 },
  ],
  theses: [{ id: "pumpfun:1", at: "2026-12-16T21:57:57.785Z", chain: "solana", symbol: "TOKEN", text: "good coin", sinceRet: -0.488, sinceUsd: -342, entryMcap: 13930, mcap: 3348, token: COIN }],
};
const backtest = {
  size_usd: 100,
  delay_s: 5,
  positions: 500,
  pnl_usd: -7341.02,
  roi: -0.1468,
  trader_roi_same_positions: 0.0442,
  win_rate: 0.138,
  max_drawdown_usd: 7429.01,
  capped: "the 500 most recent closed positions only",
  equity_by_day: [
    { day: "2026-12-18", pnl_usd: -165.97 },
    { day: "2026-12-19", pnl_usd: -3075.79 },
    { day: "2026-12-21", pnl_usd: -7341.02 },
  ],
  delay_cost_usd: 20848.1,
  best: [{ chain: "solana", closed_at: "2026-12-20T20:38:45.538Z", pnl_usd: 1958.12, symbol: "PepeMemes", token: COIN }],
  worst: [{ chain: "solana", closed_at: "2026-12-20T12:28:35.527Z", pnl_usd: -88.62, symbol: "MUSK1000", token: COIN }],
};

test("a pump.fun profile: headline is their realized P&L, the curve is the copy simulation", () => {
  const p = parseCopyTopProfile("pumpfun", profile, backtest, AT);
  assert.ok(p);
  assert.equal(p.name, "cupsey");
  assert.equal(p.realized30, 42896);
  assert.equal(p.curve?.kind, "copy");
  assert.match(p.curve?.note ?? "", /Simulated/);
  assert.deepEqual(p.curve?.days.map((d) => [d.day, Math.round(d.pnl)]), [["2026-12-18", -166], ["2026-12-19", -2910], ["2026-12-20", 0], ["2026-12-21", -4265]]);
  assert.equal(Math.round(p.curve?.days.reduce((s, d) => s + d.pnl, 0) ?? 0), -7341, "daily results add up to the simulation's total");
  assert.equal(Math.round((p.top[0].ret ?? 0) * 100), 1958);
  assert.equal(p.open[1].chain, "bsc", "copy.top's bnb is DexScreener's bsc");
  assert.equal(p.open[1].dead, true);
  assert.equal(p.trades.length, 1, "a row with no valid time is dropped");
  assert.equal(p.theses[0].text, "good coin");
  assert.equal(p.badges[0].tone, "bad");
  assert.equal(p.fairPlay, "flagged");
  assert.equal(p.url, "https://copy.top/t/pf_fe663babfebd");
});

test("a profile still parses without the simulation, and junk doesn't", () => {
  const p = parseCopyTopProfile("fomo", profile, null, AT);
  assert.equal(p?.curve, null);
  assert.equal(p?.sim, null);
  assert.deepEqual(p?.top, []);
  assert.equal(parseCopyTopProfile("fomo", { error: "x" }, null), null);
  assert.equal(parseCopyTopProfile("fomo", null, null), null);
  assert.equal(parseBacktest({ positions: 0, pnl_usd: 0 }), null);
});

test("Hyperliquid: net daily P&L, perps positions and closes", () => {
  const p = parseHyperliquid(
    HL,
    {
      profile: { accountValue: 12502894, displayName: null, metrics: { roi30d: 1.0069, winRate: 0.56, profitFactor: 10, maxDd30dPct: 32.5, medianHoldMin: 9113, tags: ["whale", "swing"] }, windows: [{ window: "30d", pnl: 6579886, volume: 86492580 }] },
      live: { positions: [{ coin: "BTC", entryPx: 43770, leverage: 15, liquidationPx: 57218.1, positionValue: 26251108, size: -572.19, unrealizedPnl: -1206159.6 }] },
    },
    { daily: [{ day: "2026-12-20", pnl_usd: 1000, trading_costs_usd: 50, funding_usd: 25 }, { day: "2026-12-18", pnl_usd: -10, trading_costs_usd: 0, funding_usd: 0 }] },
    { pnl_7d_usd: 5, pnl_30d_usd: 9, closes: 3, win_rate_pct: 25.3, best: [{ coin: "BTC", dir: "Close Short", pnl_usd: 100, size_usd: 900, t: 1797605236519 }], latest: [{ coin: "ZEC", dir: "Close Long", pnl_usd: -4, size_usd: 100, t: 1797605236519 }] },
    AT,
  );
  assert.ok(p);
  assert.deepEqual(p.curve?.days, [{ day: "2026-12-18", pnl: -10 }, { day: "2026-12-19", pnl: 0 }, { day: "2026-12-20", pnl: 975 }, { day: "2026-12-21", pnl: 0 }]);
  assert.equal(p.curve?.kind, "realized");
  assert.equal(p.open[0].detail, "Short 15x · entry $43,770 · liq $57,218");
  assert.equal(p.top[0].ret, 0.1, "a short's money in is what it closed at plus the gain");
  assert.equal(p.trades[0].label, "Close Long");
  assert.equal(p.trades[0].side, "sell");
  assert.equal(p.winRate, 0.253);
  assert.equal(parseHyperliquid(HL, { error: "x" }, null, null), null);
});

test("Axiom: daily P&L, open and closed positions from Solana Tracker", () => {
  const position = (over: object) => ({ token: COIN, pnl: { realized: 0, unrealized: 0 }, invested: 100, proceeds: 0, current: { value: 0, costBasis: 0 }, counts: { buys: 1, sells: 0 }, timing: { firstBuy: AT, holdTimeSecs: 600 }, meta: { symbol: "WIF" }, ...over });
  const perf = { identity: { name: "Big", avatar: "javascript:alert(1)" }, totals: { volume: 5000 }, days: [{ date: "2026-12-10", realizedPnl: 40 }, { date: "2026-12-21", realizedPnl: -15 }] };
  const win = position({ pnl: { realized: 60, unrealized: 0 }, proceeds: 160, counts: { buys: 1, sells: 1 } });
  const loss = position({ pnl: { realized: -20, unrealized: 0 }, counts: { buys: 1, sells: 2 } });
  const holding = { positions: [position({ current: { value: 150, costBasis: 100 }, pnl: { realized: 0, unrealized: 50 } })] };
  const p = parseTrackerProfile(WALLET, perf, { positions: [win, loss] }, holding, [], AT);
  // A full list is only the wallet's best trades: no win rate, count or hold time is made up from it.
  const busy = parseTrackerProfile(WALLET, perf, { positions: Array.from({ length: 100 }, () => win) }, null, [], AT);
  assert.deepEqual([busy?.winRate, busy?.closed, busy?.holdMin, busy?.openCount], [null, null, null, null]);
  assert.equal(busy?.closedPositions.length, 100);
  // A cut-off list of holdings still comes with the wallet-wide count.
  const held = position({ current: { value: 5, costBasis: 4 }, pnl: { realized: 0, unrealized: 1 } });
  assert.equal(parseTrackerProfile(WALLET, perf, null, { positions: Array.from({ length: 50 }, () => held), stats: { holding: 704, filtered: 412 } }, [], AT)?.openCount, 412);
  assert.ok(p);
  assert.equal(p.avatar, null, "only https pictures");
  assert.equal(p.realized7, -15);
  assert.equal(p.realized30, 25);
  assert.equal(p.open.length, 1);
  assert.equal(p.open[0].ret, 0.5);
  assert.equal(p.closed, 2);
  assert.equal(p.winRate, 0.5);
  assert.equal(p.top[0].ret, 0.6);
  assert.equal(p.holdMin, 10);
  assert.equal(p.curve?.days.at(-1)?.day, "2026-12-22");
  assert.equal(parseTrackerProfile(WALLET, {}, null, null, [], AT), null);
});

test("day helpers", () => {
  assert.deepEqual(fillDays([{ day: "bad", pnl: 1 }, { day: "2026-99-99", pnl: 1 }, { day: "2026-12-01", pnl: Number.NaN }]), []);
  assert.deepEqual(dailyFromEquity([{ day: "2026-12-02", pnl: 5 }, { day: "2026-12-01", pnl: 2 }]), [{ day: "2026-12-01", pnl: 2 }, { day: "2026-12-02", pnl: 3 }]);
  const s = curveStats([{ day: "a", pnl: 10 }, { day: "b", pnl: -4 }, { day: "c", pnl: -3 }, { day: "d", pnl: 0 }]);
  assert.deepEqual([s.total, s.best?.day, s.worst?.day, s.green, s.red, s.drawdown], [3, "a", "b", 1, 2, 7]);
});

test("refs", () => {
  assert.deepEqual(parseRef("fomo:FarMinorTrout"), { platform: "fomo", id: "FarMinorTrout" });
  assert.equal(refKey({ platform: "axiom", id: WALLET }), `axiom:${WALLET}`);
  for (const bad of ["fomo:", "fomo:..", "fomo:a/b", "fomo:a?b", "axiom:short", "hyperliquid:0x12", "gmgn:x", "abcdef123456", null, 4]) assert.equal(parseRef(bad), null, String(bad));
  assert.equal(hitFromAddress(HL)?.platform, "hyperliquid");
  assert.equal(hitFromAddress(WALLET)?.platform, "axiom");
  assert.equal(hitFromAddress("cupsey"), null);
  assert.deepEqual(parseSearch({ traders: [{ handle: "cupsey", name: "Cupsey", platforms: ["fomo"] }, { handle: "../x", platforms: ["fomo"] }, { handle: "y", platforms: ["other"] }] }), [{ platform: "fomo", id: "cupsey", name: "Cupsey" }]);
});

test("tape: one trader's new trades, oldest first, each with its own ref", () => {
  const row = { at: "2026-12-22T04:15:31.712Z", chain: "solana", handle: "a", side: "buy", symbol: "M", token: COIN, usd: 444 };
  const tape = parseTape({ trades: [row, row, { ...row, at: "2026-12-22T04:15:00Z", side: "sell" }, { ...row, handle: "b" }, { ...row, at: "2026-12-22T04:00:00Z" }] }, "a", Date.parse("2026-12-22T04:10:00Z"));
  assert.deepEqual(tape.map((t) => t.side), ["sell", "buy", "buy"]);
  assert.equal(new Set(tape.map((t) => t.ref)).size, 3);
  assert.deepEqual(parseTape({ code: "key_required" }, "a", 0), []);
});

test("Hyperliquid board and platform copy rules", () => {
  const rows = parseHyperliquidBoard({ traders: [{ address: HL, pnl: 5, roi: 0.1, winRate: 0.5, style: "swing" }, { address: "nope", pnl: 9 }] });
  assert.deepEqual(rows.map((r) => [r.rank, r.id, r.realized, r.tag]), [[1, HL, 5, "swing"]]);
  assert.equal(cleanPlatformInput({ platform: "hyperliquid" }).platform, "hyperliquid");
  const rule = cleanRule({ sourceKind: "platform", sourceId: "pumpfun:pf_fe663babfebd", amount: 25 });
  assert.equal(rule?.sourceKind, "platform");
  assert.equal(sourceKindText(rule!), "pump.fun trader");
  assert.equal(sourceText(rule!), "pf_fe663babfebd");
  for (const sourceId of ["hyperliquid:0x1", "fomo:../x", "fomo:..", "x"]) assert.equal(cleanRule({ sourceKind: "platform", sourceId, amount: 25 }), null);
});

test("the extra detail: worst trades, delay cost, entry market caps, perps by market", () => {
  const p = parseCopyTopProfile("pumpfun", profile, backtest, AT)!;
  assert.equal(p.worst[0].symbol, "MUSK1000");
  assert.equal(Math.round((p.worst[0].ret ?? 0) * 100), -89);
  assert.equal(p.sim?.delayCost, 20848.1);
  assert.equal(p.theses[0].entryCap, 13930);
  assert.equal(p.trades[0].capAtTrade, true);
  assert.equal(p.perps, null);
  const hl = parseHyperliquid(
    HL,
    { profile: { metrics: { longShare: 0.08, leverageUsual: 1.1 } }, live: { positions: [] } },
    { daily: [], totals: { trading_costs_usd: 37935, funding_usd: 126646, liquidations: 0 } },
    { by_coin: [{ coin: "BTC", closes: 127, pnl_usd: 10403511, win_rate_pct: 100 }], worst: [{ coin: "BTC", dir: "Close Short", pnl_usd: 3.16, size_usd: 11, t: 1796721623626 }] },
    AT,
  )!;
  assert.deepEqual(hl.perps?.coins, [{ coin: "BTC", closes: 127, pnl: 10403511, winRate: 1 }]);
  assert.equal(hl.perps?.fees, 37935);
  // Their "worst" was still a win, so there is no loser to show.
  assert.equal(hl.worst.length, 0);
});
