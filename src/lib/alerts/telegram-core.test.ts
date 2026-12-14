import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ChatLimiter,
  cleanCoin,
  coinReply,
  fmtPrice,
  isGoneChatError,
  needsPrivateLink,
  parseBotCommand,
  parseFraction,
  parseUsd,
  pickCoin,
  portfolioReply,
  trendingReply,
  webhookSecretFrom,
} from "./telegram-core.ts";

test("start with a code links", () => {
  assert.deepEqual(parseBotCommand("/start ABCdef123456"), { kind: "link", code: "abcdef123456" });
  assert.deepEqual(parseBotCommand("/start@MemeTrackBot abcdef123456"), { kind: "link", code: "abcdef123456" });
});

test("start without a code resumes", () => {
  assert.deepEqual(parseBotCommand("/start"), { kind: "resume" });
  assert.deepEqual(parseBotCommand("/start x"), { kind: "resume" });
});

test("stop, resume, status, help", () => {
  assert.deepEqual(parseBotCommand("/stop"), { kind: "stop" });
  assert.deepEqual(parseBotCommand("/pause"), { kind: "stop" });
  assert.deepEqual(parseBotCommand("/resume"), { kind: "resume" });
  assert.deepEqual(parseBotCommand(" /STATUS "), { kind: "status" });
  assert.deepEqual(parseBotCommand("/help@MemeTrackBot"), { kind: "help" });
});

test("ordinary text and unknown commands are ignored", () => {
  assert.equal(parseBotCommand("hello"), null);
  assert.equal(parseBotCommand("/frobnicate wif"), null);
  assert.equal(parseBotCommand(""), null);
  assert.equal(parseBotCommand(undefined), null);
});

test("gone chats are recognised", () => {
  assert.equal(isGoneChatError("Forbidden: bot was blocked by the user"), true);
  assert.equal(isGoneChatError("Bad Request: chat not found"), true);
  assert.equal(isGoneChatError("Too Many Requests: retry after 3"), false);
});

const MINT = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";

test("price and trending", () => {
  assert.deepEqual(parseBotCommand("/price $WIF"), { kind: "price", coin: "wif" });
  assert.deepEqual(parseBotCommand(`/p ${MINT}`), { kind: "price", coin: MINT });
  assert.deepEqual(parseBotCommand("/price@MemeTrackBot 0xABCDEFabcdef0123456789abcdef0123456789AB"), { kind: "price", coin: "0xabcdefabcdef0123456789abcdef0123456789ab" });
  assert.equal(parseBotCommand("/price")?.kind, "usage");
  assert.deepEqual(parseBotCommand("/hot"), { kind: "trending" });
});

test("buy needs a coin and a dollar amount in range", () => {
  assert.deepEqual(parseBotCommand("/buy wif 50"), { kind: "buy", coin: "wif", usd: 50 });
  assert.deepEqual(parseBotCommand("/buy wif $1.5k"), { kind: "buy", coin: "wif", usd: 1500 });
  assert.deepEqual(parseBotCommand("/buy wif $ 25"), { kind: "buy", coin: "wif", usd: 25 });
  assert.equal(parseBotCommand("/buy wif")?.kind, "usage");
  assert.equal(parseBotCommand("/buy wif 2")?.kind, "usage");
  assert.equal(parseBotCommand("/buy wif 1000000")?.kind, "usage");
  assert.equal(parseBotCommand("/buy wif lots")?.kind, "usage");
});

test("sell takes a share of the bag, default all", () => {
  assert.deepEqual(parseBotCommand("/sell wif 50%"), { kind: "sell", coin: "wif", fraction: 0.5 });
  assert.deepEqual(parseBotCommand("/sell wif half"), { kind: "sell", coin: "wif", fraction: 0.5 });
  assert.deepEqual(parseBotCommand("/sell wif"), { kind: "sell", coin: "wif", fraction: 1 });
  assert.deepEqual(parseBotCommand("/sell wif 25"), { kind: "sell", coin: "wif", fraction: 0.25 });
  assert.equal(parseBotCommand("/sell wif 150%")?.kind, "usage");
});

test("watch, unwatch, watchlist, portfolio", () => {
  assert.deepEqual(parseBotCommand("/watch bonk"), { kind: "watch", coin: "bonk" });
  assert.deepEqual(parseBotCommand("/unwatch bonk"), { kind: "unwatch", coin: "bonk" });
  assert.deepEqual(parseBotCommand("/watchlist"), { kind: "watchlist" });
  assert.deepEqual(parseBotCommand("/pnl"), { kind: "portfolio" });
  assert.equal(needsPrivateLink({ kind: "buy", coin: "x", usd: 5 }), true);
  assert.equal(needsPrivateLink({ kind: "price", coin: "x" }), false);
});

test("coin cleaning", () => {
  assert.equal(cleanCoin("solana:" + MINT), "solana:" + MINT);
  assert.equal(cleanCoin("<b>"), "");
  assert.equal(cleanCoin("$PEPE"), "pepe");
});

test("money parsing", () => {
  assert.equal(parseUsd("50usd"), 50);
  assert.equal(parseUsd("1,000"), 1000);
  assert.equal(parseUsd("-5"), null);
  assert.equal(parseFraction("max"), 1);
  assert.equal(parseFraction("0"), null);
});

test("pickCoin prefers address, then the deepest ticker match", () => {
  const coins = [
    { id: "solana:a", chain: "solana", address: "a", symbol: "WIF", liquidity: 500, volume: 0 },
    { id: "solana:b", chain: "solana", address: "b", symbol: "WIF", liquidity: 5_000_000, volume: 0 },
    { id: "base:c", chain: "base", address: "c", symbol: "WIFE", liquidity: 9_000_000, volume: 0 },
  ];
  assert.equal(pickCoin("wif", coins)?.id, "solana:b");
  assert.equal(pickCoin("a", coins)?.id, "solana:a");
  assert.equal(pickCoin("doge", coins), null);
  // a copycat with no pool can't win a ticker
  assert.equal(pickCoin("wif", [coins[0]]), null);
});

test("replies escape coin text and format numbers", () => {
  const coin = {
    id: "solana:" + MINT, chain: "solana", address: MINT, symbol: "<WIF>", name: "dog & hat", liquidity: 2_500_000, volume: 9_000_000,
    price: 0.00001234, marketCap: 1_230_000_000, change: { m5: 1.2, h1: -3.45, h24: 120 },
  };
  const html = coinReply(coin, "https://x.test/app?coin=1");
  assert.match(html, /&lt;WIF&gt;/);
  assert.match(html, /dog &amp; hat/);
  assert.match(html, /MC \$1\.23B/);
  assert.match(html, /24h \+120%/);
  assert.match(trendingReply([coin], () => "https://x.test"), /1\. <a href/);
  assert.equal(fmtPrice(0.00001234), "$0.00001234");
  assert.equal(fmtPrice(1.5), "$1.5");
});

test("portfolio reply", () => {
  const text = portfolioReply(9_000, [{ symbol: "WIF", tokenId: "solana:x", qty: 100, cost: 1_000, price: 12 }]);
  assert.match(text, /Equity \$10,200\.00 · up \$200\.00 \(\+2\.0%\)/);
  assert.match(text, /WIF: \$1,200\.00 · \+\$200\.00 \(\+20\.0%\)/);
  assert.match(portfolioReply(10_000, []), /No open positions/);
});

test("chat limiter", () => {
  const limit = new ChatLimiter(2, 1000);
  assert.equal(limit.allow("a", 0), true);
  assert.equal(limit.allow("a", 1), true);
  assert.equal(limit.allow("a", 2), false);
  assert.equal(limit.allow("b", 2), true);
  assert.equal(limit.allow("a", 1001), true);
});

test("webhook secret uses allowed characters", () => {
  assert.equal(webhookSecretFrom("ab12".repeat(20)).length, 48);
  assert.match(webhookSecretFrom("zz-AB12"), /^[0-9a-fA-F]*$/);
});
