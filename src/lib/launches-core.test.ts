import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ageShort,
  cleanFilters,
  DEFAULT_LAUNCH_FILTERS,
  mergeLaunches,
  normDex,
  parseDexPairs,
  parseGecko,
  passesBasic,
  profileAddresses,
  cleanLaunchAlertRule,
  launchAlertText,
  pickLaunchAlerts,
} from "./launches-core.ts";

const NOW = Date.parse("2026-12-01T18:00:00Z");
const SOL = "So11111111111111111111111111111111111111112";
const A = "AAAAbbbbccccddddeeeeffffgggghhhhpump";
const B = "BBBBbbbbccccddddeeeeffffgggghhhhpump";

const gecko = {
  data: [
    {
      attributes: {
        name: "FROG / SOL",
        address: "poolA",
        base_token_price_usd: "0.0000123",
        pool_created_at: "2026-12-01T17:59:30Z",
        fdv_usd: "12300",
        market_cap_usd: null,
        reserve_in_usd: "8400.5",
        price_change_percentage: { m5: "12.5", h1: "0", h6: "0", h24: "0" },
        transactions: { m5: { buys: 30, sells: 4 }, h24: { buys: 30, sells: 4 } },
        volume_usd: { m5: "2100", h24: "2100" },
      },
      relationships: { base_token: { data: { id: `solana_${A}` } }, dex: { data: { id: "pump-fun" } } },
    },
    {
      // SOL as base: not a new coin.
      attributes: { name: "SOL / X", address: "poolX", base_token_price_usd: "150", pool_created_at: "2026-12-01T17:59:00Z" },
      relationships: { base_token: { data: { id: `solana_${SOL}` } }, dex: { data: { id: "raydium" } } },
    },
    {
      // No price yet: skipped.
      attributes: { name: "ZERO / SOL", address: "poolZ", base_token_price_usd: "0", pool_created_at: "2026-12-01T17:59:00Z" },
      relationships: { base_token: { data: { id: "solana_ZZZZ" } }, dex: { data: { id: "raydium" } } },
    },
  ],
  included: [{ id: `solana_${A}`, attributes: { address: A, name: "Frog Coin", symbol: "FROG", image_url: "missing.png" } }],
};

test("parseGecko reads pools, skips quote-based and unpriced pools", () => {
  const rows = parseGecko(gecko);
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.equal(row.address, A);
  assert.equal(row.symbol, "FROG");
  assert.equal(row.name, "Frog Coin");
  assert.equal(row.image, undefined, "placeholder image dropped");
  assert.equal(row.dex, "pumpfun");
  assert.equal(row.marketCap, 12300, "falls back to fdv");
  assert.equal(row.liquidity, 8400.5);
  assert.equal(row.buys5, 30);
  assert.equal(row.vol5, 2100);
  assert.equal(row.change.m5, 12.5);
  assert.equal(row.created, Date.parse("2026-12-01T17:59:30Z"));
});

test("profileAddresses keeps solana only, in order, deduped", () => {
  const list = profileAddresses([
    { chainId: "solana", tokenAddress: B },
    { chainId: "base", tokenAddress: "0xabc" },
    { chainId: "solana", tokenAddress: B },
    { chainId: "solana", tokenAddress: A },
  ]);
  assert.deepEqual(list, [B, A]);
});

test("parseDexPairs takes the deepest pool but the earliest age", () => {
  const rows = parseDexPairs(
    [
      { chainId: "solana", dexId: "pumpswap", pairAddress: "p1", baseToken: { address: B, symbol: "CAT", name: "Cat" }, priceUsd: "0.001", liquidity: { usd: 50_000 }, marketCap: 1_000_000, pairCreatedAt: NOW - 120_000 },
      { chainId: "solana", dexId: "pumpfun", pairAddress: "p0", baseToken: { address: B, symbol: "CAT", name: "Cat" }, priceUsd: "0.001", liquidity: { usd: 100 }, marketCap: 1_000_000, pairCreatedAt: NOW - 600_000 },
    ],
    [{ chainId: "solana", tokenAddress: B, icon: "https://img/cat.png", description: "meow" }],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].pair, "p1");
  assert.equal(rows[0].dex, "pumpswap");
  assert.equal(rows[0].created, NOW - 600_000);
  assert.equal(rows[0].image, "https://img/cat.png");
  assert.equal(rows[0].description, "meow");
});

test("mergeLaunches dedupes, keeps dex looks, drops old coins, sorts newest first", () => {
  const g = parseGecko(gecko);
  const d = parseDexPairs(
    [
      { chainId: "solana", dexId: "pumpfun", pairAddress: "pA", baseToken: { address: A, symbol: "FROG" }, priceUsd: "0.0000123", liquidity: { usd: 100 }, info: { imageUrl: "https://img/frog.png" }, pairCreatedAt: NOW - 10_000 },
      { chainId: "solana", dexId: "raydium", pairAddress: "pOld", baseToken: { address: B, symbol: "OLD" }, priceUsd: "1", liquidity: { usd: 1 }, pairCreatedAt: NOW - 2 * 86_400_000 },
    ],
    [],
  );
  const rows = mergeLaunches([g, d], NOW);
  assert.equal(rows.length, 1, "2-day-old coin dropped");
  assert.equal(rows[0].source, "both");
  assert.equal(rows[0].image, "https://img/frog.png");
  assert.equal(rows[0].liquidity, 8400.5, "deeper pool's numbers win");
  assert.equal(rows[0].created, Date.parse("2026-12-01T17:59:30Z"), "earliest age wins");
});

test("passesBasic applies liquidity, age and venue", () => {
  const row = { liquidity: 3000, created: NOW - 4 * 60_000, dex: "pumpfun" };
  assert.equal(passesBasic(row, DEFAULT_LAUNCH_FILTERS, NOW), true);
  assert.equal(passesBasic(row, { ...DEFAULT_LAUNCH_FILTERS, minLiq: 5000 }, NOW), false);
  assert.equal(passesBasic(row, { ...DEFAULT_LAUNCH_FILTERS, maxAge: 5 }, NOW), true);
  assert.equal(passesBasic({ ...row, created: NOW - 6 * 60_000 }, { ...DEFAULT_LAUNCH_FILTERS, maxAge: 5 }, NOW), false);
  assert.equal(passesBasic(row, { ...DEFAULT_LAUNCH_FILTERS, venue: "dex" }, NOW), false);
  assert.equal(passesBasic({ ...row, dex: "pumpswap" }, { ...DEFAULT_LAUNCH_FILTERS, venue: "pump" }, NOW), true);
  assert.equal(passesBasic({ ...row, dex: "raydium" }, { ...DEFAULT_LAUNCH_FILTERS, venue: "dex" }, NOW), true);
});

test("cleanFilters rejects junk from storage", () => {
  assert.deepEqual(cleanFilters({ minScore: 33, minLiq: -1, maxAge: "x", venue: "moon" }), DEFAULT_LAUNCH_FILTERS);
  assert.deepEqual(cleanFilters({ minScore: 75, minLiq: 5000, maxAge: 15, venue: "pump" }), { minScore: 75, minLiq: 5000, maxAge: 15, venue: "pump" });
  assert.deepEqual(cleanFilters(null), DEFAULT_LAUNCH_FILTERS);
});

test("normDex and ageShort", () => {
  assert.equal(normDex("pump-fun"), "pumpfun");
  assert.equal(normDex("raydium-clmm"), "raydium");
  assert.equal(normDex("raydium-launchlab"), "launchlab");
  assert.equal(normDex("meteora-dbc"), "meteora");
  assert.equal(ageShort(NOW - 8_000, NOW), "8s");
  assert.equal(ageShort(NOW - 4 * 60_000, NOW), "4m");
  assert.equal(ageShort(NOW - 3 * 3_600_000, NOW), "3h");
});

/* ---------- launch alerts ---------- */

const row = (address: string, minsOld: number, liquidity: number, dex = "pumpfun") => ({
  address,
  liquidity,
  dex,
  created: NOW - minsOld * 60_000,
});

test("launch alerts: fresh, liquid, venue and score rules", () => {
  const rows = [row("a", 2, 8_000), row("b", 30, 50_000), row("c", 1, 1_000), row("d", 5, 20_000, "raydium"), row("e", 3, 9_000)];
  const scores: Record<string, number | null> = { a: 80, d: 70, e: null };
  const rule = cleanLaunchAlertRule({ minScore: 60, minLiq: 5_000, venue: "all", cap: 10 });
  const picks = pickLaunchAlerts(rows, rule, (address) => scores[address] ?? null, 0, NOW).map((r) => r.address);
  // b too old, c too thin, e has no report yet. Newest first.
  assert.deepEqual(picks, ["a", "d"]);
  const pumpOnly = pickLaunchAlerts(rows, { ...rule, venue: "pump" }, (address) => scores[address] ?? null, 0, NOW).map((r) => r.address);
  assert.deepEqual(pumpOnly, ["a"]);
  const anyScore = pickLaunchAlerts(rows, { ...rule, minScore: 0 }, () => null, 0, NOW).map((r) => r.address);
  assert.deepEqual(anyScore, ["a", "e", "d"]);
});

test("launch alerts: hourly cap", () => {
  const rows = [row("a", 1, 9_000), row("b", 2, 9_000), row("c", 3, 9_000)];
  const rule = cleanLaunchAlertRule({ minScore: 0, minLiq: 0, cap: 3 });
  assert.equal(pickLaunchAlerts(rows, rule, () => null, 1, NOW).length, 2);
  assert.equal(pickLaunchAlerts(rows, rule, () => null, 3, NOW).length, 0);
});

test("launch alert rule cleaning and text", () => {
  assert.deepEqual(cleanLaunchAlertRule({ minScore: "75", minLiq: 123, venue: "x", cap: 99 }), { minScore: 75, minLiq: 5_000, venue: "all", cap: 10 });
  const text = launchAlertText({ symbol: "WIF", name: "dogwifhat", dex: "pumpfun", marketCap: 42_000, liquidity: 9_500, created: NOW - 4 * 60_000 }, 72.4, NOW);
  assert.equal(text.title, "New launch: WIF (dogwifhat) on pump.fun");
  assert.equal(text.body, "MC $42.0K · Liq $9.5K · Safety 72 · 4m old");
});
