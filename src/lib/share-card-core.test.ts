import { test } from "node:test";
import assert from "node:assert/strict";
import { ordinalRank, shareImagePath, sharePath, shareText, signedPct, signedUsd, tradePct, xIntentUrl } from "./share-card-core.ts";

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
