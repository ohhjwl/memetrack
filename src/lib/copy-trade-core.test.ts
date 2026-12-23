import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanRule,
  curveLiquidity,
  defaultRule,
  exitPrices,
  planCopyBuy,
  planCopySell,
  rawSize,
  sizeText,
  soldShare,
  utcDayStart,
  walletFromText,
  type CopyRule,
  type SourceTrade,
} from "./copy-trade-core.ts";

const NOW = Date.UTC(2026, 11, 2, 18, 0, 0);
const WALLET = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";

function rule(patch: Partial<CopyRule> = {}): CopyRule {
  return { ...defaultRule("paper"), id: "r1", sourceKind: "wallet", sourceId: WALLET, label: "", createdAt: 0, ...patch };
}

function buy(patch: Partial<SourceTrade> = {}): SourceTrade {
  return {
    ref: "sig1",
    time: NOW - 30_000,
    side: "buy",
    tokenId: "solana:Coin111111111111111111111111111111111111",
    chain: "solana",
    address: "Coin111111111111111111111111111111111111",
    symbol: "COIN",
    usd: 500,
    price: 0.001,
    marketCap: 400_000,
    liquidity: 40_000,
    fraction: 0,
    ...patch,
  };
}

const ctx = { spentToday: 0, openCoins: [] as string[], solUsd: 200, cash: 10_000, now: NOW };

test("fixed paper size passes when every limit is met", () => {
  assert.deepEqual(planCopyBuy(rule({ amount: 100 }), buy(), ctx), { ok: true, size: 100, usd: 100 });
});

test("ratio sizing follows their buy and is capped", () => {
  const r = rule({ sizeKind: "ratio", ratio: 10, maxPerTrade: 30 });
  assert.equal(rawSize(r, 500, 200), 50);
  assert.deepEqual(planCopyBuy(r, buy(), ctx), { ok: true, size: 30, usd: 30 });
  // Wallet ratio: 10% of $500 = $50 = 0.25 SOL at $200.
  const w = rule({ mode: "wallet", sizeKind: "ratio", ratio: 10, maxPerTrade: 0, dailyCap: 0 });
  const plan = planCopyBuy(w, buy(), ctx);
  assert.equal(plan.ok && plan.size, 0.25);
  assert.equal(plan.ok && plan.usd, 50);
});

test("daily cap trims, then blocks", () => {
  const r = rule({ amount: 100, dailyCap: 250 });
  assert.deepEqual(planCopyBuy(r, buy(), { ...ctx, spentToday: 200 }), { ok: true, size: 50, usd: 50 });
  assert.deepEqual(planCopyBuy(r, buy(), { ...ctx, spentToday: 250 }), { ok: false, reason: "daily limit reached" });
});

test("filters skip with a reason a person can read", () => {
  const r = rule({ minSourceUsd: 1000 });
  assert.equal(planCopyBuy(r, buy(), ctx).ok, false);
  assert.match((planCopyBuy(r, buy(), ctx) as { reason: string }).reason, /under \$1K/);
  assert.match((planCopyBuy(rule({ minLiquidity: 50_000 }), buy(), ctx) as { reason: string }).reason, /liquidity/);
  assert.match((planCopyBuy(rule({ maxMcap: 100_000 }), buy(), ctx) as { reason: string }).reason, /market cap over/);
  assert.match((planCopyBuy(rule({ minMcap: 1_000_000 }), buy(), ctx) as { reason: string }).reason, /market cap under/);
  assert.match((planCopyBuy(rule(), buy({ time: NOW - 11 * 60_000 }), ctx) as { reason: string }).reason, /too late/);
  assert.match((planCopyBuy(rule({ enabled: false }), buy(), ctx) as { reason: string }).reason, /paused/);
});

test("one buy per coin and max open coins", () => {
  const id = buy().tokenId;
  assert.match((planCopyBuy(rule(), buy(), { ...ctx, openCoins: [id] }) as { reason: string }).reason, /already holding/);
  assert.equal(planCopyBuy(rule({ oncePerCoin: false }), buy(), { ...ctx, openCoins: [id] }).ok, true);
  assert.match((planCopyBuy(rule({ maxOpen: 2 }), buy(), { ...ctx, openCoins: ["a", "b"] }) as { reason: string }).reason, /2 open copies/);
  // Adding to a coin already held doesn't count as a new open coin.
  assert.equal(planCopyBuy(rule({ maxOpen: 1, oncePerCoin: false }), buy(), { ...ctx, openCoins: [id] }).ok, true);
});

test("paper copies are capped at cash and need $5", () => {
  assert.deepEqual(planCopyBuy(rule({ amount: 100 }), buy(), { ...ctx, cash: 40.5 }), { ok: true, size: 40.5, usd: 40.5 });
  assert.deepEqual(planCopyBuy(rule({ amount: 100 }), buy(), { ...ctx, cash: 3 }), { ok: false, reason: "not enough paper cash" });
});

test("wallet copies are Solana only", () => {
  const r = rule({ mode: "wallet", amount: 0.1 });
  assert.equal(planCopyBuy(r, buy({ chain: "base", tokenId: "base:0xabc" }), ctx).ok, false);
  assert.deepEqual(planCopyBuy(r, buy(), ctx), { ok: true, size: 0.1, usd: 20 });
});

test("sells mirror their share, only when something was copied", () => {
  assert.equal(planCopySell(rule(), { side: "sell", fraction: 0.5 }, 10), 0.5);
  assert.equal(planCopySell(rule(), { side: "sell", fraction: 0.97 }, 10), 1);
  assert.equal(planCopySell(rule(), { side: "sell", fraction: 0 }, 10), 1);
  assert.equal(planCopySell(rule(), { side: "sell", fraction: 0.5 }, 0), 0);
  assert.equal(planCopySell(rule({ copySells: false }), { side: "sell", fraction: 0.5 }, 10), 0);
  assert.equal(soldShare(25, 75), 0.25);
  assert.equal(soldShare(100, 0), 1);
  assert.equal(soldShare(0, 10), 0);
});

test("exit prices and labels", () => {
  assert.deepEqual(exitPrices({ stopLossPct: 30, takeProfitPct: 100 }, 1), { stop: 0.7, take: 2 });
  assert.deepEqual(exitPrices({ stopLossPct: 0, takeProfitPct: 0 }, 1), { stop: 0, take: 0 });
  assert.equal(sizeText(rule({ amount: 100 })), "$100 per buy");
  assert.equal(sizeText(rule({ mode: "wallet", sizeKind: "ratio", ratio: 10, maxPerTrade: 0.5 })), "10% of their buy, max 0.5 SOL");
  assert.equal(utcDayStart(NOW), Date.UTC(2026, 11, 2));
});

test("cleanRule validates sources and clamps numbers", () => {
  assert.equal(cleanRule({ sourceKind: "wallet", sourceId: "nope", amount: 100 }), null);
  assert.equal(cleanRule({ sourceKind: "trader", sourceId: "abcdef123456", amount: 2 }), null);
  const ok = cleanRule({ sourceKind: "trader", sourceId: "abcdef123456", amount: 99999, stopLossPct: 400, label: "<b>Big</b> guy" });
  assert.ok(ok);
  assert.equal(ok.amount, 5000);
  assert.equal(ok.stopLossPct, 95);
  assert.equal(ok.label, "bBig/b guy");
  assert.equal(ok.mode, "paper");
  const wallet = cleanRule({ sourceKind: "wallet", sourceId: WALLET, mode: "wallet", amount: 0.05 });
  assert.equal(wallet?.mode, "wallet");
  assert.equal(cleanRule({ sourceKind: "wallet", sourceId: WALLET, sizeKind: "ratio", ratio: 0 }), null);
});

test("bonding curve liquidity follows from the market cap", () => {
  // A new coin (about 28 SOL of market cap) has next to nothing in the curve, a full one 85 SOL a side.
  assert.ok(curveLiquidity(28 * 150, 150) < 50);
  assert.ok(Math.abs(curveLiquidity(410 * 150, 150) - 85 * 2 * 150) < 300);
  assert.equal(curveLiquidity(1e9, 150), 85 * 2 * 150);
  assert.equal(curveLiquidity(0, 150), 0);
  assert.equal(curveLiquidity(5000, 0), 0);
});

test("a coin nobody lists yet is skipped with the real reason", () => {
  const plan = planCopyBuy(rule(), buy({ price: 0, marketCap: 0, liquidity: 0 }), ctx);
  assert.deepEqual(plan, { ok: false, reason: "no market data for this coin yet" });
});

test("wallet from an address or a profile link", () => {
  assert.equal(walletFromText(` ${WALLET} `), WALLET);
  assert.equal(walletFromText(`https://pump.fun/profile/${WALLET}?tab=coins`), WALLET);
  assert.equal(walletFromText(`solscan.io/account/${WALLET}#transfers`), WALLET);
  assert.equal(walletFromText(`https://gmgn.ai/sol/address/abc_${WALLET}`), WALLET);
  // A coin page or a user name isn't a wallet.
  for (const bad of [`https://pump.fun/coin/${WALLET}`, "https://pump.fun/profile/ansem", `https://evil.example/profile/${WALLET}`, "", "0xabc"]) assert.equal(walletFromText(bad), null);
});
