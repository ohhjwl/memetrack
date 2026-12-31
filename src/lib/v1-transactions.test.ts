import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { TX_READ, mayMissOlder } from "./solana-rpc-core.ts";
import { fillFromTx, type ParsedTxLike } from "./swap-core.ts";
import { parseSwap, type ParsedTx } from "./wallet-tracker-core.ts";
import { classifyMove } from "./rug-watch-core.ts";

// Real version 1 swaps read from Solana mainnet on 2026-12-31, trimmed to the fields the site uses.
type Tx = ParsedTx & { version: number; slot: number; blockTime: number; transaction: { message: { accountKeys: { pubkey: string }[] } } };
const swaps = JSON.parse(readFileSync(new URL("./__fixtures__/v1-swaps.json", import.meta.url), "utf8")) as Record<string, { signature: string; tx: Tx }>;
const SOL = "So11111111111111111111111111111111111111112";

const expected = [
  { key: "pumpfun-buy", side: "buy", mint: "6cBBv23jfJWxSkNcghedxQsFp6cJyL9xBjPFCfTHBbvK", qty: 3287130.543235, fee: 179326 },
  { key: "pumpfun-sell", side: "sell", mint: "6cBBv23jfJWxSkNcghedxQsFp6cJyL9xBjPFCfTHBbvK", qty: 1263146.435554, fee: 6000 },
  { key: "pumpswap-buy", side: "buy", mint: "AQJS9yaBfijXooeLx9wxkZfuKKbU4a3gH9DXdJxRJRPx", qty: 708971.41607254, fee: 5000 },
  { key: "pumpswap-sell", side: "sell", mint: "AQJS9yaBfijXooeLx9wxkZfuKKbU4a3gH9DXdJxRJRPx", qty: 742844.239053207, fee: 5000 },
] as const;

for (const want of expected) {
  test(`a real version 1 ${want.key} reads as a ${want.side}`, () => {
    const { signature, tx } = swaps[want.key];
    const owner = tx.transaction.message.accountKeys[0].pubkey;
    assert.equal(tx.version, 1);
    const swap = parseSwap(tx, owner, signature);
    assert.equal(swap?.side, want.side);
    assert.equal(swap?.mint, want.mint);
    assert.ok(Math.abs((swap?.qty ?? 0) - want.qty) < 0.01);
    assert.ok((swap?.sol ?? 0) > 0.01, "the SOL side is read too");

    const fill = fillFromTx(tx as ParsedTxLike, owner, want.mint, SOL);
    assert.equal(fill?.networkFee, want.fee / 1e9);
    assert.ok(Math.abs(Math.abs(fill?.token ?? 0) - want.qty) < 0.01);
    assert.equal(Math.sign(fill?.sol ?? 0), want.side === "buy" ? -1 : 1);

    const pool = (address: string) => address === owner;
    const move = classifyMove({ ...tx, signature }, want.mint, owner, 1e9, pool);
    assert.equal(move?.kind, want.side, "the rug watch sees a dev's trade");
  });
}

test("every transaction read accepts version 1", () => {
  assert.equal(TX_READ.maxSupportedTransactionVersion, 1);
  const dir = new URL("..", import.meta.url).pathname;
  const files = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((name) => /\.tsx?$/.test(name) && !/\.test\./.test(name));
  const own = files.filter((name) => /maxSupportedTransactionVersion:/.test(readFileSync(join(dir, name), "utf8")));
  assert.deepEqual(own, [join("lib", "solana-rpc-core.ts")], "use TX_READ instead of a second copy");
});

test("an answer that may stop a day back is not taken as the whole history", () => {
  const list = (n: number) => Array.from({ length: n }, () => ({ signature: "x" }));
  assert.equal(mayMissOlder("getSignaturesForAddress", ["a", { limit: 50 }], list(50)), false);
  assert.equal(mayMissOlder("getSignaturesForAddress", ["a", { limit: 50 }], list(12)), true);
  assert.equal(mayMissOlder("getSignaturesForAddress", ["a"], []), true);
  assert.equal(mayMissOlder("getTransaction", ["sig"], null), true);
  assert.equal(mayMissOlder("getTransaction", ["sig"], { slot: 1 }), false);
  assert.equal(mayMissOlder("getBalance", ["a"], null), false);
});
