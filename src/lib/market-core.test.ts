import { test } from "node:test";
import assert from "node:assert/strict";
import type { Token } from "@/lib/market";
import { buyShare, byChain, bySize, heatOf, leaders, marketStats, sortCoins, treemap, type CoinSort } from "./market-core.ts";

function coin(id: string, h24: number, over: Partial<Token> = {}): Token {
  return {
    id, chain: "solana", address: id, pair: "", symbol: id, name: id, price: 1, change: { m5: 0, h1: 0, h6: 0, h24 },
    volume: 1000, liquidity: 50_000, marketCap: 1e6, url: "", dex: "", buys24: 60, sells24: 40, buys5: 0, sells5: 0, ...over,
  };
}

test("breadth counts up, down and flat, and the median", () => {
  const stats = marketStats([coin("a", 10), coin("b", -5), coin("c", 0), coin("d", 30)], "h24");
  assert.deepEqual([stats.up, stats.down, stats.flat], [2, 1, 1]);
  assert.equal(Math.round(stats.upShare!), 67);
  assert.equal(stats.median, 5);
  assert.equal(stats.volume, 4000);
  assert.equal(marketStats([], "h24").upShare, null);
});

test("leaders skip thin pools and never list a loser as a gainer", () => {
  const rows = [coin("a", 10), coin("thin", 900, { liquidity: 200 }), coin("b", -5)];
  assert.deepEqual(leaders(rows, "gainers", "h24").map((row) => row.id), ["a"]);
  assert.deepEqual(leaders(rows, "losers", "h24").map((row) => row.id), ["b"]);
});

test("volume without per-window data only counts for 24h", () => {
  assert.equal(marketStats([coin("a", 1)], "h1").volume, 0);
  assert.deepEqual(leaders([coin("a", 1)], "volume", "h1"), []);
  assert.equal(buyShare(coin("a", 1), "h1"), null);
  assert.equal(buyShare(coin("a", 1), "h24"), 60);
});

test("slices share out all the volume", () => {
  const rows = [coin("a", 1), coin("b", 1, { chain: "base", volume: 3000 }), coin("c", 1, { marketCap: 5e8 })];
  const chains = byChain(rows, "h24");
  assert.equal(chains[0].id, "base");
  assert.equal(Math.round(chains.reduce((sum, row) => sum + row.share, 0)), 100);
  assert.deepEqual(bySize(rows, "h24").map((row) => row.coins), [2, 1]);
});

test("treemap fills the box, keeps areas in proportion and never overlaps", () => {
  const weights = [50, 20, 10, 8, 5, 4, 2, 1];
  const tiles = treemap(weights, (value) => value, 600, 300);
  assert.equal(tiles.length, weights.length);
  for (const tile of tiles) {
    assert.ok(Math.abs(tile.w * tile.h - (tile.item / 100) * 180_000) < 1);
    assert.ok(tile.x >= -0.01 && tile.y >= -0.01 && tile.x + tile.w <= 600.01 && tile.y + tile.h <= 300.01);
  }
  for (const a of tiles) for (const b of tiles) {
    if (a === b) continue;
    const overlap = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.01 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.01;
    assert.ok(!overlap);
  }
  assert.deepEqual(treemap([0, -1], (value) => value, 10, 10), []);
});

test("heat grows with the move and is stricter on short windows", () => {
  assert.equal(heatOf(0, "h24"), 0);
  assert.equal(heatOf(-500, "h24"), 1);
  assert.ok(heatOf(5, "m5") > heatOf(5, "h24"));
});

test("sortCoins orders both ways and keeps coins with no figure last", () => {
  const coin = (id: string, liquidity: number, created?: number) => ({ id, liquidity, created, marketCap: 1, volume: 1, change: { m5: 0, h1: 0, h6: 0, h24: 0 }, buys24: 0, sells24: 0 }) as never;
  const list = [coin("a", 5), coin("b", 0, 2), coin("c", 9, 1)] as Parameters<typeof sortCoins>[0];
  const ids = (sort: CoinSort, up = false) => sortCoins(list, sort, up, "h24").map((token) => token.id).join("");
  assert.equal(ids("default"), "abc");
  assert.equal(ids("liq"), "cab");
  assert.equal(ids("liq", true), "acb");
  assert.equal(ids("age"), "bca");
});
