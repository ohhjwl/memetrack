import { test } from "node:test";
import assert from "node:assert/strict";
import {
  compactUsd,
  isTradeId,
  multipleText,
  ordinalRank,
  parsePeriod,
  periodImagePath,
  periodInfo,
  periodSharePath,
  periodTotals,
  shareImagePath,
  sharePath,
  shareText,
  signedPct,
  signedUsd,
  tradeFigures,
  tradeImagePath,
  tradePath,
  tradePct,
  tradeShareText,
  xIntentUrl,
} from "./share-card-core.ts";

test("tradePct is return on cost", () => {
  // Bought for $100, sold for $250: +$150, +150%.
  assert.equal(tradePct(150, 250), 150);
  assert.equal(tradePct(-40, 60), -40);
  assert.equal(tradePct(5, 5), 0);
});

test("signed formatting", () => {
  assert.equal(signedPct(12.345), "+12.3%");
  assert.equal(signedPct(-3), "-3.0%");
  assert.equal(signedPct(1234.5), "+1,235%");
  assert.equal(signedUsd(1520.5), "+$1,520.50");
  assert.equal(signedUsd(-2), "-$2.00");
  assert.equal(signedUsd(250_000), "+$250K");
});

test("rank label", () => {
  assert.equal(ordinalRank(3), "#3");
  assert.equal(ordinalRank(null), "Unranked");
});

test("paths use the public id only", () => {
  assert.equal(sharePath("0123456789ab"), "/s/0123456789ab");
  assert.equal(shareImagePath("0123456789ab", 7), "/api/share-image/0123456789ab?v=7");
});

test("share text and X link", () => {
  const text = shareText({ rank: 4, returnPct: 18.2, best: { symbol: "WIF", pnl: 900, pct: 212 } });
  assert.equal(text, "+18.2% on my MemeTrack paper account, ranked #4. Best trade: $WIF +212%.");
  assert.equal(shareText({ rank: null, returnPct: -2, best: null }), "-2.0% on my MemeTrack paper account.");
  const link = new URL(xIntentUrl(text, "https://www.memetrack.lol/s/0123456789ab"));
  assert.equal(link.host, "x.com");
  assert.equal(link.searchParams.get("text"), text);
  assert.equal(link.searchParams.get("url"), "https://www.memetrack.lol/s/0123456789ab");
});

test("periods parse and label", () => {
  assert.equal(parsePeriod("7d"), "7d");
  assert.equal(parsePeriod("nope"), "all");
  assert.equal(parsePeriod(undefined), "all");
  assert.equal(periodInfo("1d").label, "24H");
});

test("trade ids are positive integers only", () => {
  assert.equal(isTradeId("42"), true);
  assert.equal(isTradeId("0"), false);
  assert.equal(isTradeId("4a"), false);
  assert.equal(isTradeId(42), false);
});

test("period totals use return on cost", () => {
  // Two sells: +$150 on $100 cost, -$50 on $100 cost.
  const totals = periodTotals([
    { pnl: 150, usd: 250 },
    { pnl: -50, usd: 50 },
  ]);
  assert.equal(totals.pnl, 100);
  assert.equal(totals.pct, 50);
  assert.equal(totals.winRate, 50);
  assert.equal(periodTotals([]).winRate, null);
});

test("trade figures from a sell row", () => {
  // Sold 1,000,000 tokens at $0.0003 for $300 with +$200 P&L: cost $100, entry $0.0001.
  const f = tradeFigures({ usd: 300, pnl: 200, qty: 1_000_000, price: 0.0003, supply: 1_000_000_000 });
  assert.equal(f.cost, 100);
  assert.equal(f.pct, 200);
  assert.equal(f.multiple, 3);
  assert.ok(Math.abs(f.entryPrice - 0.0001) < 1e-12);
  assert.ok(Math.abs(f.entryMc - 100_000) < 1e-6);
  assert.ok(Math.abs(f.exitMc - 300_000) < 1e-6);
  assert.equal(tradeFigures({ usd: 300, pnl: 200, qty: 1, price: 300 }).entryMc, 0);
});

test("compact and multiple formatting", () => {
  assert.equal(compactUsd(45_200), "$45.2K");
  assert.equal(compactUsd(1_200_000), "$1.20M");
  assert.equal(compactUsd(0), "—");
  assert.equal(multipleText(3.123), "3.12x");
  assert.equal(multipleText(12.34), "12.3x");
  assert.equal(multipleText(0), "");
});

test("share paths", () => {
  assert.equal(tradePath("abcdef123456", "99"), "/s/abcdef123456/99");
  assert.equal(periodSharePath("abcdef123456", "all"), "/s/abcdef123456");
  assert.equal(periodSharePath("abcdef123456", "7d"), "/s/abcdef123456?p=7d");
  assert.equal(periodImagePath("abcdef123456", "7d", 5), "/api/share-image/abcdef123456?p=7d&v=5");
  assert.equal(tradeImagePath("abcdef123456", "9"), "/api/share-image/trade/abcdef123456/9");
});

test("trade share text", () => {
  const text = tradeShareText({ open: false, symbol: "WIF", pct: 212, multiple: 3.12, entryMc: 45_000, exitMc: 140_000 });
  assert.equal(text, "Closed $WIF for +212% (3.12x) on MemeTrack paper. Bought at $45.0K MC, sold at $140K.");
  assert.equal(tradeShareText({ open: true, symbol: "BONK", pct: 12, multiple: 1.12, entryMc: 0, exitMc: 0 }), "Holding $BONK at +12.0% on MemeTrack paper.");
});
