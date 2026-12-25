import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Keypair, VersionedTransaction } from "@solana/web3.js";
import { createCoinIx, firstBuyIx, firstBuyTokens, launchTransaction, openTokenAccountIx, parsePumpGlobal, planLaunch, type PumpGlobal } from "./pump-create-core.ts";

/** Made with pump.fun's own SDK (@pump-fun/pump-sdk 4.3.2), so these check our bytes against theirs. */
const sdk = JSON.parse(readFileSync(new URL("./__fixtures__/pump-create.json", import.meta.url), "utf8"));
const hex = (bytes: ArrayLike<number>) => Buffer.from(Array.from(bytes)).toString("hex");
const dump = (ix: { programId: { toBase58(): string }; keys: { pubkey: { toBase58(): string }; isSigner: boolean; isWritable: boolean }[]; data: ArrayLike<number> }) => ({
  programId: ix.programId.toBase58(),
  keys: ix.keys.map((k) => [k.pubkey.toBase58(), k.isSigner, k.isWritable]),
  data: hex(ix.data),
});
const global = parsePumpGlobal(new Uint8Array(Buffer.from(sdk.global, "hex"))) as PumpGlobal;
const blockhash = sdk.mint as string;
const uri = "https://www.memetrack.lol/api/cm/abcdefghij";

test("create, open account and first buy match pump.fun's SDK byte for byte", async () => {
  const base = { mint: sdk.mint, user: sdk.user };
  assert.deepEqual(dump(await createCoinIx({ ...base, name: "Test Coin 🐸", symbol: "TESTC", uri: sdk.uri })), sdk.create);
  assert.deepEqual(dump(await openTokenAccountIx(base)), sdk.ata);
  assert.deepEqual(dump(await firstBuyIx({ ...base, feeRecipient: sdk.feeRecipient, buybackRecipient: sdk.buyback, tokens: 3_500_000_000_000n, maxLamports: 100_000_000n })), sdk.buy);
});

test("reads pump.fun's settings account and refuses anything else", () => {
  assert.equal(global.virtualTokens, 1_073_000_000_000_000n);
  assert.equal(global.virtualSol, 30_000_000_000n);
  assert.equal(global.feeBps, 125);
  assert.equal(global.createEnabled, true);
  assert.equal(global.feeRecipient, sdk.feeRecipient);
  assert.equal(global.buybackRecipient, sdk.buyback);
  assert.equal(parsePumpGlobal(new Uint8Array(2000)), null);
  assert.equal(parsePumpGlobal(new Uint8Array(10)), null);
});

test("a first buy never costs more than was asked, fees included", () => {
  for (const sol of [10_000_000n, 1_000_000_000n, 20_000_000_000n]) {
    const tokens = firstBuyTokens(global, sol);
    // What the curve charges for exactly this many coins, plus fees.
    const cost = (tokens * global.virtualSol) / (global.virtualTokens - tokens) + 1n;
    const total = cost + (cost * BigInt(global.feeBps)) / 10_000n + 2n;
    assert.ok(total <= sol, `${total} > ${sol}`);
    assert.ok(total * 100n >= sol * 98n, "leaves less than 2% unspent");
  }
  assert.equal(firstBuyTokens(global, 0n), 0n);
});

test("a launch fits in one transaction, and the wallet and coin signatures both survive", async () => {
  const user = await Keypair.fromSeed(new Uint8Array(32).fill(2));
  const mint = await Keypair.fromSeed(new Uint8Array(32).fill(1));
  const base = { mint: sdk.mint, user: sdk.user, uri, priority: "auto" as const, global };
  const plan = await planLaunch({ ...base, name: "Moon Frog Deluxe", symbol: "MFROG", buySol: 0.5 });
  assert.equal(plan.instructions.length, 5);
  const tx = launchTransaction(plan, sdk.user, blockhash);
  assert.ok(tx);
  // The wallet signs first, then the coin's own key.
  await tx.sign([user]);
  const back = VersionedTransaction.deserialize(tx.serialize());
  await back.sign([mint]);
  assert.equal(back.signatures.length, 2);
  assert.ok(back.signatures.every((sig) => sig.some((b) => b !== 0)));

  const longest = { ...base, name: "x".repeat(32), symbol: "ABCDEFGHIJ" };
  assert.ok(launchTransaction(await planLaunch({ ...longest, buySol: 0 }), sdk.user, blockhash));
  // The longest name plus a first buy is over Solana's size limit; the form asks for a shorter name.
  assert.equal(launchTransaction(await planLaunch({ ...longest, buySol: 1 }), sdk.user, blockhash), null);
});
