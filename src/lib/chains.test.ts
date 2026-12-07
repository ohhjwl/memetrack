import { test } from "node:test";
import assert from "node:assert/strict";
import { balanceByChain, chainByEvmId, chainLabel, chainShort, CHAINS, DESK_CHAINS, EVM_CHAINS, explorerToken, explorerTx, FLOOR_CHAINS, geckoTokenAddress, isDeskChain, isEvmAddress, isEvmChain, isMemeCandidate, KNOWN_CHAINS, NOT_MEMES, TRENDING_FLOORS } from "./chains.ts";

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

test("Ethereum, Arbitrum and Avalanche are full desk chains", () => {
  for (const chain of ["ethereum", "arbitrum", "avalanche"]) {
    assert.ok(isDeskChain(chain) && isEvmChain(chain), chain);
    const meta = CHAINS[chain as "ethereum"];
    assert.ok(meta.goplus && meta.kyber && meta.rpc.startsWith("https://") && meta.evmId, chain);
    assert.equal(meta.buyPresets.length, 4);
  }
  assert.equal(chainShort("ethereum"), "ETH");
  assert.equal(chainLabel("arbitrum"), "Arbitrum");
  assert.equal(chainLabel("avalanche"), "Avalanche");
  assert.equal(CHAINS.ethereum.gecko, "eth");
  assert.equal(CHAINS.avalanche.gecko, "avax");
  assert.equal(CHAINS.avalanche.native, "AVAX");
  assert.equal(explorerToken("ethereum", "0xabc"), "https://etherscan.io/token/0xabc");
  assert.equal(explorerTx("arbitrum", "0xff"), "https://arbiscan.io/tx/0xff");
  assert.equal(explorerToken("avalanche", "0xabc"), "https://snowtrace.io/token/0xabc");
  assert.equal(chainByEvmId(1), "ethereum");
  assert.equal(chainByEvmId(43114), "avalanche");
  assert.equal(chainByEvmId(999999), null);
  assert.ok(!isDeskChain("polygon") && !isDeskChain("toString"));
  assert.deepEqual(KNOWN_CHAINS, DESK_CHAINS);
});

test("every EVM chain has a not-meme list and unique ids", () => {
  const ids = new Set<number>();
  for (const chain of EVM_CHAINS) {
    assert.ok(NOT_MEMES[chain].size >= 5, chain);
    for (const address of NOT_MEMES[chain]) assert.equal(address, address.toLowerCase());
    const id = CHAINS[chain].evmId as number;
    assert.ok(!ids.has(id));
    ids.add(id);
  }
  assert.equal(isMemeCandidate("ethereum", "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2"), false);
  assert.equal(isMemeCandidate("arbitrum", "0x1111111111111111111111111111111111111111", "ARB"), false);
  assert.equal(isMemeCandidate("avalanche", "0x1111111111111111111111111111111111111111", "WAVAX"), false);
  assert.equal(isMemeCandidate("ethereum", "0x6982508145454ce325ddbe47a25d4ec3d2311933", "PEPE"), true);
});

test("the main list keeps a floor only for the busiest EVM chains", () => {
  assert.deepEqual(FLOOR_CHAINS, ["ethereum", "base", "bsc"]);
  assert.deepEqual(TRENDING_FLOORS, { ethereum: 12, base: 14, bsc: 14 });
});

test("balanceByChain takes a floor per chain", () => {
  const rows = [
    ...Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, chain: "solana", volume: 1000 - i })),
    ...Array.from({ length: 4 }, (_, i) => ({ id: `e${i}`, chain: "ethereum", volume: 50 - i })),
    ...Array.from({ length: 4 }, (_, i) => ({ id: `b${i}`, chain: "base", volume: 40 - i })),
  ];
  const out = balanceByChain(rows, 3, { ethereum: 3, base: 1 }, ["ethereum", "base"]);
  assert.equal(out.filter((row) => row.chain === "ethereum").length, 3);
  assert.equal(out.filter((row) => row.chain === "base").length, 1);
  assert.equal(out.filter((row) => row.chain === "solana").length, 3);
});
