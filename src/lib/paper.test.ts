import { test } from "node:test";
import assert from "node:assert/strict";
import { copyPasses, emptyBook, emptyFilter, paperBuy, paperSell, readBook, START_CASH, summarize } from "./paper.ts";
import type { Token } from "./market.ts";

const token = (price: number, id = "solana:WIF"): Token => ({
  id,
  chain: "solana",
  address: id.split(":")[1],
  pair: "",
  symbol: "WIF",
  name: "dogwifhat",
  price,
  change: { m5: 0, h1: 0, h6: 0, h24: 0 },
  volume: 0,
  liquidity: 1_000_000,
  marketCap: 1_000_000_000,
  url: "",
  dex: "raydium",
  buys24: 0,
  sells24: 0,
  buys5: 0,
  sells5: 0,
});

const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test("a new book starts with the paper cash and nothing else", () => {
  const book = emptyBook();
  assert.equal(book.cash, START_CASH);
  assert.deepEqual(book.lots, []);
  assert.deepEqual(book.fills, []);
});

test("buy spends cash, adds a lot and a fill", () => {
  const { book, error } = paperBuy(emptyBook(), token(2), 100, "quick", { id: "f1", time: 1 });
  assert.equal(error, undefined);
  assert.equal(book.cash, START_CASH - 100);
  assert.equal(book.lots.length, 1);
  close(book.lots[0].qty, 50);
  assert.equal(book.lots[0].cost, 100);
  assert.equal(book.fills[0].id, "f1");
  assert.equal(book.fills[0].side, "buy");
});

test("buying the same coin twice averages into one lot", () => {
  let book = paperBuy(emptyBook(), token(2), 100, "quick").book;
  book = paperBuy(book, token(4), 100, "quick").book;
  assert.equal(book.lots.length, 1);
  close(book.lots[0].qty, 75);
  assert.equal(book.lots[0].cost, 200);
});

test("buy limits: minimum, cash and price", () => {
  assert.equal(paperBuy(emptyBook(), token(1), 4.99, "quick").error, "Minimum paper buy is $5");
  assert.equal(paperBuy(emptyBook(), token(1), START_CASH + 1, "quick").error, "Not enough paper cash");
  assert.equal(paperBuy(emptyBook(), token(0), 50, "quick").error, "No price for that coin");
  assert.equal(paperBuy(emptyBook(), token(1), Number.NaN, "quick").error, "Minimum paper buy is $5");
  // the whole balance is allowed
  assert.equal(paperBuy(emptyBook(), token(1), START_CASH, "quick").book.cash, 0);
});

test("partial sell realizes P&L on the share sold", () => {
  const bought = paperBuy(emptyBook(), token(2), 100, "quick").book; // 50 coins, $100 cost
  const { book, error } = paperSell(bought, "solana:WIF", 0.5, 3); // 25 coins at $3
  assert.equal(error, undefined);
  close(book.fills[0].usd, 75);
  close(book.fills[0].pnl, 25);
  close(book.lots[0].qty, 25);
  close(book.lots[0].cost, 50);
  close(book.cash, START_CASH - 100 + 75);
});

test("a sell of 99.9% or more closes the position", () => {
  const bought = paperBuy(emptyBook(), token(2), 100, "quick").book;
  const { book } = paperSell(bought, "solana:WIF", 0.9995, 1);
  assert.equal(book.lots.length, 0);
  close(book.cash, START_CASH - 100 + 50);
  close(book.fills[0].pnl, -50);
});

test("sell guards: unknown coin, no price, empty or negative share", () => {
  const bought = paperBuy(emptyBook(), token(2), 100, "quick").book;
  assert.equal(paperSell(bought, "solana:NOPE", 1, 2).error, "You don't hold that coin");
  assert.equal(paperSell(bought, "solana:WIF", 1, 0).error, "No price to sell at");
  for (const bad of [0, -0.5, Number.NaN]) {
    const out = paperSell(bought, "solana:WIF", bad, 2);
    assert.equal(out.error, "Pick how much to sell");
    assert.equal(out.book, bought);
  }
});

test("summarize: equity, realized and unrealized add up", () => {
  let book = paperBuy(emptyBook(), token(2), 100, "quick").book;
  book = paperBuy(book, token(10, "solana:BONK"), 200, "quick").book;
  book = paperSell(book, "solana:WIF", 1, 3).book; // +50 realized
  const marks: Record<string, number> = { "solana:BONK": 12 }; // 20 coins -> 240, +40 open
  const sum = summarize(book, (id) => marks[id] ?? 0);
  close(sum.realized, 50);
  close(sum.unrealized, 40);
  close(sum.equity, START_CASH + 50 + 40);
  assert.equal(sum.sells, 1);
  assert.equal(sum.wins, 1);
});

test("summarize treats an unpriced coin as worth nothing, not NaN", () => {
  const book = paperBuy(emptyBook(), token(2), 100, "quick").book;
  const sum = summarize(book, () => Number.NaN);
  assert.ok(Number.isFinite(sum.equity));
  close(sum.equity, START_CASH - 100);
});

test("readBook survives junk and keeps good data", () => {
  assert.equal(readBook(null).cash, START_CASH);
  assert.equal(readBook("not json").cash, START_CASH);
  assert.equal(readBook("[1,2]").lots.length, 0);
  const saved = readBook(JSON.stringify({ cash: "abc", lots: [{ tokenId: "solana:A", symbol: "A", qty: 5, cost: 10, tpPct: 9000 }, { tokenId: 1 }, null] }));
  assert.equal(saved.cash, START_CASH);
  assert.equal(saved.lots.length, 1);
  assert.equal(saved.lots[0].tpPct, 500);
  assert.equal(saved.lots[0].name, "A");
});

test("readBook merges two lots of the same coin", () => {
  const raw = JSON.stringify({
    cash: 9000,
    lots: [
      { tokenId: "solana:A", symbol: "A", qty: 5, cost: 10 },
      { tokenId: "solana:A", symbol: "A", qty: 7, cost: 20 },
    ],
  });
  const book = readBook(raw);
  assert.equal(book.lots.length, 1);
  assert.equal(book.lots[0].qty, 12);
  assert.equal(book.lots[0].cost, 30);
  // and the whole position can be sold
  const sold = paperSell(book, "solana:A", 1, 3).book;
  assert.equal(sold.lots.length, 0);
  close(sold.cash, 9036);
});

test("fills are capped at 200, newest first", () => {
  let book = emptyBook();
  for (let i = 0; i < 205; i += 1) book = paperBuy(book, token(1), 5, "quick", { id: `f${i}`, time: i }).book;
  assert.equal(book.fills.length, 200);
  assert.equal(book.fills[0].id, "f204");
});

test("copy filter", () => {
  const buy = { symbol: "WIF", address: "AbC", marketCap: 50_000, liquidity: 10_000, created: Date.now() - 2 * 3_600_000 };
  assert.equal(copyPasses(emptyFilter(), buy), true);
  assert.equal(copyPasses({ ...emptyFilter(), minMcap: 100_000 }, buy), false);
  assert.equal(copyPasses({ ...emptyFilter(), minLiq: 20_000 }, buy), false);
  assert.equal(copyPasses({ ...emptyFilter(), maxAgeH: 1 }, buy), false);
  assert.equal(copyPasses({ ...emptyFilter(), blacklist: "bonk, wif" }, buy), false);
  assert.equal(copyPasses({ ...emptyFilter(), blacklist: "abc" }, buy), false);
});
