import { test } from "node:test";
import assert from "node:assert/strict";
import { apiSafety, coinFromUrl, isSafetyChain } from "./safety-api-core.ts";
import type { RugWatch } from "./rug-watch-core.ts";
import type { LaunchCheck } from "./launch-check-core.ts";

const MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const PAIR = "5GrXsfa6Ytv8WvYJm4Ezx5tUWZeYJ2PyTqZJDUK1ZaC2";

test("coinFromUrl reads the coin from common sites", () => {
  assert.deepEqual(coinFromUrl(`https://pump.fun/coin/${MINT}`), { chain: "solana", address: MINT, site: "pump.fun" });
  assert.deepEqual(coinFromUrl(`https://pump.fun/${MINT}`), { chain: "solana", address: MINT, site: "pump.fun" });
  assert.deepEqual(coinFromUrl(`https://dexscreener.com/solana/${PAIR.toLowerCase().replace(/l/g, "k")}`)?.site, "DexScreener");
  assert.deepEqual(coinFromUrl(`https://dexscreener.com/base/0x${"a".repeat(40)}`), { chain: "base", address: `0x${"a".repeat(40)}`, site: "DexScreener" });
  assert.equal(coinFromUrl(`https://dexscreener.com/ethereum/0x${"a".repeat(40)}`), null);
  assert.deepEqual(coinFromUrl(`https://birdeye.so/token/${MINT}?chain=solana`), { chain: "solana", address: MINT, site: "Birdeye" });
  assert.deepEqual(coinFromUrl(`https://birdeye.so/bsc/token/0x${"b".repeat(40)}`)?.chain, "bsc");
  assert.deepEqual(coinFromUrl(`https://www.birdeye.so/token/0x${"b".repeat(40)}?chain=base`)?.chain, "base");
  assert.deepEqual(coinFromUrl(`https://gmgn.ai/sol/token/abc_${MINT}`), { chain: "solana", address: MINT, site: "GMGN" });
  assert.deepEqual(coinFromUrl(`https://axiom.trade/meme/${PAIR}`), { chain: "solana", address: PAIR, site: "Axiom" });
  assert.deepEqual(coinFromUrl(`https://solscan.io/token/${MINT}`)?.site, "Solscan");
  assert.deepEqual(coinFromUrl(`https://bscscan.com/token/0x${"c".repeat(40)}`)?.chain, "bsc");
  assert.equal(coinFromUrl("https://jup.ag/swap/SOL-So11111111111111111111111111111111111111112"), null);
  assert.equal(coinFromUrl("https://pump.fun/board"), null);
  assert.equal(coinFromUrl("https://example.com/coin/" + MINT), null);
  assert.equal(coinFromUrl("not a url"), null);
});

test("isSafetyChain", () => {
  assert.equal(isSafetyChain("solana"), true);
  assert.equal(isSafetyChain("bsc"), true);
  assert.equal(isSafetyChain("ethereum"), false);
});

const token = {
  id: "solana:x",
  chain: "solana",
  address: MINT,
  pair: PAIR,
  symbol: "DOG",
  name: "Dog",
  image: "javascript:alert(1)",
  price: 0.000123456789,
  change: { h1: 1.234, h24: -12.346 },
  volume: 1234.5,
  liquidity: 5000.4,
  marketCap: 99999.6,
  dex: "pumpswap",
  created: Date.UTC(2026, 11, 1),
};

const safety = {
  score: 42,
  grade: "Caution",
  flags: ["Dev selling", "Bundled launch"],
  parts: [{ id: "rug", title: "Rug check", score: 80, notes: ["a", "b", "c", "d", "e"] }],
};

const rug = {
  label: "Good",
  locked: 100,
  totalHolders: 900,
  mintOn: false,
  freezeOn: false,
  holders: [],
  wallets: [
    { address: "w1", pct: 12.345, insider: false },
    { address: "w2", pct: 3, insider: true },
  ],
  insiders: 1,
  creator: "Dev1111111111111111111111111111111111111111",
  devPct: 4,
  devLaunches: 2,
};

test("apiSafety shapes a full Solana read", () => {
  const now = Date.UTC(2026, 11, 9, 12);
  const check: LaunchCheck = {
    mint: MINT,
    checkedAt: now,
    scan: { status: "done", deployer: rug.creator, openSlot: 1, openAt: now - 3_600_000, devPct: 10, bundle: [{ owner: "b1", pct: 8 }], bundlePct: 8, snipers: [], sniperPct: 0 } as never,
    dev: { deployer: rug.creator, checked: 4, total: 6, dead: 3, bestMc: 0, ruggedFlag: false } as never,
  };
  const watch = {
    mint: MINT,
    checkedAt: now,
    supply: 1e9,
    deployer: rug.creator,
    dev: { launchPct: 10, nowPct: 1.5, soldPct: 8.5, sentPct: 0, boughtPct: 0, lastSellAt: now - 60_000, moves: [{ sig: "s1", at: now - 60_000, kind: "sell", pct: 8.5, sol: 12.3456, to: null }] },
    bundle: { wallets: 1, launchPct: 8, nowPct: 2, exited: 0 },
    snipers: { wallets: 0, launchPct: 0, nowPct: 0, exited: 0 },
    holdings: { b1: 2 },
    points: [],
    liquidity: 4000,
    funding: null,
  } as RugWatch;
  const out = apiSafety({ chain: "solana", address: MINT, token, safety, rug, check, watch, origin: "https://www.memetrack.lol", now });
  assert.equal(out.coin?.image, null, "unsafe image dropped");
  assert.equal(out.coin?.priceUsd, 0.000123457);
  assert.equal(out.coin?.change24h, -12.35);
  assert.equal(out.parts[0].notes.length, 4);
  assert.deepEqual(out.warnings, ["Dev selling"]);
  assert.match(out.warningNote ?? "", /^Dev sold 8\.5% of supply/);
  assert.equal(out.holders?.top10Pct, 15.35);
  assert.equal(out.dev?.holdsPct, 1.5, "live balance beats RugCheck");
  assert.equal(out.dev?.otherCoins, 6);
  assert.equal(out.dev?.deadCoins, 3);
  assert.equal(out.dev?.moves[0].sol, 12.346);
  assert.equal(out.launch?.bundleNowPct, 2);
  assert.equal(out.launch?.insiderNowPct, 3.5);
  assert.equal(out.liquidity?.usd, 4000);
  assert.equal(out.url, `https://www.memetrack.lol/app?coin=solana%3A${MINT}`);
});

test("apiSafety with only a GoPlus report (EVM)", () => {
  const addr = `0x${"d".repeat(40)}`;
  const out = apiSafety({
    chain: "base",
    address: addr,
    token: null,
    safety: { score: 5, grade: "Danger", flags: ["Honeypot"], parts: [] },
    rug: { label: "Bad", locked: null, totalHolders: 40, mintOn: null, freezeOn: null, holders: [{ address: "h", pct: 50 }], honeypot: true, tax: { buy: 1, sell: 99.123 } },
    check: null,
    watch: null,
    pending: [],
    origin: "https://x.test",
  });
  assert.equal(out.coin, null);
  assert.equal(out.checks?.honeypot, true);
  assert.equal(out.checks?.sellTax, 99.12);
  assert.equal(out.holders?.topPct, 50);
  assert.equal(out.dev, null);
  assert.equal(out.launch, null);
  assert.deepEqual(out.warnings, []);
});

test("the extension's URL reader agrees with coinFromUrl", async () => {
  const { readFileSync } = await import("node:fs");
  const { runInNewContext } = await import("node:vm");
  const sandbox: Record<string, unknown> = { URL };
  sandbox.globalThis = sandbox;
  runInNewContext(readFileSync(new URL("../../extension/src/sites.js", import.meta.url), "utf8"), sandbox);
  const ext = sandbox.MemeTrackSites as { coinFromUrl: (href: string) => unknown; parseLookup: (text: string) => unknown };
  const plain = (value: unknown) => JSON.parse(JSON.stringify(value ?? null));
  const urls = [
    `https://pump.fun/coin/${MINT}`,
    `https://pump.fun/${MINT}?include-nsfw=true`,
    `https://dexscreener.com/solana/${PAIR}`,
    `https://dexscreener.com/bsc/0x${"a".repeat(40)}`,
    `https://dexscreener.com/ethereum/0x${"a".repeat(40)}`,
    `https://birdeye.so/token/${MINT}?chain=solana`,
    `https://birdeye.so/base/token/0x${"b".repeat(40)}`,
    `https://gmgn.ai/sol/token/${MINT}`,
    `https://gmgn.ai/bsc/token/0x${"b".repeat(40)}`,
    `https://axiom.trade/meme/${PAIR}`,
    `https://photon-sol.tinyastro.io/en/lp/${PAIR}`,
    `https://solscan.io/token/${MINT}`,
    `https://jup.ag/tokens/${MINT}`,
    `https://basescan.org/token/0x${"c".repeat(40)}`,
    "https://pump.fun/board",
    "https://example.com",
  ];
  for (const href of urls) assert.deepEqual(plain(ext.coinFromUrl(href)), plain(coinFromUrl(href)), href);
  assert.deepEqual(plain(ext.parseLookup(MINT)), { chain: "solana", address: MINT, site: "lookup" });
  assert.deepEqual(plain(ext.parseLookup(`bsc:0x${"d".repeat(40)}`)), { chain: "bsc", address: `0x${"d".repeat(40)}`, site: "lookup" });
  assert.equal(ext.parseLookup("solana:0x1234"), null);
  assert.equal(ext.parseLookup("hello"), null);
});
