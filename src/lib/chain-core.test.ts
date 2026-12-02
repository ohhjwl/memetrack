import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildStats,
  cleanFilters,
  DEFAULT_CHAIN_FILTERS,
  diffLiquidity,
  filterEvents,
  mergeEvents,
  parsePools,
  parseTrades,
  percentile,
  pickTradePools,
  poolEvents,
  summarize,
  usdShort,
  whaleFlow,
  type ChainEvent,
  type LiqSeen,
  type PoolSnap,
} from "./chain-core.ts";

const MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const PAIR = "8sLbNZoA1cfnvMJLPfp98ZLAnFSYCFApfJKMbiXNLwxj";
const WALLET = "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1";
const SIG = "5".repeat(88);
const NOW = Date.parse("2026-12-02T18:00:00Z");

function pool(over: Partial<PoolSnap> = {}): PoolSnap {
  return {
    address: MINT,
    symbol: "POPCAT",
    name: "Popcat",
    pair: PAIR,
    dex: "raydium",
    price: 0.5,
    marketCap: 500_000_000,
    liquidity: 20_000,
    volume24: 1_000_000,
    ...over,
  };
}

function event(over: Partial<ChainEvent> = {}): ChainEvent {
  return { id: `e${Math.random()}`, kind: "buy", at: NOW - 60_000, usd: 5_000, token: pool(), wallet: WALLET, ...over };
}

test("parsePools keeps the traded coin, skips SOL-based and broken rows", () => {
  const body = {
    data: [
      {
        attributes: { name: "POPCAT / SOL", address: PAIR, base_token_price_usd: "0.51", reserve_in_usd: "12345.6", fdv_usd: "510000000", pool_created_at: "2026-12-02T17:30:00Z", volume_usd: { h24: "900000" } },
        relationships: { base_token: { data: { id: `solana_${MINT}` } }, dex: { data: { id: "raydium-clmm" } } },
      },
      {
        attributes: { name: "SOL / USDC", address: PAIR, base_token_price_usd: "200" },
        relationships: { base_token: { data: { id: "solana_So11111111111111111111111111111111111111112" } } },
      },
      { attributes: { name: "X / SOL", address: "bad" }, relationships: { base_token: { data: { id: `solana_${MINT}` } } } },
    ],
    included: [{ id: `solana_${MINT}`, attributes: { address: MINT, name: "Popcat", symbol: "POPCAT", image_url: "missing.png" } }],
  };
  const out = parsePools(body);
  assert.equal(out.length, 1);
  assert.equal(out[0].symbol, "POPCAT");
  assert.equal(out[0].dex, "raydium");
  assert.equal(out[0].liquidity, 12345.6);
  assert.equal(out[0].marketCap, 510_000_000);
  assert.equal(out[0].image, undefined);
  assert.equal(out[0].created, Date.parse("2026-12-02T17:30:00Z"));
});

test("parseTrades reads side from token addresses and drops small or broken trades", () => {
  const body = {
    data: [
      { attributes: { tx_hash: SIG, tx_from_address: WALLET, kind: "sell", volume_in_usd: "7500", block_timestamp: "2026-12-02T17:59:00Z", to_token_address: MINT, to_token_amount: "15000", price_to_in_usd: "0.5" } },
      { attributes: { tx_hash: "4".repeat(88), kind: "sell", volume_in_usd: "2000", block_timestamp: "2026-12-02T17:58:00Z", from_token_amount: "4000" } },
      { attributes: { tx_hash: "3".repeat(88), kind: "buy", volume_in_usd: "100", block_timestamp: "2026-12-02T17:58:00Z" } },
      { attributes: { tx_hash: "nope", kind: "buy", volume_in_usd: "9000", block_timestamp: "2026-12-02T17:58:00Z" } },
    ],
  };
  const out = parseTrades(body, pool());
  assert.equal(out.length, 2);
  assert.equal(out[0].kind, "buy", "to_token is the coin, so it's a buy whatever kind says");
  assert.equal(out[0].amount, 15000);
  assert.equal(out[0].wallet, WALLET);
  assert.equal(out[0].id, `tx:${SIG}:${PAIR}`);
  assert.equal(out[1].kind, "sell");
  assert.equal(out[1].wallet, undefined);
});

test("poolEvents only keeps pools under an hour old", () => {
  const out = poolEvents([pool({ created: NOW - 10 * 60_000 }), pool({ pair: "x", created: NOW - 2 * 3600_000 }), pool({ pair: "y" })], NOW);
  assert.equal(out.length, 1);
  assert.equal(out[0].kind, "pool");
  assert.equal(out[0].usd, 20_000);
});

test("diffLiquidity flags drains and adds, ignores small moves and first sight", () => {
  const seen = new Map<string, LiqSeen>([
    ["a", { liq: 50_000, at: NOW - 30_000 }],
    ["b", { liq: 20_000, at: NOW - 30_000 }],
    ["c", { liq: 10_000, at: NOW - 30_000 }],
    ["d", { liq: 2_000, at: NOW - 30_000 }],
    ["old", { liq: 1, at: NOW - 3600_000 }],
  ]);
  const { events, seen: next } = diffLiquidity(
    seen,
    [
      pool({ pair: "a", liquidity: 1_000 }), // -98%: drain
      pool({ pair: "b", liquidity: 15_000 }), // -25%: normal
      pool({ pair: "c", liquidity: 30_000 }), // +200%: add
      pool({ pair: "d", liquidity: 600 }), // -70% but only $1.4k
      pool({ pair: "new", liquidity: 9_000 }), // first sight
    ],
    NOW,
  );
  assert.deepEqual(
    events.map((e) => [e.token.pair, e.kind]),
    [
      ["a", "liq-drop"],
      ["c", "liq-add"],
    ],
  );
  assert.equal(events[0].usd, 49_000);
  assert.equal(events[0].liqBefore, 50_000);
  assert.ok(next.has("new"));
  assert.ok(!next.has("old"), "stale pools are forgotten");
});

test("mergeEvents dedupes by id, sorts newest first and drops old rows", () => {
  const a = event({ id: "1", at: NOW - 1000 });
  const b = event({ id: "2", at: NOW - 500 });
  const old = event({ id: "3", at: NOW - 5 * 3600_000 });
  const out = mergeEvents([[a, old], [b, { ...a, usd: 9 }]], NOW);
  assert.deepEqual(out.map((e) => e.id), ["2", "1"]);
  assert.equal(out[1].usd, 9);
});

test("filterEvents by kind, size and search; pools use a fifth of the bar", () => {
  const rows = [
    event({ id: "buy", kind: "buy", usd: 3_000 }),
    event({ id: "sell", kind: "sell", usd: 20_000 }),
    event({ id: "pool", kind: "pool", usd: 2_000 }),
    event({ id: "drop", kind: "liq-drop", usd: 1_000 }),
  ];
  assert.deepEqual(filterEvents(rows, { kind: "all", minUsd: 10_000 }).map((e) => e.id), ["sell", "pool"]);
  assert.deepEqual(filterEvents(rows, { kind: "swaps", minUsd: 500 }).map((e) => e.id), ["buy", "sell"]);
  assert.deepEqual(filterEvents(rows, { kind: "liquidity", minUsd: 500 }).map((e) => e.id), ["drop"]);
  assert.equal(filterEvents(rows, { kind: "all", minUsd: 500 }, "popc").length, 4);
  assert.equal(filterEvents(rows, { kind: "all", minUsd: 500 }, WALLET).length, 4);
  assert.equal(filterEvents(rows, { kind: "all", minUsd: 500 }, "zzz").length, 0);
});

test("cleanFilters falls back on junk", () => {
  assert.deepEqual(cleanFilters(null), DEFAULT_CHAIN_FILTERS);
  assert.deepEqual(cleanFilters({ kind: "sells", minUsd: 10_000 }), { kind: "sells", minUsd: 10_000 });
  assert.deepEqual(cleanFilters({ kind: "rug", minUsd: 7 }), DEFAULT_CHAIN_FILTERS);
});

test("whaleFlow nets buys against sells per coin within the window", () => {
  const other = pool({ address: "Other1111111111111111111111111111111", symbol: "OTH" });
  const rows = whaleFlow(
    [
      event({ kind: "buy", usd: 10_000 }),
      event({ kind: "sell", usd: 4_000, wallet: "W2" }),
      event({ kind: "sell", usd: 20_000, token: other }),
      event({ kind: "buy", usd: 99_000, at: NOW - 2 * 3600_000 }),
      event({ kind: "pool", usd: 50_000 }),
    ],
    3600_000,
    NOW,
  );
  assert.deepEqual(rows.map((r) => [r.token.symbol, r.net, r.count]), [
    ["OTH", -20_000, 1],
    ["POPCAT", 6_000, 2],
  ]);
  assert.equal(rows[1].wallets, 2);
});

test("summarize counts the last window", () => {
  const out = summarize([event({ kind: "buy", usd: 5 }), event({ kind: "sell", usd: 3 }), event({ kind: "pool" }), event({ kind: "liq-drop" })], 15 * 60_000, NOW);
  assert.deepEqual(out, { swaps: 2, buyUsd: 5, sellUsd: 3, pools: 1, drops: 1 });
});

test("pickTradePools always takes the busiest and rotates the rest", () => {
  const pools = Array.from({ length: 6 }, (_, i) => pool({ pair: `p${i}`, volume24: 100 - i }));
  assert.deepEqual(pickTradePools(pools, 0, 3).map((p) => p.pair), ["p0", "p1", "p2"]);
  assert.deepEqual(pickTradePools(pools, 1, 3).map((p) => p.pair), ["p0", "p2", "p3"]);
  assert.deepEqual(pickTradePools(pools, 4, 3).map((p) => p.pair), ["p0", "p5", "p1"]);
  assert.equal(pickTradePools(pools.slice(0, 2), 3, 3).length, 2);
});

test("buildStats turns RPC answers into TPS, epoch and fees", () => {
  const stats = buildStats(
    {
      perf: [
        { numTransactions: 240_000, numNonVoteTransactions: 60_000, numSlots: 150, samplePeriodSecs: 60, slot: 300_000_100 },
        { numTransactions: 240_000, numNonVoteTransactions: 60_000, numSlots: 150, samplePeriodSecs: 60, slot: 300_000_000 },
      ],
      epoch: { epoch: 700, slotIndex: 216_000, slotsInEpoch: 432_000, absoluteSlot: 300_000_200 },
      fees: [{ prioritizationFee: 0 }, { prioritizationFee: 1000 }, { prioritizationFee: 3000 }, { prioritizationFee: 2000 }],
      solUsd: 200,
    },
    NOW,
  );
  assert.equal(stats.tps, 4000);
  assert.equal(stats.userTps, 1000);
  assert.equal(stats.slot, 300_000_200);
  assert.equal(stats.epochProgress, 0.5);
  assert.equal(stats.slotMs, 400);
  assert.equal(stats.epochLeftMs, 216_000 * 400);
  assert.equal(stats.priorityP50, 2000);
  // 5000 lamports + 2000 µlamports × 200k CU = 5400 lamports = 0.0000054 SOL
  assert.ok(Math.abs(stats.swapCostUsd - 0.00108) < 1e-9);
});

test("buildStats survives empty answers", () => {
  const stats = buildStats({ perf: [], epoch: null, fees: [], solUsd: 0 }, NOW);
  assert.equal(stats.tps, 0);
  assert.equal(stats.epochProgress, 0);
  assert.equal(stats.swapCostUsd, 0);
});

test("percentile and usdShort", () => {
  assert.equal(percentile([5, 1, 3], 50), 3);
  assert.equal(percentile([], 50), 0);
  assert.equal(usdShort(1_250), "$1.3K");
  assert.equal(usdShort(25_000), "$25K");
  assert.equal(usdShort(-2_400_000), "-$2.4M");
  assert.equal(usdShort(80), "$80");
});
