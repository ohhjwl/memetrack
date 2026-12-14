import { test } from "node:test";
import assert from "node:assert/strict";
import { balanceByChain, chainLabel, chainShort, explorerToken, explorerTx, geckoTokenAddress, isEvmAddress, isEvmChain, isMemeCandidate, looksLikeMeme } from "./chains.ts";

test("chain names and chips", () => {
  assert.equal(chainLabel("bsc"), "BNB Chain");
  assert.equal(chainLabel("base"), "Base");
  assert.equal(chainLabel("solana"), "Solana");
  assert.equal(chainLabel("ethereum"), "Ethereum");
  assert.equal(chainShort("bsc"), "BNB");
  assert.equal(chainShort("base"), "BASE");
  assert.ok(isEvmChain("base") && isEvmChain("bsc") && !isEvmChain("solana"));
});

test("explorer links follow the coin's chain", () => {
  assert.equal(explorerToken("base", "0xabc"), "https://basescan.org/token/0xabc");
  assert.equal(explorerToken("bsc", "0xabc"), "https://bscscan.com/token/0xabc");
  assert.equal(explorerToken("solana", "Mint1"), "https://solscan.io/token/Mint1");
  assert.equal(explorerTx("bsc", "0xff"), "https://bscscan.com/tx/0xff");
});

test("wrapped natives and stablecoins are not memes", () => {
  assert.equal(isMemeCandidate("base", "0x4200000000000000000000000000000000000006"), false);
  assert.equal(isMemeCandidate("bsc", "0xBB4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c"), false);
  assert.equal(isMemeCandidate("base", "0x1111111111111111111111111111111111111111", "USDC"), false);
  assert.equal(isMemeCandidate("base", "0x1111111111111111111111111111111111111111", "BRETT"), true);
  assert.equal(isMemeCandidate("solana", "So11111111111111111111111111111111111111112", "SOL"), true);
});

test("gecko ids map to addresses on the right network only", () => {
  assert.equal(geckoTokenAddress("base_0xabc", "base"), "0xabc");
  assert.equal(geckoTokenAddress("bsc_0xabc", "base"), null);
  assert.equal(geckoTokenAddress(undefined, "bsc"), null);
});

test("evm addresses", () => {
  assert.ok(isEvmAddress("0x4200000000000000000000000000000000000006"));
  assert.ok(!isEvmAddress("0x42"));
  assert.ok(!isEvmAddress("So11111111111111111111111111111111111111112"));
});

test("balanceByChain keeps a floor of each listed chain", () => {
  const rows = [
    ...Array.from({ length: 10 }, (_, i) => ({ id: `s${i}`, chain: "solana", volume: 1000 - i })),
    { id: "b1", chain: "base", volume: 5 },
    { id: "b2", chain: "base", volume: 4 },
    { id: "n1", chain: "bsc", volume: 3 },
  ];
  const out = balanceByChain(rows, 5, 2, ["base", "bsc"]);
  assert.equal(out.filter((row) => row.chain === "solana").length, 5);
  assert.deepEqual(out.filter((row) => row.chain === "base").map((row) => row.id), ["b1", "b2"]);
  assert.deepEqual(out.filter((row) => row.chain === "bsc").map((row) => row.id), ["n1"]);
  // Sorted by volume.
  assert.deepEqual(out.map((row) => row.volume), [...out.map((row) => row.volume)].sort((a, b) => b - a));
});

test("trending keeps big non-meme Base and BNB tokens out", () => {
  const now = Date.parse("2026-12-07T14:00:00Z");
  const day = 86_400_000;
  // Tokenized stocks, governance and network tokens.
  assert.equal(looksLikeMeme({ chain: "base", name: "NVIDIA Corporation", symbol: "NVDAc", marketCap: 10_000_000 }, now), false);
  assert.equal(looksLikeMeme({ chain: "base", name: "Tesla xStock", symbol: "TSLAx", marketCap: 5_000_000 }, now), false);
  assert.equal(looksLikeMeme({ chain: "bsc", name: "Alaya Governance Token", symbol: "AGT", marketCap: 100_000_000 }, now), false);
  assert.equal(looksLikeMeme({ chain: "base", name: "Impossible Cloud Network Token", symbol: "ICNT", marketCap: 69_000_000 }, now), false);
  // Big and old: out unless a known meme.
  assert.equal(looksLikeMeme({ chain: "bsc", name: "ARK", symbol: "ARK", marketCap: 178_000_000, created: now - 400 * day }, now), false);
  assert.equal(looksLikeMeme({ chain: "base", name: "Venice Token", symbol: "VVV", marketCap: 1_100_000_000, created: now - 300 * day }, now), false);
  assert.equal(looksLikeMeme({ chain: "base", name: "Brett", symbol: "BRETT", marketCap: 400_000_000, created: now - 600 * day }, now), true);
  // No pool age: only the very biggest are dropped.
  assert.equal(looksLikeMeme({ chain: "bsc", name: "Big", symbol: "BIG", marketCap: 900_000_000 }, now), false);
  assert.equal(looksLikeMeme({ chain: "bsc", name: "Mid", symbol: "MID", marketCap: 150_000_000 }, now), true);
  // New coins pump past $100M and still count; small coins always count.
  assert.equal(looksLikeMeme({ chain: "bsc", name: "Super Inu", symbol: "SI", marketCap: 165_000_000, created: now - 1 * day }, now), true);
  assert.equal(looksLikeMeme({ chain: "bsc", name: "Banana For Scale", symbol: "BANANAS31", marketCap: 40_000_000, created: now - 700 * day }, now), true);
  // Solana is untouched.
  assert.equal(looksLikeMeme({ chain: "solana", name: "Some Corporation", symbol: "ABCc", marketCap: 2_000_000_000 }, now), true);
});
