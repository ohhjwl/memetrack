import assert from "node:assert/strict";
import { test } from "node:test";
import {
  accountValue,
  addMargin,
  cancelOrder,
  closePosition,
  coinsToSettle,
  crossedLine,
  emptyBook,
  liquidationPrice,
  maintenance,
  maxLeverage,
  parseBook,
  parseMarkets,
  placeOrder,
  planOrder,
  PERP_START_CASH,
  setExits,
  settleCoin,
  settleInterval,
  TAKER_FEE,
  unrealized,
  walkBook,
  type CoinTape,
  type OrderBook,
  type PerpBook,
  type PerpCandle,
  type PerpInput,
  type PerpMarket,
} from "./perps-core.ts";

const MIN = 60_000;
const T0 = Math.floor(1_798_740_000_000 / 3_600_000) * 3_600_000;
const market: PerpMarket = { coin: "WIF", decimals: 2, maxLev: 10, tiers: [{ from: 0, lev: 10 }, { from: 20_000, lev: 5 }], mark: 100, oracle: 100, prevDay: 90, funding: 0.0001, openInterest: 1e6, volume: 1e6, delisted: false };
const deep: OrderBook = { bids: [{ px: 100, sz: 1e6 }], asks: [{ px: 100, sz: 1e6 }], at: 0 };
const order = (patch: Partial<PerpInput> = {}): PerpInput => ({ coin: "WIF", side: "long", type: "market", margin: 100, leverage: 5, price: null, tp: null, sl: null, ...patch });
const near = (a: number, b: number, tolerance = 1e-6) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not ${b}`);
let n = 0;
const id = () => `f${++n}`;
const flat = (t: number, px: number, patch: Partial<PerpCandle> = {}): PerpCandle => ({ t, o: px, h: px, l: px, c: px, ...patch });
const tape = (patch: Partial<CoinTape> = {}): CoinTape => ({ market, candles: [], candleMs: MIN, funding: [], ...patch });

function open(patch: Partial<PerpInput> = {}, book: PerpBook = emptyBook(), now = T0): PerpBook {
  const result = placeOrder(book, order(patch), market, deep, id(), now);
  assert.ok(result.ok, result.ok ? "" : result.reason);
  return result.book;
}

test("reads markets with their tiers, and drops ones with no price", () => {
  const body = [
    {
      universe: [
        { name: "BTC", szDecimals: 5, maxLeverage: 40, marginTableId: 56 },
        { name: "OLD", szDecimals: 1, maxLeverage: 3, marginTableId: 3, isDelisted: true },
        { name: "NONE", szDecimals: 1, maxLeverage: 3, marginTableId: 3 },
      ],
      marginTables: [[56, { description: "tiered 40x", marginTiers: [{ lowerBound: "0.0", maxLeverage: 40 }, { lowerBound: "150000000.0", maxLeverage: 20 }] }]],
    },
    [
      { markPx: "100000", oraclePx: "99990", prevDayPx: "98000", funding: "0.0000125", openInterest: "10", dayNtlVlm: "5000", midPx: null, premium: null },
      { markPx: "2", oraclePx: "2", prevDayPx: "2", funding: "0", openInterest: "0", dayNtlVlm: "0" },
      { markPx: null },
    ],
  ];
  const rows = parseMarkets(body);
  assert.deepEqual(rows.map((row) => row.coin), ["BTC", "OLD"]);
  assert.deepEqual(rows[0].tiers, [{ from: 0, lev: 40 }, { from: 150_000_000, lev: 20 }]);
  assert.equal(rows[0].openInterest, 1_000_000);
  assert.equal(rows[1].delisted, true);
  assert.deepEqual(rows[1].tiers, [{ from: 0, lev: 3 }]);
  assert.deepEqual(parseMarkets(null), []);
  assert.deepEqual(parseMarkets([{}, []]), []);
});

test("a market order pays the average price of the levels it eats", () => {
  const levels = [{ px: 10, sz: 5 }, { px: 11, sz: 5 }];
  assert.equal(walkBook(levels, 5), 10);
  assert.equal(walkBook(levels, 10), 10.5);
  assert.equal(walkBook(levels, 11), null);
  assert.equal(parseBook({ levels: [[{ px: "9", sz: "1" }], []] }), null);
});

test("maintenance margin is half the initial margin at top leverage, with no jump between tiers", () => {
  near(maintenance(market.tiers, 1_000), 50);
  near(maintenance(market.tiers, 20_000), 1_000);
  near(maintenance(market.tiers, 20_001), 1_000.1);
  assert.equal(maxLeverage(market.tiers, 19_999), 10);
  assert.equal(maxLeverage(market.tiers, 20_000), 5);
});

test("liquidation price leaves exactly the maintenance margin, long and short, in every tier", () => {
  for (const side of ["long", "short"] as const)
    for (const [size, margin] of [[5, 100], [150, 3_000], [400, 9_000]]) {
      const pos = { side, size, entry: 100, margin };
      const liq = liquidationPrice(pos, market.tiers)!;
      assert.ok(side === "long" ? liq < 100 : liq > 100);
      near(margin + unrealized(pos, liq), maintenance(market.tiers, size * liq), 1e-6);
    }
  assert.equal(liquidationPrice({ side: "long", size: 1, entry: 100, margin: 100 }, market.tiers), null, "1x long can't be liquidated");
});

test("opening takes margin and the fee, and adding averages the entry", () => {
  let book = open();
  assert.equal(book.positions[0].size, 5);
  near(book.cash, PERP_START_CASH - 100 - 500 * TAKER_FEE);
  const higher = { bids: [{ px: 120, sz: 100 }], asks: [{ px: 120, sz: 100 }], at: 0 };
  const more = placeOrder(book, order({ margin: 120 }), { ...market, mark: 120 }, higher, id(), T0 + 1);
  assert.ok(more.ok);
  book = more.book;
  assert.equal(book.positions.length, 1);
  assert.equal(book.positions[0].size, 10);
  assert.equal(book.positions[0].entry, 110);
  near(book.positions[0].margin, 220);
});

test("orders that make no sense are refused", () => {
  const reason = (patch: Partial<PerpInput>, book = emptyBook(), levels: OrderBook | null = deep, m = market) => {
    const result = placeOrder(book, order(patch), m, levels, id(), T0);
    return result.ok ? "" : result.reason;
  };
  assert.match(reason({ margin: 0 }), /how much margin/);
  assert.match(reason({ margin: 1, leverage: 2 }), /smallest position/);
  assert.match(reason({ leverage: 11 }), /allows 10x/);
  assert.match(reason({ margin: 3_000, leverage: 10 }), /allows 5x at this size/);
  assert.match(reason({ margin: 10_000, leverage: 1 }), /Not enough free/);
  assert.match(reason({ side: "short" }, open()), /Close that first/);
  assert.match(reason({ tp: 90 }), /above the price/);
  assert.match(reason({ sl: 110 }), /below the price/);
  assert.match(reason({ sl: 80 }), /past the liquidation/);
  assert.match(reason({ type: "limit", price: 101 }), /fill right now/);
  assert.match(reason({}, emptyBook(), { bids: deep.bids, asks: [{ px: 100, sz: 1 }], at: 0 }), /order book can fill/);
  assert.match(reason({}, emptyBook(), { bids: deep.bids, asks: [{ px: 130, sz: 100 }], at: 0 }), /too far/);
  assert.match(reason({}, emptyBook(), null), /isn't answering/);
  assert.match(reason({}, emptyBook(), deep, { ...market, delisted: true }), /no longer traded/);
});

test("closing pays margin back with the P&L, all fees in, and part closes keep the rest", () => {
  const start = open();
  const up = { ...market, mark: 110 };
  const levels = { bids: [{ px: 110, sz: 100 }], asks: [{ px: 110, sz: 100 }], at: 0 };
  const half = closePosition(start, start.positions[0].id, 0.5, up, levels, id(), T0);
  assert.ok(half.ok);
  assert.equal(half.book.positions[0].size, 2.5);
  near(half.book.positions[0].margin, 50);
  const all = closePosition(half.book, start.positions[0].id, 1, up, levels, id(), T0);
  assert.ok(all.ok);
  assert.equal(all.book.positions.length, 0);
  const total = half.fills[0].pnl! + all.fills[0].pnl!;
  near(total, 50 - 500 * TAKER_FEE - 550 * TAKER_FEE);
  near(all.book.cash, PERP_START_CASH + total);
  // What would be left is too small to trade, so all of it goes.
  const crumbs = closePosition(start, start.positions[0].id, 0.99, up, levels, id(), T0);
  assert.ok(crumbs.ok && crumbs.book.positions.length === 0);
});

test("a dip in a candle liquidates, and the loss is the margin and what was already paid", () => {
  const book = open({ leverage: 10 });
  const { book: after, fills } = settleCoin(book, "WIF", tape({ candles: [flat(T0, 100, { l: 94 }), flat(T0 + MIN, 100)] }), T0 + 3 * MIN, id);
  assert.equal(after.positions.length, 0);
  assert.equal(fills[0].kind, "liq");
  near(fills[0].price, 95 - (5 - 4.736842105) , 0.3);
  near(fills[0].pnl!, -100 - 1_000 * TAKER_FEE);
  near(after.cash, PERP_START_CASH + fills[0].pnl!);
});

test("a stop is hit before liquidation, and wins over a take profit in the same candle", () => {
  const book = open({ leverage: 10, sl: 97, tp: 105 });
  const wild = settleCoin(book, "WIF", tape({ candles: [flat(T0, 100, { l: 80, h: 120 })] }), T0 + 2 * MIN, id);
  assert.equal(wild.fills[0].kind, "sl");
  assert.equal(wild.fills[0].price, 97);
  const up = settleCoin(book, "WIF", tape({ candles: [flat(T0, 100, { l: 98, h: 120 })] }), T0 + 2 * MIN, id);
  assert.equal(up.fills[0].kind, "tp");
  assert.equal(up.fills[0].price, 105);
  // The market opened past the stop: it fills there, not at the stop.
  const gap = settleCoin(book, "WIF", tape({ candles: [flat(T0, 96)] }), T0 + 2 * MIN, id);
  assert.equal(gap.fills[0].price, 96);
  // Past the liquidation price too: nothing left to save.
  assert.equal(settleCoin(book, "WIF", tape({ candles: [flat(T0, 80)] }), T0 + 2 * MIN, id).fills[0].kind, "liq");
});

test("shorts settle the other way round", () => {
  const book = open({ side: "short", leverage: 10, tp: 95, sl: 103 });
  assert.equal(settleCoin(book, "WIF", tape({ candles: [flat(T0, 100, { h: 104 })] }), T0 + 2 * MIN, id).fills[0].kind, "sl");
  const win = settleCoin(book, "WIF", tape({ candles: [flat(T0, 100, { l: 94 })] }), T0 + 2 * MIN, id);
  assert.equal(win.fills[0].kind, "tp");
  assert.ok(win.fills[0].pnl! > 0);
});

test("prices from before the position, and from the unfinished candle, don't count", () => {
  const book = open({ leverage: 10 }, emptyBook(), T0 + 30_000);
  const crash = flat(T0, 100, { l: 50 });
  assert.equal(settleCoin(book, "WIF", tape({ candles: [crash] }), T0 + 5 * MIN, id).fills.length, 0);
  const early = settleCoin(open({ leverage: 10 }), "WIF", tape({ candles: [flat(T0, 100, { l: 50 })] }), T0 + 30_000, id);
  assert.equal(early.fills.length, 0);
  // ...but it is read whole once it has ended.
  assert.equal(settleCoin(early.book, "WIF", tape({ candles: [flat(T0, 100, { l: 50 })] }), T0 + MIN, id).fills[0].kind, "liq");
});

test("funding moves from longs to shorts once an hour and brings liquidation closer", () => {
  const funding = [{ t: T0, rate: 0.01 }, { t: T0 + 3_600_050, rate: 0.01 }];
  const long = open();
  const once = settleCoin(long, "WIF", tape({ funding }), T0 + 3_700_000, id).book;
  near(once.positions[0].margin, 95);
  near(once.positions[0].funding, 5);
  near(settleCoin(once, "WIF", tape({ funding }), T0 + 3_800_000, id).book.positions[0].margin, 95);
  assert.ok(liquidationPrice(once.positions[0], market.tiers)! > liquidationPrice(long.positions[0], market.tiers)!);
  near(settleCoin(open({ side: "short" }), "WIF", tape({ funding }), T0 + 3_700_000, id).book.positions[0].margin, 105);
  // Funding can't take more than the margin.
  const gone = settleCoin(long, "WIF", tape({ funding: [{ t: T0 + 10, rate: 5 }] }), T0 + MIN, id);
  assert.equal(gone.fills[0].kind, "liq");
  near(gone.book.cash, long.cash);
  near(gone.fills[0].pnl!, -100 - 500 * TAKER_FEE);
});

test("a limit order holds its money, fills at its price, and can be stopped out in the same candle", () => {
  const book = open({ type: "limit", price: 95, leverage: 10, sl: 92 });
  assert.equal(book.positions.length, 0);
  near(accountValue(book, {}), PERP_START_CASH);
  const back = cancelOrder(book, book.orders[0].id);
  assert.ok(back.ok);
  near(back.book.cash, PERP_START_CASH);
  const touched = settleCoin(book, "WIF", tape({ candles: [flat(T0, 100, { l: 94 })] }), T0 + 2 * MIN, id);
  assert.deepEqual(touched.fills.map((row) => row.kind), ["limit"]);
  assert.equal(touched.book.positions[0].entry, 95);
  const through = settleCoin(book, "WIF", tape({ candles: [flat(T0, 100, { l: 91 })] }), T0 + 2 * MIN, id);
  assert.deepEqual(through.fills.map((row) => row.kind), ["limit", "sl"]);
  assert.equal(through.fills[1].price, 92);
});

test("a position filled at the live price is watched again straight away", () => {
  const book = open({ type: "limit", price: 95, leverage: 10, sl: 92 });
  const filled = settleCoin(book, "WIF", tape({ market: { ...market, mark: 95 } }), T0 + 10_000, id).book;
  const next = settleCoin(filled, "WIF", tape({ market: { ...market, mark: 91.9 } }), T0 + 15_000, id);
  assert.equal(next.fills[0]?.kind, "sl");
});

test("a limit against an open position is cancelled and paid back", () => {
  const resting = open({ type: "limit", side: "long", price: 95 });
  const both = open({ side: "short", margin: 50, leverage: 2 }, resting);
  const result = settleCoin(both, "WIF", tape({ candles: [flat(T0, 100, { l: 94 })] }), T0 + 2 * MIN, id);
  assert.equal(result.fills[0].kind, "cancelled");
  assert.equal(result.book.orders.length, 0);
  near(result.book.cash, both.cash + both.orders[0].margin + both.orders[0].fee);
});

test("a market that ends closes the position and frees the orders", () => {
  const book = open({ type: "limit", price: 90 }, open());
  const { book: after, fills } = settleCoin(book, "WIF", tape({ market: { ...market, delisted: true } }), T0 + MIN, id);
  assert.equal(fills[0].kind, "delisted");
  assert.deepEqual([after.positions.length, after.orders.length], [0, 0]);
  near(after.cash, PERP_START_CASH - 500 * TAKER_FEE);
});

test("stops can be moved, margin added, and the browser knows when a line is crossed", () => {
  const book = open({ leverage: 10 });
  const pid = book.positions[0].id;
  assert.equal(setExits(book, pid, null, 101, market, T0).ok, false);
  const set = setExits(book, pid, 110, 97, market, T0);
  assert.ok(set.ok);
  assert.equal(crossedLine(set.book, market), false);
  assert.equal(crossedLine(set.book, { ...market, mark: 96.9 }), true);
  assert.equal(crossedLine(set.book, { ...market, mark: 110 }), true);
  const safer = addMargin(book, pid, 100, T0);
  assert.ok(safer.ok);
  assert.ok(liquidationPrice(safer.book.positions[0], market.tiers)! < liquidationPrice(book.positions[0], market.tiers)!);
  assert.equal(addMargin(book, pid, 1e9, T0).ok, false);
  assert.equal(book.positions[0].margin, 100, "changes never touch the book they were given");
});

test("reads go back far enough", () => {
  assert.equal(settleInterval(3_600_000).id, "1m");
  assert.equal(settleInterval(10 * 86_400_000).id, "15m");
  assert.equal(settleInterval(90 * 86_400_000).id, "1h");
  const book = open({ type: "limit", price: 90 }, open(), T0 + 5);
  assert.deepEqual(coinsToSettle(book).get("WIF"), { from: T0, fundedTo: T0 });
  assert.ok(planOrder(order(), market, deep, null).ok);
});
