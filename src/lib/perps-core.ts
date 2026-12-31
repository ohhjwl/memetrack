/**
 * Paper perps, pure rules (tested in perps-core.test.ts). Shared by the server, which keeps the
 * book, and the browser, which previews orders and shows live P&L.
 *
 * Prices, funding and margin tiers are Hyperliquid's public market data. Nothing is ever sent to
 * an exchange. Margin is isolated: a position can lose what was put on it and no more.
 *
 * Two simplifications, both said on screen: a liquidation takes all of the position's margin
 * (Hyperliquid can hand a little back), and between checks a position is settled from candles
 * (trade prices) where the exchange uses its mark price.
 */

export const PERP_START_CASH = 10_000;
export const TAKER_FEE = 0.00045;
export const MAKER_FEE = 0.00015;
export const MIN_NOTIONAL = 10;
export const MAX_POSITIONS = 20;
export const MAX_ORDERS = 20;
export const HOUR_MS = 3_600_000;

export type PerpSide = "long" | "short";
/** From `from` dollars of position size, at most `lev` times leverage. */
export type PerpTier = { from: number; lev: number };

export type PerpMarket = {
  coin: string;
  decimals: number;
  maxLev: number;
  tiers: PerpTier[];
  mark: number;
  oracle: number;
  prevDay: number;
  /** Hourly rate. Positive: longs pay shorts. */
  funding: number;
  /** Dollars. */
  openInterest: number;
  volume: number;
  delisted: boolean;
};

export type PerpPosition = {
  id: string;
  coin: string;
  side: PerpSide;
  /** Coins. */
  size: number;
  entry: number;
  /** Dollars on the position now, after funding. */
  margin: number;
  tp: number | null;
  sl: number | null;
  /** Funding paid so far, dollars. Negative = received. */
  funding: number;
  /** Fees paid to open it. */
  fees: number;
  openedAt: number;
  /** Candles that start before this are already settled. */
  from: number;
  /** Funding hours up to this are already settled. */
  fundedTo: number;
};

export type PerpOrder = {
  id: string;
  coin: string;
  side: PerpSide;
  price: number;
  size: number;
  /** Set aside when placed, with the fee, so the order can always be paid for. */
  margin: number;
  fee: number;
  tp: number | null;
  sl: number | null;
  createdAt: number;
  from: number;
};

export type PerpBook = { cash: number; positions: PerpPosition[]; orders: PerpOrder[] };
export type PerpFillKind = "open" | "close" | "limit" | "tp" | "sl" | "liq" | "delisted" | "cancelled";
export type PerpFill = { id: string; coin: string; side: PerpSide; kind: PerpFillKind; size: number; price: number; fee: number; pnl: number | null; at: number };
export type PerpCandle = { t: number; o: number; h: number; l: number; c: number };
export type FundingRate = { t: number; rate: number };
export type BookLevel = { px: number; sz: number };
export type OrderBook = { bids: BookLevel[]; asks: BookLevel[]; at: number };

export type Result<T> = ({ ok: true } & T) | { ok: false; reason: string };

export const emptyBook = (): PerpBook => ({ cash: PERP_START_CASH, positions: [], orders: [] });
export const isLive = (book: PerpBook) => book.positions.length > 0 || book.orders.length > 0;

const sign = (side: PerpSide) => (side === "long" ? 1 : -1);
const num = (value: unknown) => {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) ? n : 0;
};

/* ---------- market data ---------- */

type RawMeta = {
  universe?: { name?: unknown; szDecimals?: unknown; maxLeverage?: unknown; marginTableId?: unknown; isDelisted?: unknown }[];
  marginTables?: [unknown, { marginTiers?: { lowerBound?: unknown; maxLeverage?: unknown }[] }][];
};
type RawCtx = Record<string, unknown>;

/** Reads Hyperliquid's `metaAndAssetCtxs` answer. Markets with no price are dropped. */
export function parseMarkets(body: unknown): PerpMarket[] {
  if (!Array.isArray(body) || body.length < 2) return [];
  const meta = body[0] as RawMeta | null;
  const ctxs = body[1] as RawCtx[] | null;
  if (!Array.isArray(meta?.universe) || !Array.isArray(ctxs)) return [];
  const tables = new Map((Array.isArray(meta.marginTables) ? meta.marginTables : []).map(([id, table]) => [num(id), table?.marginTiers ?? []]));
  const out: PerpMarket[] = [];
  meta.universe.forEach((row, i) => {
    const ctx = ctxs[i];
    const coin = typeof row?.name === "string" ? row.name : "";
    const mark = num(ctx?.markPx);
    const maxLev = Math.floor(num(row?.maxLeverage));
    if (!coin || !(mark > 0) || !(maxLev >= 1)) return;
    const tiers = (tables.get(num(row.marginTableId)) ?? [])
      .map((tier) => ({ from: num(tier.lowerBound), lev: Math.floor(num(tier.maxLeverage)) }))
      .filter((tier) => tier.lev >= 1)
      .sort((a, b) => a.from - b.from);
    out.push({
      coin,
      decimals: Math.min(8, Math.max(0, Math.floor(num(row.szDecimals)))),
      maxLev,
      tiers: tiers.length && tiers[0].from === 0 ? tiers : [{ from: 0, lev: maxLev }],
      mark,
      oracle: num(ctx.oraclePx) || mark,
      prevDay: num(ctx.prevDayPx),
      funding: num(ctx.funding),
      openInterest: num(ctx.openInterest) * mark,
      volume: num(ctx.dayNtlVlm),
      delisted: row.isDelisted === true,
    });
  });
  return out;
}

export function parsePerpCandles(body: unknown): (PerpCandle & { v: number })[] {
  if (!Array.isArray(body)) return [];
  return (body as Record<string, unknown>[])
    .map((row) => ({ t: num(row?.t), o: num(row?.o), h: num(row?.h), l: num(row?.l), c: num(row?.c), v: num(row?.v) }))
    .filter((row) => row.t > 0 && row.o > 0 && row.h > 0 && row.l > 0 && row.c > 0)
    .sort((a, b) => a.t - b.t);
}

export function parseBook(body: unknown): OrderBook | null {
  const raw = body as { levels?: unknown; time?: unknown } | null;
  if (!Array.isArray(raw?.levels) || raw.levels.length < 2) return null;
  const side = (rows: unknown) =>
    (Array.isArray(rows) ? (rows as Record<string, unknown>[]) : []).map((row) => ({ px: num(row?.px), sz: num(row?.sz) })).filter((row) => row.px > 0 && row.sz > 0);
  const bids = side(raw.levels[0]).sort((a, b) => b.px - a.px);
  const asks = side(raw.levels[1]).sort((a, b) => a.px - b.px);
  return bids.length && asks.length ? { bids, asks, at: num(raw.time) } : null;
}

export function parseFunding(body: unknown): FundingRate[] {
  if (!Array.isArray(body)) return [];
  return (body as Record<string, unknown>[])
    .map((row) => ({ t: num(row?.time), rate: num(row?.fundingRate) }))
    .filter((row) => row.t > 0)
    .sort((a, b) => a.t - b.t);
}

/** Coins people trade as memes, by Hyperliquid name ("k" = priced per 1,000). */
const MEMES = new Set("DOGE,kSHIB,kPEPE,kBONK,kFLOKI,kNEIRO,kLUNC,kDOGS,WIF,POPCAT,FARTCOIN,PNUT,MOODENG,TRUMP,MELANIA,PENGU,BRETT,TURBO,MEW,BOME,GOAT,CHILLGUY,NEIROETH,SPX,USELESS,CASHCAT,MEME,PEOPLE,MYRO,ANIME,BABY".split(","));
export const isMemePerp = (coin: string) => MEMES.has(coin);

/** Best price a market order of `size` coins would get by walking the book. Null: not enough on the book. */
export function walkBook(levels: BookLevel[], size: number): number | null {
  let left = size;
  let cost = 0;
  for (const level of levels) {
    const take = Math.min(left, level.sz);
    cost += take * level.px;
    left -= take;
    if (left <= size * 1e-9) return cost / size;
  }
  return null;
}

/** Perp prices need more digits than coin prices: with leverage, a tenth of a percent matters. */
export function perpPrice(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  if (n >= 1000) return `$${n.toLocaleString("en-US", { minimumFractionDigits: n < 10_000 ? 1 : 0, maximumFractionDigits: 1 })}`;
  if (n >= 1) return `$${n.toFixed(n >= 100 ? 2 : 3)}`;
  return `$${Number(n.toPrecision(5)).toFixed(Math.min(10, 4 - Math.floor(Math.log10(n || 1)))).replace(/0+$/, "")}`;
}

/* ---------- margin ---------- */

/** Rate and deduction per tier, so that the maintenance margin has no jump where a tier starts. */
function maintenanceTiers(tiers: PerpTier[]) {
  let rate = 0;
  let deduct = 0;
  return tiers.map((tier, i) => {
    const next = 1 / (2 * tier.lev);
    if (i > 0) deduct += tier.from * (next - rate);
    rate = next;
    return { from: tier.from, to: tiers[i + 1]?.from ?? Infinity, rate, deduct };
  });
}

/** Margin a position of this size must keep: half of what it needs at the highest leverage. */
export function maintenance(tiers: PerpTier[], notional: number): number {
  const row = maintenanceTiers(tiers).filter((tier) => notional >= tier.from).at(-1);
  return row ? notional * row.rate - row.deduct : 0;
}

export function maxLeverage(tiers: PerpTier[], notional: number): number {
  return tiers.filter((tier) => notional >= tier.from).at(-1)?.lev ?? 1;
}

type Held = Pick<PerpPosition, "side" | "size" | "entry" | "margin">;

/** Price at which the margin left equals the maintenance margin. Null when no price gets there. */
export function liquidationPrice(pos: Held, tiers: PerpTier[]): number | null {
  const s = sign(pos.side);
  for (const tier of maintenanceTiers(tiers)) {
    const at = (s * pos.size * pos.entry - pos.margin - tier.deduct) / (pos.size * (s - tier.rate));
    const notional = at * pos.size;
    if (at > pos.entry * 1e-6 && notional >= tier.from * (1 - 1e-9) && notional <= tier.to * (1 + 1e-9)) return at;
  }
  return null;
}

export const unrealized = (pos: Held, mark: number) => sign(pos.side) * pos.size * (mark - pos.entry);
export const leverageOf = (pos: Held, mark: number) => {
  const equity = pos.margin + unrealized(pos, mark);
  return equity > 0 ? (pos.size * mark) / equity : Infinity;
};

/** Free cash, plus what resting orders hold, plus every position's margin and open P&L. */
export function accountValue(book: PerpBook, marks: Record<string, number>): number {
  return (
    book.cash +
    book.orders.reduce((sum, row) => sum + row.margin + row.fee, 0) +
    book.positions.reduce((sum, row) => sum + Math.max(0, row.margin + unrealized(row, marks[row.coin] ?? row.entry)), 0)
  );
}

/* ---------- orders ---------- */

export type PerpInput = {
  coin: string;
  side: PerpSide;
  type: "market" | "limit";
  /** Dollars to put up. The position is this times the leverage. */
  margin: number;
  leverage: number;
  /** Limit orders only. */
  price: number | null;
  tp: number | null;
  sl: number | null;
};

const floorTo = (value: number, decimals: number) => {
  const unit = 10 ** decimals;
  return Math.floor(value * unit * (1 + 1e-12)) / unit;
};

function exitProblem(side: PerpSide, tp: number | null, sl: number | null, price: number, liq: number | null): string {
  const s = sign(side);
  if (tp != null && !((tp - price) * s > 0)) return `A ${side}'s take profit goes ${side === "long" ? "above" : "below"} the price`;
  if (sl != null && !((price - sl) * s > 0)) return `A ${side}'s stop loss goes ${side === "long" ? "below" : "above"} the price`;
  if (sl != null && liq != null && (sl - liq) * s <= 0) return "That stop is past the liquidation price, so it would never be reached";
  return "";
}

export type Plan = { size: number; price: number; notional: number; margin: number; fee: number; liq: number | null };

/** What an order would do: size, price, fee and liquidation price. Used for the preview and by the server. */
export function planOrder(input: PerpInput, market: PerpMarket, levels: OrderBook | null, held: PerpPosition | null): Result<{ plan: Plan }> {
  const fail = (reason: string) => ({ ok: false as const, reason });
  if (market.delisted) return fail(`${market.coin} is no longer traded`);
  if (!(input.margin > 0)) return fail("Enter how much margin to use");
  if (!(input.leverage >= 1)) return fail("Leverage starts at 1x");
  if (held && held.side !== input.side) return fail(`You're ${held.side} ${market.coin}. Close that first`);
  const limit = input.type === "limit";
  if (limit) {
    if (!(input.price && input.price > 0)) return fail("Enter a limit price");
    if (input.side === "long" ? input.price >= market.mark : input.price <= market.mark) return fail("That limit would fill right now. Use a market order");
  }
  const guess = limit ? input.price! : market.mark;
  const size = floorTo((input.margin * input.leverage) / guess, market.decimals);
  if (!(size * guess >= MIN_NOTIONAL)) return fail(`The smallest position is $${MIN_NOTIONAL}. Add margin or leverage`);
  if (!limit && !levels) return fail("The order book isn't answering. Try again in a moment");
  const price = limit ? guess : walkBook(input.side === "long" ? levels!.asks : levels!.bids, size);
  if (price == null) return fail("That's more than the order book can fill right now. Use a smaller size");
  const notional = size * price;
  const top = maxLeverage(market.tiers, notional + (held ? held.size * price : 0));
  if (input.leverage > top) return fail(`${market.coin} allows ${top}x at this size`);
  const margin = notional / input.leverage;
  const after = held ? merge(held, size, price, margin) : { side: input.side, size, entry: price, margin };
  const liq = liquidationPrice(after, market.tiers);
  // A thin book can fill so far from the mark that the position would be closed at once.
  if (!limit && liq != null && (market.mark - liq) * sign(input.side) <= 0) return fail("At this size the book fills too far from the price. Use a smaller size");
  const problem = exitProblem(input.side, input.tp, input.sl, guess, liq);
  if (problem) return fail(problem);
  return { ok: true, plan: { size, price, notional, margin, fee: notional * (limit ? MAKER_FEE : TAKER_FEE), liq } };
}

function merge(pos: Held, size: number, price: number, margin: number): Held {
  const total = pos.size + size;
  return { side: pos.side, size: total, entry: (pos.entry * pos.size + price * size) / total, margin: pos.margin + margin };
}

type Added = { id: string; coin: string; side: PerpSide; size: number; price: number; margin: number; fee: number; tp: number | null; sl: number | null };

function addToBook(book: PerpBook, row: Added, now: number): PerpPosition {
  const held = book.positions.find((pos) => pos.coin === row.coin);
  if (held) {
    Object.assign(held, merge(held, row.size, row.price, row.margin));
    if (row.tp != null) held.tp = row.tp;
    if (row.sl != null) held.sl = row.sl;
    held.fees += row.fee;
    held.from = now;
    return held;
  }
  const pos: PerpPosition = { id: row.id, coin: row.coin, side: row.side, size: row.size, entry: row.price, margin: row.margin, tp: row.tp, sl: row.sl, funding: 0, fees: row.fee, openedAt: now, from: now, fundedTo: now };
  book.positions.push(pos);
  return pos;
}

export type Change = Result<{ book: PerpBook; fills: PerpFill[] }>;
const copy = (book: PerpBook): PerpBook => structuredClone(book);

export function placeOrder(before: PerpBook, input: PerpInput, market: PerpMarket, levels: OrderBook | null, id: string, now: number): Change {
  const held = before.positions.find((pos) => pos.coin === market.coin) ?? null;
  const result = planOrder(input, market, levels, held);
  if (!result.ok) return result;
  const { plan } = result;
  if (plan.margin + plan.fee > before.cash) return { ok: false, reason: "Not enough free paper cash for that margin and its fee" };
  const book = copy(before);
  book.cash -= plan.margin + plan.fee;
  if (input.type === "limit") {
    if (book.orders.length >= MAX_ORDERS) return { ok: false, reason: `You can have ${MAX_ORDERS} resting orders` };
    book.orders.push({ id, coin: market.coin, side: input.side, price: plan.price, size: plan.size, margin: plan.margin, fee: plan.fee, tp: input.tp, sl: input.sl, createdAt: now, from: now });
    return { ok: true, book, fills: [] };
  }
  if (!held && book.positions.length >= MAX_POSITIONS) return { ok: false, reason: `You can have ${MAX_POSITIONS} open positions` };
  addToBook(book, { id, coin: market.coin, side: input.side, size: plan.size, price: plan.price, margin: plan.margin, fee: plan.fee, tp: input.tp, sl: input.sl }, now);
  return { ok: true, book, fills: [{ id, coin: market.coin, side: input.side, kind: "open", size: plan.size, price: plan.price, fee: plan.fee, pnl: null, at: now }] };
}

/**
 * Takes `size` coins off a position at `price`. The cash back never goes below zero: margin is
 * isolated. The fill's P&L is all in: opening fee, funding and closing fee included.
 */
function reduce(book: PerpBook, pos: PerpPosition, size: number, price: number, feeRate: number, kind: PerpFillKind, id: string, at: number): PerpFill {
  const share = Math.min(1, size / pos.size);
  const margin = pos.margin * share;
  const fee = size * price * feeRate;
  const back = kind === "liq" ? 0 : Math.max(0, margin + unrealized({ ...pos, size }, price) - fee);
  const paid = (pos.funding + pos.fees) * share;
  book.cash += back;
  if (share >= 1 - 1e-9) book.positions = book.positions.filter((row) => row !== pos);
  else {
    pos.size -= size;
    pos.margin -= margin;
    pos.funding *= 1 - share;
    pos.fees *= 1 - share;
  }
  return { id, coin: pos.coin, side: pos.side, kind, size, price, fee: kind === "liq" ? 0 : fee, pnl: back - margin - paid, at };
}

export function closePosition(before: PerpBook, id: string, fraction: number, market: PerpMarket, levels: OrderBook | null, fillId: string, now: number): Change {
  const book = copy(before);
  const pos = book.positions.find((row) => row.id === id);
  if (!pos) return { ok: false, reason: "That position is already closed" };
  if (!(fraction > 0)) return { ok: false, reason: "Pick how much to close" };
  if (!levels) return { ok: false, reason: "The order book isn't answering. Try again in a moment" };
  let size = fraction >= 1 ? pos.size : floorTo(pos.size * fraction, market.decimals);
  // Never leave crumbs that are too small to trade.
  if (!(size > 0) || (pos.size - size) * market.mark < MIN_NOTIONAL) size = pos.size;
  const price = walkBook(pos.side === "long" ? levels.bids : levels.asks, size);
  if (price == null) return { ok: false, reason: "The order book is too thin to close that much right now. Close a part of it" };
  return { ok: true, fills: [reduce(book, pos, size, price, TAKER_FEE, "close", fillId, now)], book };
}

export function setExits(before: PerpBook, id: string, tp: number | null, sl: number | null, market: PerpMarket, now: number): Change {
  const book = copy(before);
  const pos = book.positions.find((row) => row.id === id);
  if (!pos) return { ok: false, reason: "That position is already closed" };
  const problem = exitProblem(pos.side, tp, sl, market.mark, liquidationPrice(pos, market.tiers));
  if (problem) return { ok: false, reason: problem };
  Object.assign(pos, { tp, sl, from: now });
  return { ok: true, book, fills: [] };
}

export function addMargin(before: PerpBook, id: string, usd: number, now: number): Change {
  const book = copy(before);
  const pos = book.positions.find((row) => row.id === id);
  if (!pos) return { ok: false, reason: "That position is already closed" };
  if (!(usd > 0)) return { ok: false, reason: "Enter how much margin to add" };
  if (usd > book.cash) return { ok: false, reason: "Not enough free paper cash" };
  book.cash -= usd;
  pos.margin += usd;
  pos.from = now;
  return { ok: true, book, fills: [] };
}

export function cancelOrder(before: PerpBook, id: string): Change {
  const book = copy(before);
  const order = book.orders.find((row) => row.id === id);
  if (!order) return { ok: false, reason: "That order already filled or was cancelled" };
  book.cash += order.margin + order.fee;
  book.orders = book.orders.filter((row) => row !== order);
  return { ok: true, book, fills: [] };
}

/* ---------- settling ---------- */

export type CoinTape = { market: PerpMarket; candles: PerpCandle[]; candleMs: number; funding: FundingRate[] };

/**
 * Plays everything that happened on one coin since the last look, in time order: hourly funding,
 * stop / liquidation, take profit, then resting orders. When one candle reaches both a stop and a
 * take profit, the stop wins, because nobody can tell which came first.
 */
export function settleCoin(before: PerpBook, coin: string, tape: CoinTape, now: number, newId: () => string): { book: PerpBook; fills: PerpFill[] } {
  const book = copy(before);
  const fills: PerpFill[] = [];
  const { market, candleMs } = tape;
  const held = () => book.positions.find((row) => row.coin === coin);

  const fund = (until: number, price: number) => {
    const pos = held();
    if (!pos) return;
    for (const row of tape.funding) {
      if (row.t <= pos.fundedTo || row.t > until) continue;
      const paid = Math.min(pos.margin, sign(pos.side) * pos.size * price * row.rate);
      pos.margin -= paid;
      pos.funding += paid;
      pos.fundedTo = row.t;
    }
  };

  /** `both` false: only the losing side counts, for an order filled part way through the candle. */
  const exits = (bar: PerpCandle, at: number, both: boolean) => {
    const pos = held();
    if (!pos || bar.t < pos.from) return;
    const s = sign(pos.side);
    const worst = s > 0 ? bar.l : bar.h;
    const best = s > 0 ? bar.h : bar.l;
    const liq = liquidationPrice(pos, market.tiers);
    const stopFirst = pos.sl != null && (liq == null || (pos.sl - liq) * s > 0);
    const line = stopFirst ? pos.sl! : liq;
    // Margin eaten by funding can leave a short or long past its line at any price.
    const broke = pos.margin <= 0;
    if (broke || (line != null && (worst - line) * s <= 0)) {
      const gapped = line != null && (bar.o - line) * s < 0;
      const gone = !stopFirst || broke || (gapped && liq != null && (bar.o - liq) * s <= 0);
      if (gone) fills.push(reduce(book, pos, pos.size, liq ?? bar.o, 0, "liq", newId(), at));
      else fills.push(reduce(book, pos, pos.size, gapped ? bar.o : line!, TAKER_FEE, "sl", newId(), at));
    } else if (both && pos.tp != null && (best - pos.tp) * s >= 0) {
      const price = (bar.o - pos.tp) * s > 0 ? bar.o : pos.tp;
      fills.push(reduce(book, pos, pos.size, price, TAKER_FEE, "tp", newId(), at));
    }
  };

  /** `next`: when the following candle starts, which is the first one a new position is held through. */
  const orders = (bar: PerpCandle, at: number, next: number) => {
    for (const order of [...book.orders]) {
      if (order.coin !== coin || bar.t < order.from) continue;
      if (order.side === "long" ? bar.l > order.price : bar.h < order.price) continue;
      book.orders = book.orders.filter((row) => row !== order);
      const pos = held();
      const full = !pos && book.positions.length >= MAX_POSITIONS;
      if (full || (pos && pos.side !== order.side)) {
        book.cash += order.margin + order.fee;
        fills.push({ id: newId(), coin, side: order.side, kind: "cancelled", size: order.size, price: order.price, fee: 0, pnl: null, at });
        continue;
      }
      const opened = addToBook(book, order, at);
      fills.push({ id: newId(), coin, side: order.side, kind: "limit", size: order.size, price: order.price, fee: order.fee, pnl: null, at });
      // Price fell (or rose) to the order and then went on to the candle's end, so that part counts.
      opened.from = bar.t;
      exits({ ...bar, o: order.price }, at, false);
      opened.from = next;
    }
  };

  // The last candle is still being drawn: leave it to the live price now, and read it whole next time.
  const settled = Math.floor(now / candleMs) * candleMs;
  for (const bar of tape.candles) {
    if (bar.t >= settled) break;
    const end = Math.min(now, bar.t + candleMs - 1);
    fund(end, bar.o);
    exits(bar, end, true);
    orders(bar, end, bar.t + candleMs);
  }
  fund(now, market.oracle);
  const live: PerpCandle = { t: now, o: market.mark, h: market.mark, l: market.mark, c: market.mark };
  exits(live, now, true);
  orders(live, now, now);
  if (market.delisted) {
    const pos = held();
    if (pos) fills.push(reduce(book, pos, pos.size, market.mark, 0, "delisted", newId(), now));
    for (const order of book.orders.filter((row) => row.coin === coin)) book.cash += order.margin + order.fee;
    book.orders = book.orders.filter((row) => row.coin !== coin);
  }
  const pos = held();
  if (pos) pos.from = Math.max(pos.from, settled);
  for (const order of book.orders) if (order.coin === coin) order.from = Math.max(order.from, settled);
  return { book, fills };
}

/** Candle length that still reaches back to `from` within one read. */
export function settleInterval(gapMs: number): { id: "1m" | "15m" | "1h"; ms: number } {
  if (gapMs < 3 * 86_400_000) return { id: "1m", ms: 60_000 };
  if (gapMs < 40 * 86_400_000) return { id: "15m", ms: 900_000 };
  return { id: "1h", ms: HOUR_MS };
}

/** Coins with something to settle, and the oldest moment each still has to be read from. */
export function coinsToSettle(book: PerpBook): Map<string, { from: number; fundedTo: number | null }> {
  const out = new Map<string, { from: number; fundedTo: number | null }>();
  for (const row of [...book.positions, ...book.orders]) {
    const cur = out.get(row.coin);
    const funded = "fundedTo" in row ? row.fundedTo : null;
    out.set(row.coin, { from: Math.min(cur?.from ?? Infinity, row.from), fundedTo: cur?.fundedTo ?? funded });
  }
  return out;
}

/** The live price just passed a line on this coin, so it's worth asking the server to settle now. */
export function crossedLine(book: PerpBook, market: PerpMarket): boolean {
  const at = market.mark;
  for (const pos of book.positions) {
    if (pos.coin !== market.coin) continue;
    const s = sign(pos.side);
    const liq = liquidationPrice(pos, market.tiers);
    if ((liq != null && (at - liq) * s <= 0) || (pos.sl != null && (at - pos.sl) * s <= 0) || (pos.tp != null && (at - pos.tp) * s >= 0)) return true;
  }
  return book.orders.some((row) => row.coin === market.coin && (row.side === "long" ? at <= row.price : at >= row.price));
}

export const FILL_LABEL: Record<PerpFillKind, string> = {
  open: "Opened",
  close: "Closed",
  limit: "Limit filled",
  tp: "Take profit",
  sl: "Stop loss",
  liq: "Liquidated",
  delisted: "Closed, market ended",
  cancelled: "Limit cancelled",
};
