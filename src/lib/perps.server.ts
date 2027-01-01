import type { Sql } from "@/lib/db";
import type { CopyNote } from "@/lib/copy-trade.server";
import {
  addMargin,
  cancelOrder,
  closePosition,
  coinsToSettle,
  emptyBook,
  FILL_LABEL,
  HOUR_MS,
  isLive,
  perpPrice,
  placeOrder,
  setExits,
  settleCoin,
  settleInterval,
  type Change,
  type PerpBook,
  type PerpFill,
  type PerpInput,
  type PerpMarket,
} from "@/lib/perps-core";
import { readFunding, readMarkets, readOrderBook, readRawCandles } from "@/lib/perps-read";
import { memo } from "@/lib/upstream";
import { pnl } from "@/lib/utils";

/**
 * Paper perps (server-only). See perps-core.ts for the rules.
 *
 * A trader's cash, positions and orders are one document with a revision number. Every read first
 * plays what happened since the last one (funding, liquidations, stops, limits), then applies the
 * trader's own action, and saves only if nobody else saved in between. The scheduler does the same
 * for everyone with something open, so positions are settled with the site closed too.
 */

export type PerpState = { book: PerpBook; fills: PerpFill[]; startedAt: number; /** Coins whose prices didn't answer, so they weren't settled this time. */ stuck: string[] };
export type PerpAction =
  | { kind: "place"; input: PerpInput }
  | { kind: "close"; id: string; fraction: number }
  | { kind: "exits"; id: string; tp: number | null; sl: number | null }
  | { kind: "margin"; id: string; usd: number }
  | { kind: "cancel"; id: string };

/** Moving the "settled up to" marks alone isn't worth a write more often than this. */
const TOUCH_MS = 10 * 60_000;
const newId = () => crypto.randomUUID();

const markets = async () => new Map((await memo("perp:markets", 2_000, 0, readMarkets)).map((row) => [row.coin, row]));

type Row = { book: unknown; rev: number; started_at: unknown; updated_at: unknown };
const ms = (value: unknown) => (value instanceof Date ? value.getTime() : Date.parse(String(value))) || 0;

async function readRow(sql: Sql, userId: string): Promise<Row> {
  const get = () => sql<Row>`select book, rev, started_at, updated_at from perp_accounts where user_id = ${userId}`;
  const [row] = await get();
  if (row) return row;
  await sql`insert into perp_accounts (user_id, book) values (${userId}, ${JSON.stringify(emptyBook())}::jsonb) on conflict (user_id) do nothing`;
  return (await get())[0];
}

/** Saves the book and its fills in one statement, only if the revision is still the one that was read. */
async function save(sql: Sql, userId: string, rev: number, book: PerpBook, fills: PerpFill[]): Promise<boolean> {
  const rows = await sql<{ n: number }>`
    with a as (
      update perp_accounts set book = ${JSON.stringify(book)}::jsonb, live = ${isLive(book)}, rev = rev + 1, updated_at = now()
      where user_id = ${userId} and rev = ${rev} returning user_id
    ), f as (
      insert into perp_fills (id, user_id, coin, side, kind, size, price, fee, pnl, at)
      select x.id, a.user_id, x.coin, x.side, x.kind, x.size, x.price, x.fee, x.pnl, to_timestamp(x.at / 1000.0)
      from a cross join jsonb_to_recordset(${JSON.stringify(fills)}::jsonb)
        as x(id text, coin text, side text, kind text, size float8, price float8, fee float8, pnl float8, at float8)
    )
    select count(*)::int as n from a
  `;
  return Number(rows[0]?.n) === 1;
}

async function settle(before: PerpBook, list: Map<string, PerpMarket>, now: number) {
  let book = before;
  const fills: PerpFill[] = [];
  const stuck: string[] = [];
  await Promise.all(
    [...coinsToSettle(before)].map(async ([coin, need]) => {
      const market = list.get(coin);
      if (!market) return void stuck.push(coin);
      try {
        const candleMs = settleInterval(now - need.from);
        // Rounded down so everyone holding a coin shares one read.
        const start = Math.floor(need.from / HOUR_MS) * HOUR_MS;
        const due = need.fundedTo != null && Math.floor(now / HOUR_MS) > Math.floor(need.fundedTo / HOUR_MS);
        const since = Math.floor((need.fundedTo ?? now) / HOUR_MS) * HOUR_MS;
        const [candles, funding] = await Promise.all([
          memo(`perp:c:${coin}:${candleMs.id}:${start}`, 8_000, 0, () => readRawCandles(coin, candleMs.id, start, now)),
          due ? memo(`perp:f:${coin}:${since}`, 30_000, 0, () => readFunding(coin, since)) : [],
        ]);
        // No await below, so coins can't overwrite each other's changes to the book.
        const next = settleCoin(book, coin, { market, candles, candleMs: candleMs.ms, funding }, now, newId);
        book = next.book;
        fills.push(...next.fills);
      } catch {
        stuck.push(coin);
      }
    }),
  );
  const funded = (row: PerpBook) => row.positions.map((pos) => `${pos.id}:${pos.fundedTo}`).join();
  return { book, fills, stuck, moved: fills.length > 0 || funded(book) !== funded(before) };
}

const coinOf = (book: PerpBook, action: PerpAction) =>
  action.kind === "place" ? action.input.coin : [...book.positions, ...book.orders].find((row) => row.id === action.id)?.coin;

async function apply(book: PerpBook, action: PerpAction, list: Map<string, PerpMarket>, stuck: string[], now: number): Promise<Change> {
  const coin = coinOf(book, action);
  if (!coin) return { ok: false, reason: action.kind === "cancel" ? "That order already filled or was cancelled" : "That position is already closed" };
  if (action.kind === "cancel") return cancelOrder(book, action.id);
  const market = list.get(coin);
  if (!market || stuck.includes(coin)) return { ok: false, reason: `${coin} prices aren't answering. Try again in a moment` };
  const levels = action.kind === "close" || (action.kind === "place" && action.input.type === "market") ? await memo(`perp:b:${coin}`, 700, 0, () => readOrderBook(coin)).catch(() => null) : null;
  if (action.kind === "place") return placeOrder(book, action.input, market, levels, newId(), now);
  if (action.kind === "close") return closePosition(book, action.id, action.fraction, market, levels, newId(), now);
  if (action.kind === "exits") return setExits(book, action.id, action.tp, action.sl, market, now);
  return addMargin(book, action.id, action.usd, now);
}

const NOTIFY = new Set<PerpFill["kind"]>(["tp", "sl", "liq", "limit", "cancelled", "delisted"]);

function noteOf(userId: string, fill: PerpFill): CopyNote {
  return {
    userId,
    key: `perp:${fill.id}`,
    title: `${fill.coin} ${fill.side}: ${FILL_LABEL[fill.kind].toLowerCase()}`,
    body: fill.kind === "cancelled" ? "Your limit order couldn't be added to your open positions. Its paper cash is back." : `Paper perps at ${perpPrice(fill.price)}.${fill.pnl != null ? ` Result ${pnl(fill.pnl)}.` : ""}`,
    tokenId: `perp:${fill.coin}`,
    path: `/app?perps=${encodeURIComponent(fill.coin)}`,
  };
}

export type PerpResult = { state: PerpState; problem: string; notes: CopyNote[] };

export async function runPerpAccount(sql: Sql, userId: string, action: PerpAction | null): Promise<PerpResult> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const row = await readRow(sql, userId);
    const before = row.book as PerpBook;
    const live = isLive(before);
    const list = live || action ? await markets().catch(() => new Map<string, PerpMarket>()) : new Map<string, PerpMarket>();
    const now = Date.now();
    const settled = await settle(before, list, now);
    let { book } = settled;
    const fills = [...settled.fills];
    let problem = "";
    if (action) {
      const change = await apply(book, action, list, settled.stuck, now);
      if (change.ok) {
        book = change.book;
        fills.push(...change.fills);
      } else problem = change.reason;
    }
    const acted = Boolean(action) && !problem;
    if (acted || settled.moved || (live && now - ms(row.updated_at) > TOUCH_MS)) {
      if (!(await save(sql, userId, row.rev, book, fills))) continue;
    }
    return {
      state: { book, fills: await listFills(sql, userId), startedAt: ms(row.started_at), stuck: settled.stuck },
      problem,
      notes: settled.fills.filter((fill) => NOTIFY.has(fill.kind)).map((fill) => noteOf(userId, fill)),
    };
  }
  throw new Error("The perps account is busy");
}

async function listFills(sql: Sql, userId: string): Promise<PerpFill[]> {
  const rows = await sql<Omit<PerpFill, "at"> & { at: unknown }>`
    select id, coin, side, kind, size, price, fee, pnl, at from perp_fills where user_id = ${userId} order by at desc, id limit 60
  `;
  return rows.map((row) => ({ ...row, at: ms(row.at) }));
}

/** Back to $10,000 with nothing open. */
export async function resetPerps(sql: Sql, userId: string) {
  await sql`
    with a as (
      update perp_accounts set book = ${JSON.stringify(emptyBook())}::jsonb, live = false, rev = rev + 1, started_at = now(), updated_at = now()
      where user_id = ${userId} returning user_id
    )
    delete from perp_fills where user_id in (select user_id from a)
  `;
}

/** The scheduled run: settle everyone with something open, longest unseen first. */
export async function runPerps(sql: Sql): Promise<{ accounts: number; failed: number; notes: CopyNote[] }> {
  const rows = await sql<{ user_id: string }>`select user_id from perp_accounts where live order by updated_at limit 500`;
  const report = { accounts: rows.length, failed: 0, notes: [] as CopyNote[] };
  for (const row of rows) {
    try {
      report.notes.push(...(await runPerpAccount(sql, row.user_id, null)).notes);
    } catch (err) {
      report.failed += 1;
      console.error("[perps] settle failed", err);
    }
  }
  return report;
}
