import { test } from "node:test";
import assert from "node:assert/strict";
import { combineWallets, holdingsCsv, openCosts, parseExcluded, walletsToRead, type WalletSnapshot } from "./multi-wallet-core.ts";

const A = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const B = "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1";
const C = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";

function holding(mint: string, symbol: string, qty: number, price: number, change24 = 0) {
  return { mint, symbol, name: symbol, qty, price, usd: qty * price, marketCap: 1e6, liquidity: 1e5, change24, pair: "p" };
}

function snap(address: string, sol: number, holdings: ReturnType<typeof holding>[], extra: Partial<WalletSnapshot> = {}): WalletSnapshot {
  return { address, sol, solUsd: 200, holdings, unpriced: 0, checkedAt: 1000, ...extra };
}

test("merges the same coin across wallets and sums SOL", () => {
  const out = combineWallets([
    snap(A, 1, [holding(BONK, "BONK", 1000, 0.01), holding(WIF, "WIF", 10, 2)]),
    snap(B, 0.5, [holding(BONK, "BONK", 3000, 0.01)]),
  ]);
  assert.equal(out.sol, 1.5);
  assert.equal(out.solValue, 300);
  assert.equal(out.coins.length, 2);
  const bonk = out.coins.find((coin) => coin.mint === BONK)!;
  assert.equal(bonk.qty, 4000);
  assert.equal(bonk.usd, 40);
  assert.deepEqual(bonk.wallets.map((row) => row.address), [B, A]);
  assert.equal(out.totalUsd, 300 + 40 + 20);
  assert.equal(out.counted, 2);
  // Biggest coin first.
  assert.equal(out.coins[0].mint, BONK);
});

test("wallet shares add up to 1 and excluded wallets stay out of totals", () => {
  const out = combineWallets([snap(A, 1, []), snap(B, 1, []), snap(C, 2, [])], { excluded: [C] });
  assert.equal(out.totalUsd, 400);
  assert.equal(out.counted, 2);
  const c = out.wallets.find((row) => row.address === C)!;
  assert.equal(c.included, false);
  assert.equal(c.usd, 400, "an excluded wallet still shows its own value");
  assert.equal(c.share, 0);
  const shares = out.wallets.reduce((sum, row) => sum + row.share, 0);
  assert.ok(Math.abs(shares - 1) < 1e-9);
});

test("a wallet that failed to read counts as zero and is flagged", () => {
  const out = combineWallets([snap(A, 1, []), snap(B, 5, [holding(BONK, "BONK", 1, 1)], { error: "RPC busy" })]);
  assert.equal(out.totalUsd, 200);
  assert.equal(out.counted, 1);
  const b = out.wallets.find((row) => row.address === B)!;
  assert.equal(b.included, false);
  assert.equal(b.error, "RPC busy");
});

test("duplicate addresses are only counted once", () => {
  const out = combineWallets([snap(A, 1, []), snap(A, 1, [])]);
  assert.equal(out.sol, 1);
  assert.equal(out.wallets.length, 1);
});

test("24h change is measured against the value a day ago", () => {
  // Worth $200 now after +100% => was $100, so +$100. SOL has no 24h move here.
  const out = combineWallets([snap(A, 0, [holding(BONK, "BONK", 100, 2, 100)])]);
  assert.equal(out.change24Usd, 100);
  assert.equal(out.change24Pct, 100);
  // -100% doesn't blow up.
  const dead = combineWallets([snap(A, 0, [holding(WIF, "WIF", 1, 1, -100)])]);
  assert.ok(Number.isFinite(dead.change24Usd));
});

test("open P&L uses average cost per wallet, only on the part with a known cost", () => {
  const fills = [
    { time: 1, side: "buy" as const, wallet: A, tokenId: `solana:${BONK}`, price: 0.005, usd: 5 }, // 1000 @ 0.005
    { time: 2, side: "buy" as const, wallet: A, tokenId: `solana:${BONK}`, price: 0.015, usd: 15 }, // 1000 @ 0.015 -> avg 0.01
    { time: 3, side: "sell" as const, wallet: A, tokenId: `solana:${BONK}`, price: 0.02, usd: 10 }, // sell 500
  ];
  const costs = openCosts(fills);
  const book = costs.get(`${A}|solana:${BONK}`)!;
  assert.ok(Math.abs(book.qty - 1500) < 1e-9);
  assert.ok(Math.abs(book.cost - 15) < 1e-9);

  // Wallet A holds 2000 now (500 came in by transfer: no cost), price 0.02.
  // Wallet B holds BONK bought elsewhere: no cost known.
  const out = combineWallets(
    [snap(A, 0, [holding(BONK, "BONK", 2000, 0.02)]), snap(B, 0, [holding(BONK, "BONK", 1000, 0.02), holding(WIF, "WIF", 1, 2)])],
    { fills },
  );
  const bonk = out.coins.find((coin) => coin.mint === BONK)!;
  assert.ok(Math.abs((bonk.openPnl ?? 0) - 1500 * (0.02 - 0.01)) < 1e-9);
  assert.ok(Math.abs(bonk.cost - 15) < 1e-9);
  assert.equal(out.coins.find((coin) => coin.mint === WIF)!.openPnl, null);
  assert.equal(out.costKnown, 1);
  assert.ok(Math.abs(out.openPnl - 15) < 1e-9);
});

test("a full sell resets the cost so the next buy starts clean", () => {
  const fills = [
    { time: 1, side: "buy" as const, wallet: A, tokenId: "solana:x", price: 1, usd: 10 },
    { time: 2, side: "sell" as const, wallet: A, tokenId: "solana:x", price: 2, usd: 20 },
    { time: 3, side: "buy" as const, wallet: A, tokenId: "solana:x", price: 4, usd: 8 },
  ];
  const book = openCosts(fills).get(`${A}|solana:x`)!;
  assert.equal(book.qty, 2);
  assert.equal(book.cost, 8);
});

test("walletsToRead adds an unsaved connected wallet, dedupes and caps", () => {
  assert.deepEqual(walletsToRead([{ address: A }, { address: B }], C), [A, B, C]);
  assert.deepEqual(walletsToRead([{ address: A }], A), [A]);
  assert.deepEqual(walletsToRead([], null), []);
  assert.equal(walletsToRead(Array.from({ length: 10 }, (_, i) => ({ address: `w${i}` })), "x").length, 8);
});

test("parseExcluded tolerates junk", () => {
  assert.deepEqual(parseExcluded(null), []);
  assert.deepEqual(parseExcluded("not json"), []);
  assert.deepEqual(parseExcluded(JSON.stringify({ excluded: [A, 3, B] })), [A, B]);
});

test("CSV lists SOL and each coin per wallet, skipping excluded wallets", () => {
  const out = combineWallets([snap(A, 1, [holding(BONK, "BONK", 10, 1)]), snap(B, 2, [])], { excluded: [B] });
  const csv = holdingsCsv(out, (address) => (address === A ? 'Main, "hot"' : "B")).split("\n");
  assert.equal(csv[0], "wallet,address,coin,mint,amount,price_usd,value_usd");
  assert.equal(csv.length, 3);
  assert.ok(csv[1].startsWith('"Main, ""hot""",'));
  assert.ok(csv[2].includes(BONK));
  assert.ok(!csv.some((row) => row.includes(B)));
});
