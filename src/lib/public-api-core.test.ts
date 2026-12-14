import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  isApiChain as isApiChainForChains,
  RateLimiter,
  apiCoin,
  apiLeader,
  apiTrader,
  clampInt,
  clientKey,
  iframeSnippet,
  parseCoinId,
  parseWidget,
  rateHeaders,
  safeImage,
  scriptSnippet,
  widgetHeight,
  widgetPath,
  withRef,
} from "./public-api-core.ts";

const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const headers = (map: Record<string, string>) => ({ get: (name: string) => map[name] ?? null });

test("rate limiter allows a burst, then refills one a second", () => {
  const limiter = new RateLimiter({ capacity: 3, refillPerSec: 1 });
  const t = 1_000_000;
  assert.equal(limiter.take("a", t).ok, true);
  assert.equal(limiter.take("a", t).ok, true);
  const third = limiter.take("a", t);
  assert.equal(third.ok, true);
  assert.equal(third.remaining, 0);
  const fourth = limiter.take("a", t);
  assert.equal(fourth.ok, false);
  assert.equal(fourth.retryAfterSec, 1);
  // Another caller has their own bucket.
  assert.equal(limiter.take("b", t).ok, true);
  // One second later one more passes.
  assert.equal(limiter.take("a", t + 1000).ok, true);
  assert.equal(limiter.take("a", t + 1000).ok, false);
});

test("rate limiter charges cost and never goes above capacity", () => {
  const limiter = new RateLimiter({ capacity: 4, refillPerSec: 1 });
  assert.equal(limiter.take("a", 0, 2).remaining, 2);
  assert.equal(limiter.take("a", 0, 2).remaining, 0);
  const blocked = limiter.take("a", 0, 2);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.retryAfterSec, 2);
  assert.equal(limiter.take("a", 3_600_000).remaining, 3);
});

test("rate limiter forgets the least recently used callers past maxKeys", () => {
  const limiter = new RateLimiter({ capacity: 1, refillPerSec: 0.001, maxKeys: 2 });
  limiter.take("a", 0);
  limiter.take("b", 0);
  limiter.take("a", 1); // a is now most recent
  limiter.take("c", 2); // drops b
  assert.equal(limiter.size(), 2);
  assert.equal(limiter.take("a", 3).ok, false, "a was kept and is still empty");
  assert.equal(limiter.take("b", 3).ok, true, "b was dropped, so it starts fresh");
});

test("rate headers include Retry-After only when blocked", () => {
  const limiter = new RateLimiter({ capacity: 1, refillPerSec: 1 });
  const ok = rateHeaders(limiter.take("x", 0));
  assert.equal(ok["X-RateLimit-Limit"], "1");
  assert.equal(ok["Retry-After"], undefined);
  const blocked = rateHeaders(limiter.take("x", 0));
  assert.equal(blocked["Retry-After"], "1");
});

test("client key prefers Vercel's real ip, then the first forwarded hop", () => {
  assert.equal(clientKey(headers({ "x-real-ip": "1.2.3.4", "x-forwarded-for": "9.9.9.9" })), "1.2.3.4");
  assert.equal(clientKey(headers({ "x-forwarded-for": "5.6.7.8, 10.0.0.1" })), "5.6.7.8");
  assert.equal(clientKey(headers({})), "unknown");
});

test("coin ids: chain prefix, bare mint, EVM, and junk", () => {
  assert.deepEqual(parseCoinId(`solana:${MINT}`), { chain: "solana", address: MINT });
  assert.deepEqual(parseCoinId(MINT), { chain: "solana", address: MINT });
  assert.deepEqual(parseCoinId("base:0x4200000000000000000000000000000000000006"), {
    chain: "base",
    address: "0x4200000000000000000000000000000000000006",
  });
  assert.equal(parseCoinId("base:" + MINT), null);
  assert.equal(parseCoinId("tron:" + MINT), null);
  assert.equal(parseCoinId("solana:<script>"), null);
  assert.equal(parseCoinId("solana:0OIl" + MINT.slice(4)), null, "0, O, I and l aren't base58");
  assert.equal(parseCoinId(42), null);
});

test("clampInt", () => {
  assert.equal(clampInt(null, 1, 48, 20), 20);
  assert.equal(clampInt("abc", 1, 48, 20), 20);
  assert.equal(clampInt("500", 1, 48, 20), 48);
  assert.equal(clampInt("0", 1, 48, 20), 1);
  assert.equal(clampInt("7.6", 1, 48, 20), 8);
});

test("apiCoin keeps public market fields and drops unsafe images", () => {
  const coin = apiCoin(
    {
      id: `solana:${MINT}`,
      chain: "solana",
      address: MINT,
      pair: "pair1",
      symbol: "Bonk",
      name: "Bonk",
      image: "javascript:alert(1)",
      price: 0.0000123456789,
      change: { m5: 0.123, h1: -1.456, h6: 2, h24: 33.333 },
      volume: 1234.5,
      liquidity: 999.4,
      marketCap: 1_000_000.7,
      dex: "raydium",
      created: Date.UTC(2024, 0, 1),
      buys24: 10,
      sells24: 5,
    },
    "https://example.test",
  );
  assert.equal(coin.image, null);
  assert.equal(coin.priceUsd, 0.0000123457);
  assert.deepEqual(coin.change, { m5: 0.12, h1: -1.46, h6: 2, h24: 33.33 });
  assert.equal(coin.marketCap, 1_000_001);
  assert.equal(coin.createdAt, "2024-01-01T00:00:00.000Z");
  assert.equal(coin.url, `https://example.test/app?coin=solana%3A${MINT}`);
  assert.equal(safeImage("https://cdn.example/x.png"), "https://cdn.example/x.png");
  assert.equal(safeImage('https://x/"><img>'), null);
});

test("apiLeader and apiTrader shape board rows; a hidden trader is null", () => {
  const row = apiLeader({ rank: 1, id: "abcdef123456", name: "Otter", pnl: 1234.567, returnPct: 12.345, trades: 9, winRate: 60 }, "https://x.test");
  assert.deepEqual(row, { rank: 1, id: "abcdef123456", name: "Otter", pnlUsd: 1234.57, returnPct: 12.3, trades: 9, winRate: 60, url: "https://x.test/s/abcdef123456" });
  const base = { id: "abcdef123456", name: "Otter", rank: 2, ranked: 40, pnl: 10, returnPct: 0.1, trades: 3, winRate: null, period: "7d", sells: 1, best: { symbol: "WIF", pct: 55.55, pnl: 10 } };
  assert.equal(apiTrader({ ...base, found: false }), null);
  const out = apiTrader({ ...base, found: true }, "https://x.test");
  assert.equal(out?.closedTrades, 1);
  assert.deepEqual(out?.bestTrade, { symbol: "WIF", returnPct: 55.6, pnlUsd: 10 });
});

test("widget options, paths and snippets", () => {
  const q = (s: string) => new URLSearchParams(s);
  assert.equal(parseWidget("coin", q("")), null, "coin needs a coin");
  assert.equal(parseWidget("chart", q("")), null);
  const coin = parseWidget("coin", q(`coin=${MINT}&theme=light`));
  assert.deepEqual(coin, { kind: "coin", coin: `solana:${MINT}`, theme: "light", rows: 5, window: "all" });
  const board = parseWidget("leaderboard", q("rows=99&window=7d"));
  assert.equal(board?.rows, 10);
  assert.equal(widgetPath(board!), "/embed/leaderboard?rows=10&window=7d");
  assert.equal(widgetPath({ kind: "trending", theme: "dark", rows: 5, window: "all" }), "/embed/trending");
  assert.equal(widgetHeight({ kind: "coin", rows: 5 }), 256);
  assert.equal(widgetHeight({ kind: "trending", rows: 5 }), 336);
  const iframe = iframeSnippet(coin!, "https://www.memetrack.lol");
  assert.match(iframe, /^<iframe src="https:\/\/www\.memetrack\.lol\/embed\/coin\?coin=solana%3A/);
  assert.match(iframe, /height="256"/);
  const script = scriptSnippet(board!, "https://www.memetrack.lol");
  assert.match(script, /data-memetrack="leaderboard" data-rows="10" data-window="7d"/);
  assert.match(script, /<script src="https:\/\/www\.memetrack\.lol\/embed\.js" async><\/script>$/);
  assert.equal(withRef("https://x/app?coin=a", "coin"), "https://x/app?coin=a&utm_source=embed&utm_medium=coin");
});

/* ---------- public/embed.js render functions (run without a DOM) ---------- */

function loadEmbed() {
  const source = readFileSync(new URL("../../public/embed.js", import.meta.url), "utf8");
  const sandbox: Record<string, unknown> = {};
  sandbox.globalThis = sandbox;
  runInNewContext(source, sandbox);
  return (sandbox.MemeTrack as { _render: Record<string, (...args: unknown[]) => string> })._render;
}

test("embed.js formats tiny prices, money and moves", () => {
  const r = loadEmbed();
  assert.equal(r.price(0.00001234), "$0.0₄1234");
  assert.equal(r.price(0.01234), "$0.01234");
  assert.equal(r.price(1.5), "$1.500");
  assert.equal(r.price(4321.9), "$4,322");
  assert.equal(r.usd(1_234_567), "$1.23M");
  assert.equal(r.usd(12_345_678_901), "$12.3B");
  assert.equal(r.pct(-3.21), "-3.2%");
  assert.equal(r.pct(250), "+250%");
});

test("embed.js escapes feed text and refuses non-https links", () => {
  const r = loadEmbed();
  const html = r.coin(
    {
      id: "solana:x",
      chain: "solana",
      symbol: '<img src=x onerror="alert(1)">',
      name: "A & B",
      image: "javascript:alert(1)",
      priceUsd: 0.5,
      marketCap: 1e6,
      liquidity: 1e5,
      volume24h: 5e5,
      change: { m5: 1, h1: -2, h6: 3, h24: -4 },
      url: "javascript:alert(2)",
    },
    "https://www.memetrack.lol",
  );
  assert.ok(!html.includes("<img src=x"), "symbol is escaped");
  assert.ok(html.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"));
  assert.ok(html.includes("A &amp; B"));
  assert.ok(!html.includes("javascript:"), "no javascript: URL survives");
  assert.ok(html.includes("Trade on MemeTrack"));
  assert.ok(html.includes("utm_source=embed&amp;utm_medium=coin"), "brand link carries the ref");
});

test("embed.js leaderboard and trending render rows with links back", () => {
  const r = loadEmbed();
  const board = r.leaderboard(
    {
      window: "7d",
      rows: [
        { rank: 1, id: "a", name: "Otter", pnlUsd: 1200, returnPct: 12, url: "https://www.memetrack.lol/s/abcdef123456" },
        { rank: 2, id: "b", name: "Fox", pnlUsd: -50, returnPct: -0.5, url: "https://www.memetrack.lol/s/abcdef654321" },
      ],
    },
    "https://www.memetrack.lol",
    { rows: 5 },
  );
  assert.ok(board.includes("Last 7 days"));
  assert.ok(board.includes("+$1.20K"));
  assert.ok(board.includes("-$50.00"));
  assert.ok(board.includes("/s/abcdef123456?utm_source=embed&amp;utm_medium=leaderboard"));
  const empty = r.trending([], "https://www.memetrack.lol", { rows: 5 });
  assert.ok(empty.includes("Nothing trending right now."));
});

test("embed.js api paths", () => {
  const r = loadEmbed() as unknown as { apiPath: (o: object) => string };
  assert.equal(r.apiPath({ kind: "coin", coin: MINT }), `/api/v1/coins/solana/${MINT}`);
  assert.equal(r.apiPath({ kind: "coin", coin: "solana:bad" }), "");
  assert.equal(r.apiPath({ kind: "leaderboard", window: "7d", rows: 5 }), "/api/v1/leaderboard?window=7d&limit=5");
  assert.equal(r.apiPath({ kind: "trending", rows: 3 }), "/api/v1/trending?limit=3");
});

test("the API takes every desk chain", () => {
  for (const chain of ["solana", "ethereum", "base", "bsc", "arbitrum", "avalanche"]) assert.ok(isApiChainForChains(chain), chain);
  assert.ok(!isApiChainForChains("polygon"));
});
