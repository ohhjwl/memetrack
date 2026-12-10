import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ageText,
  cleanText,
  coinDescription,
  coinImagePath,
  coinPagePath,
  coinTitle,
  compact,
  parseCoinPage,
  pctText,
  priceText,
  type CoinPageData,
} from "./coin-page-core.ts";

const MINT = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const EVM = "0xABCDEFabcdef0123456789abcdef0123456789AB";

test("chain and address parsing", () => {
  assert.deepEqual(parseCoinPage("solana", MINT), { chain: "solana", address: MINT });
  assert.deepEqual(parseCoinPage("SOL", MINT), { chain: "solana", address: MINT });
  assert.deepEqual(parseCoinPage("bnb", EVM), { chain: "bsc", address: EVM.toLowerCase() });
  assert.deepEqual(parseCoinPage("solana", `${MINT}.png`), { chain: "solana", address: MINT });
  assert.equal(parseCoinPage("solana", "0xabc"), null);
  assert.equal(parseCoinPage("base", MINT), null);
  assert.equal(parseCoinPage("tron", MINT), null);
  assert.equal(parseCoinPage(undefined, MINT), null);
});

test("paths", () => {
  assert.equal(coinPagePath("solana", MINT), `/c/solana/${MINT}`);
  assert.equal(coinImagePath("base", "0xab", "x1"), "/api/share-image/coin/base/0xab.png?v=x1");
  assert.equal(coinImagePath("base", "0xab"), "/api/share-image/coin/base/0xab.png");
});

test("number text", () => {
  assert.equal(compact(1_234_000_000), "$1.23B");
  assert.equal(compact(45_600), "$45.6K");
  assert.equal(compact(0), "—");
  assert.equal(priceText(0.00001234), "$0.00001234");
  assert.equal(priceText(2.5), "$2.5");
  assert.equal(pctText(12.345), "+12.3%");
  assert.equal(pctText(-150), "-150%");
  assert.equal(pctText(0), "0.0%");
  const now = Date.parse("2026-12-10T12:00:00Z");
  assert.equal(ageText(now - 5 * 60_000, now), "5m");
  assert.equal(ageText(now - 3 * 3_600_000, now), "3h");
  assert.equal(ageText(null, now), "—");
});

test("coin text is cleaned", () => {
  assert.equal(cleanText("<b>dog\nwif</b>", 40), "bdog wif/b");
  assert.equal(cleanText("a".repeat(30), 10), "aaaaaaaaa…");
});

test("title and description", () => {
  const coin: CoinPageData = {
    id: `solana:${MINT}`,
    chain: "solana",
    address: MINT,
    symbol: "WIF",
    name: "dogwifhat",
    image: null,
    price: 1.25,
    marketCap: 1.25e9,
    liquidity: 4e6,
    volume: 9e6,
    change: { m5: 0, h1: 0, h6: 0, h24: 8.4 },
    buys24: 0,
    sells24: 0,
    dex: "raydium",
    pairUrl: "",
    created: null,
  };
  assert.equal(coinTitle(coin), "$WIF price $1.25 · MC $1.25B · MemeTrack");
  assert.match(coinDescription(coin), /dogwifhat \(\$WIF\) on Solana: \+8\.4% in 24h/);
  assert.equal(coinTitle(null), "Coin not found · MemeTrack");
});
