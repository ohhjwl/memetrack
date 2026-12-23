import type { Sql } from "@/lib/db";
import { publicName } from "@/lib/leaderboard-core";
import { ticksToCandles, type Candle, type FrameSpec, type Tick } from "@/lib/chart-core";
import {
  COINS_PER_DAY,
  CURVE_FACTOR,
  GRADUATE_AT,
  LAUNCHES_PER_DAY,
  MADE_COIN_CASH,
  MIN_BUY,
  curveFloor,
  curvePrice,
  gradProgress,
  newCurve,
  raisedUsd,
  randomId,
  soldShare,
  type CoinDraft,
  type LaunchStatus,
  type MadeTradeResult,
  type MyLaunch,
  type PaperCoin,
  type PaperCoinDetail,
} from "@/lib/coin-maker-core";

/**
 * Paper coins on the server: the curve, who holds what, and every trade. The curve moves in single
 * UPDATE statements, so two trades landing together are applied one after the other by the database.
 * Kept apart from paper_trades and the contest book on purpose (see migration 0043).
 */

type CoinRow = {
  id: string;
  name: string;
  symbol: string;
  description: string;
  has_image: boolean;
  supply: number;
  v_usd: number;
  v_tokens: number;
  start_price: number;
  created_at: unknown;
  graduated: boolean;
  removed: boolean;
  p5: number | null;
  p60: number | null;
  p360: number | null;
  p1440: number | null;
  v5: number;
  v60: number;
  v360: number;
  v1440: number;
  b24: number;
  s24: number;
  b5: number;
  s5: number;
};

const n = (value: unknown) => {
  const v = Number(value);
  return Number.isFinite(v) ? v : 0;
};
const ms = (value: unknown) => {
  const t = value instanceof Date ? value.getTime() : Date.parse(String(value ?? ""));
  return Number.isFinite(t) ? t : 0;
};

function toCoin(row: CoinRow): PaperCoin {
  const price = curvePrice({ vUsd: n(row.v_usd), vTokens: n(row.v_tokens), supply: n(row.supply) });
  // A window longer than the coin's life measures from its first price.
  const move = (before: number | null) => {
    const from = n(before) > 0 ? n(before) : n(row.start_price);
    return from > 0 ? (price / from - 1) * 100 : 0;
  };
  return {
    id: row.id,
    name: row.name,
    symbol: row.symbol,
    hasImage: row.has_image === true,
    description: row.description,
    supply: n(row.supply),
    vUsd: n(row.v_usd),
    vTokens: n(row.v_tokens),
    created: ms(row.created_at),
    graduated: row.graduated === true,
    removed: row.removed === true,
    change: { m5: move(row.p5), h1: move(row.p60), h6: move(row.p360), h24: move(row.p1440) },
    volumes: { m5: n(row.v5), h1: n(row.v60), h6: n(row.v360), h24: n(row.v1440) },
    buys24: n(row.b24),
    sells24: n(row.s24),
    buys5: n(row.b5),
    sells5: n(row.s5),
  };
}

const priceBefore = (minutes: number) =>
  `(select t.price_after from paper_coin_trades t where t.coin_id = c.id and t.price_after > 0 and t.created_at <= now() - interval '${minutes} minutes' order by t.created_at desc, t.id desc limit 1)`;
const volumeIn = (minutes: number) => `coalesce(sum(t.usd) filter (where t.created_at > now() - interval '${minutes} minutes'), 0)::float8`;
const countIn = (side: "buy" | "sell", minutes: number) => `count(*) filter (where t.side = '${side}' and t.created_at > now() - interval '${minutes} minutes')::int`;

/** Coins with their live numbers. `where` and `order` are fixed strings from this file, never user input. */
async function readCoins(sql: Sql, where: string, params: unknown[], order: string, limit: number): Promise<PaperCoin[]> {
  const rows = await sql.query<CoinRow>(
    `select c.id, c.name, c.symbol, c.description, c.image <> '' as has_image, c.supply, c.v_usd, c.v_tokens, c.start_price, c.created_at,
       c.graduated_at is not null as graduated, c.removed_at is not null as removed,
       ${priceBefore(5)} as p5, ${priceBefore(60)} as p60, ${priceBefore(360)} as p360, ${priceBefore(1440)} as p1440, s.*
     from paper_coins c
     left join lateral (
       select ${volumeIn(5)} as v5, ${volumeIn(60)} as v60, ${volumeIn(360)} as v360, ${volumeIn(1440)} as v1440,
         ${countIn("buy", 1440)} as b24, ${countIn("sell", 1440)} as s24, ${countIn("buy", 5)} as b5, ${countIn("sell", 5)} as s5
       from paper_coin_trades t where t.coin_id = c.id and t.created_at > now() - interval '1 day'
     ) s on true
     where ${where} order by ${order} limit ${limit}`,
    params,
  );
  return rows.map(toCoin);
}

/** What the Created list shows: the busiest coins of the day, then the newest. */
export async function listCoins(sql: Sql, limit = 60): Promise<PaperCoin[]> {
  return readCoins(sql, "c.removed_at is null", [], "s.v1440 desc, c.created_at desc", limit);
}

export async function searchCoins(sql: Sql, text: string): Promise<PaperCoin[]> {
  const like = `%${text.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
  return readCoins(sql, "c.removed_at is null and (c.symbol ilike $1 or c.name ilike $1)", [like], "s.v1440 desc, c.created_at desc", 5);
}

/** By id, removed ones included, so people still holding one can see it and sell. */
export async function coinsByIds(sql: Sql, ids: string[]): Promise<PaperCoin[]> {
  return ids.length ? readCoins(sql, "c.id = any($1)", [ids], "c.created_at desc", 60) : [];
}

export async function coinsByCreator(sql: Sql, userId: string): Promise<PaperCoin[]> {
  return readCoins(sql, "c.creator_id = $1 and c.removed_at is null", [userId], "c.created_at desc", 50);
}

export async function createCoin(sql: Sql, userId: string, draft: CoinDraft): Promise<{ ok: true; coin: PaperCoin } | { ok: false; reason: string }> {
  const made = await sql<{ n: number }>`
    select count(*)::int as n from paper_coins where creator_id = ${userId} and created_at > now() - interval '1 day'
  `;
  if (n(made[0]?.n) >= COINS_PER_DAY) return { ok: false, reason: `You can make ${COINS_PER_DAY} paper coins a day. Try again tomorrow.` };
  const id = `mt${randomId(22)}`;
  const curve = newCurve(draft.supply);
  await sql`
    insert into paper_coins (id, creator_id, name, symbol, description, image, website, x_url, telegram, supply, v_usd, v_tokens, start_price)
    values (${id}, ${userId}, ${draft.name}, ${draft.symbol}, ${draft.description}, ${draft.image}, ${draft.website}, ${draft.xUrl}, ${draft.telegram},
      ${curve.supply}, ${curve.vUsd}, ${curve.vTokens}, ${curvePrice(curve)})
  `;
  const [coin] = await coinsByIds(sql, [id]);
  return coin ? { ok: true, coin } : { ok: false, reason: "The coin didn't save. Try again." };
}

export type MadeOrder = { coinId: string; clientId: string; side: "buy" | "sell"; usd: number; qty: number };

/**
 * Trade a paper coin on its curve. The fill id is claimed first, so a repeat never trades twice.
 * Each later step undoes the earlier ones if it can't go through.
 */
export async function tradeCoin(sql: Sql, userId: string, order: MadeOrder): Promise<MadeTradeResult> {
  const claimed = await sql<{ id: number }>`
    insert into paper_coin_trades (coin_id, user_id, client_id, side)
    select id, ${userId}, ${order.clientId}, ${order.side} from paper_coins where id = ${order.coinId}
    on conflict (user_id, client_id) do nothing
    returning id
  `;
  const tradeId = claimed[0]?.id;
  if (!tradeId) return { ok: false, reason: "That trade was already sent, or the coin is gone." };
  let result: { ok: true; qty: number; usd: number; pnl: number; after: number } | { ok: false; reason: string };
  try {
    result = order.side === "buy" ? await buy(sql, userId, order) : await sell(sql, userId, order);
  } catch (err) {
    await sql`delete from paper_coin_trades where id = ${tradeId}`.catch(() => undefined);
    throw err;
  }
  if (!result.ok) {
    await sql`delete from paper_coin_trades where id = ${tradeId}`;
    return result;
  }
  const { qty, usd, pnl, after } = result;
  const price = usd / qty;
  await sql`update paper_coin_trades set qty = ${qty}, usd = ${usd}, pnl = ${pnl}, price = ${price}, price_after = ${after} where id = ${tradeId}`;
  const [coin] = await coinsByIds(sql, [order.coinId]);
  return { ok: true, coin, fill: { side: order.side, clientId: order.clientId, price, qty, usd, at: Date.now() } };
}

async function buy(sql: Sql, userId: string, order: MadeOrder) {
  const usd = Math.round(order.usd * 100) / 100;
  if (!(usd >= MIN_BUY)) return { ok: false as const, reason: `Minimum paper buy is $${MIN_BUY}` };
  await sql`insert into paper_coin_wallets (user_id, cash) values (${userId}, ${MADE_COIN_CASH}) on conflict (user_id) do nothing`;
  const debited = await sql`update paper_coin_wallets set cash = cash - ${usd} where user_id = ${userId} and cash >= ${usd - 0.001} returning cash`;
  if (!debited.length) {
    const left = await sql<{ cash: number }>`select cash from paper_coin_wallets where user_id = ${userId}`;
    return { ok: false as const, reason: `You can have $${MADE_COIN_CASH.toLocaleString("en-US")} in created coins at once. $${Math.max(0, n(left[0]?.cash)).toFixed(0)} left: sell some first.` };
  }
  const moved = await sql<{ v_usd: number; v_tokens: number; supply: number }>`
    update paper_coins set v_usd = v_usd + ${usd}, v_tokens = v_usd * v_tokens / (v_usd + ${usd}),
      graduated_at = case when graduated_at is null and v_usd * v_tokens / (v_usd + ${usd}) <= supply * ${CURVE_FACTOR - GRADUATE_AT}::float8 then now() else graduated_at end
    where id = ${order.coinId} and removed_at is null and v_usd * v_tokens / (v_usd + ${usd}) >= supply * ${curveFloor(1)}::float8
    returning v_usd, v_tokens, supply
  `;
  const curve = moved[0];
  if (!curve) {
    await sql`update paper_coin_wallets set cash = cash + ${usd} where user_id = ${userId}`;
    return { ok: false as const, reason: "That buy is bigger than what's left of the supply, or the coin was taken down." };
  }
  const vUsd = n(curve.v_usd);
  const vTokens = n(curve.v_tokens);
  // The curve before this buy had the same product, so the coins taken out follow from the new state.
  const qty = (vUsd * vTokens) / (vUsd - usd) - vTokens;
  await sql`
    insert into paper_coin_positions (coin_id, user_id, qty, cost) values (${order.coinId}, ${userId}, ${qty}, ${usd})
    on conflict (coin_id, user_id) do update set qty = paper_coin_positions.qty + excluded.qty, cost = paper_coin_positions.cost + excluded.cost
  `;
  return { ok: true as const, qty, usd, pnl: 0, after: vUsd / vTokens };
}

async function sell(sql: Sql, userId: string, order: MadeOrder) {
  let qty = 0;
  let cost = 0;
  // Take the coins only if the position is still what was just read; two sells at once can't sell it twice.
  for (let attempt = 0; attempt < 4 && !(qty > 0); attempt += 1) {
    const held = (await sql<{ qty: number; cost: number }>`select qty, cost from paper_coin_positions where coin_id = ${order.coinId} and user_id = ${userId}`)[0];
    if (!held || !(n(held.qty) > 0)) return { ok: false as const, reason: "Your account doesn't hold that coin." };
    const all = order.qty >= n(held.qty) * 0.999;
    const part = all ? 1 : order.qty / n(held.qty);
    if (!(part > 0)) return { ok: false as const, reason: "Pick how much to sell" };
    const taken = all
      ? await sql`delete from paper_coin_positions where coin_id = ${order.coinId} and user_id = ${userId} and qty = ${held.qty} returning coin_id`
      : await sql`update paper_coin_positions set qty = ${n(held.qty) * (1 - part)}, cost = ${n(held.cost) * (1 - part)}
          where coin_id = ${order.coinId} and user_id = ${userId} and qty = ${held.qty} returning coin_id`;
    if (taken.length) {
      qty = n(held.qty) * part;
      cost = n(held.cost) * part;
    }
  }
  if (!(qty > 0)) return { ok: false as const, reason: "Another sell is going through. Try again." };
  const moved = await sql<{ v_usd: number; v_tokens: number }>`
    update paper_coins set v_tokens = v_tokens + ${qty}, v_usd = v_usd * v_tokens / (v_tokens + ${qty})
    where id = ${order.coinId} returning v_usd, v_tokens
  `;
  const vUsd = n(moved[0]?.v_usd);
  const vTokens = n(moved[0]?.v_tokens);
  if (!(vTokens > qty)) return { ok: false as const, reason: "That coin is gone." };
  const usd = (vUsd * vTokens) / (vTokens - qty) - vUsd;
  await sql`update paper_coin_wallets set cash = cash + ${usd} where user_id = ${userId}`;
  return { ok: true as const, qty, usd, pnl: usd - cost, after: vUsd / vTokens };
}

/** "Reset paper account": sell every made coin back to its curve, then start the allowance over. */
export async function resetMadeCoins(sql: Sql, userId: string) {
  const held = await sql<{ coin_id: string; qty: number }>`select coin_id, qty from paper_coin_positions where user_id = ${userId}`;
  for (const row of held) await tradeCoin(sql, userId, { coinId: row.coin_id, clientId: `reset:${randomId(12)}`, side: "sell", usd: 0, qty: n(row.qty) * 2 });
  await sql`update paper_coin_wallets set cash = ${MADE_COIN_CASH} where user_id = ${userId}`;
}

/** Makers can take their coin down while nobody else holds it; admins always can. Holders can still sell. */
export async function removeCoin(sql: Sql, userId: string, id: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const me = await sql<{ role: string }>`select role from profiles where user_id = ${userId}`;
  const admin = me[0]?.role === "admin";
  const rows = await sql<{ creator_id: string; others: number }>`
    select creator_id, (select count(*)::int from paper_coin_positions p where p.coin_id = c.id and p.user_id <> ${userId}) as others
    from paper_coins c where id = ${id} and removed_at is null
  `;
  const coin = rows[0];
  if (!coin) return { ok: false, reason: "That coin is already gone." };
  if (!admin && coin.creator_id !== userId) return { ok: false, reason: "Only its maker can take this coin down." };
  if (!admin && n(coin.others) > 0) return { ok: false, reason: "Other people hold it now, so it stays up." };
  await sql`update paper_coins set removed_at = now() where id = ${id}`;
  return { ok: true };
}

type Person = { user_id: string; display_name: string | null; hidden: boolean | null; banned: boolean | null; bid: string };

/** A trader's name on a public card: hidden, banned and deleted accounts stay private. */
function person(row: Person | undefined): { name: string; boardId: string | null } {
  if (!row || row.display_name === null || row.hidden || row.banned) return { name: "Private trader", boardId: null };
  return { name: publicName(row.display_name, row.bid), boardId: row.bid };
}

export async function coinDetail(sql: Sql, id: string): Promise<PaperCoinDetail | null> {
  const rows = await sql<Person & { description: string; website: string; x_url: string; telegram: string; supply: number; v_usd: number; v_tokens: number; graduated: boolean; removed: boolean; creator_id: string }>`
    select c.creator_id, c.description, c.website, c.x_url, c.telegram, c.supply, c.v_usd, c.v_tokens, c.graduated_at is not null as graduated, c.removed_at is not null as removed,
      c.creator_id as user_id, p.display_name, p.leaderboard_hidden as hidden, p.banned, left(md5(c.creator_id), 12) as bid
    from paper_coins c left join profiles p on p.user_id = c.creator_id where c.id = ${id}
  `;
  const row = rows[0];
  if (!row) return null;
  const [count, top, trades] = await Promise.all([
    sql<{ n: number }>`select count(*)::int as n from paper_coin_positions where coin_id = ${id}`,
    sql<Person & { qty: number }>`
      select h.user_id, h.qty, p.display_name, p.leaderboard_hidden as hidden, p.banned, left(md5(h.user_id), 12) as bid
      from paper_coin_positions h left join profiles p on p.user_id = h.user_id where h.coin_id = ${id} order by h.qty desc limit 10`,
    sql<Person & { id: number; side: "buy" | "sell"; usd: number; created_at: unknown }>`
      select t.id, t.side, t.usd, t.created_at, t.user_id, p.display_name, p.leaderboard_hidden as hidden, p.banned, left(md5(t.user_id), 12) as bid
      from paper_coin_trades t left join profiles p on p.user_id = t.user_id
      where t.coin_id = ${id} and t.usd > 0 order by t.created_at desc, t.id desc limit 12`,
  ]);
  const curve = { vUsd: n(row.v_usd), vTokens: n(row.v_tokens), supply: n(row.supply) };
  return {
    creator: person(row),
    description: row.description,
    links: [
      { label: "Website", url: row.website },
      { label: "X", url: row.x_url },
      { label: "Telegram", url: row.telegram },
    ].filter((link) => link.url),
    sold: soldShare(curve),
    progress: gradProgress(curve),
    raised: raisedUsd(curve),
    graduated: row.graduated === true,
    removed: row.removed === true,
    holders: n(count[0]?.n),
    // "Maker" is only said next to a name when the maker isn't private.
    top: top.map((h) => ({ ...person(h), pct: (n(h.qty) / curve.supply) * 100, creator: h.user_id === row.creator_id && person(row).boardId !== null })),
    trades: trades.map((t) => ({ id: n(t.id), name: person(t).name, side: t.side, usd: n(t.usd), at: ms(t.created_at) })),
  };
}

/** Candles from the coin's own trades, starting at its first price. */
export async function coinCandles(sql: Sql, id: string, spec: FrameSpec): Promise<Candle[]> {
  const coin = (await sql<{ start_price: number; created_at: unknown }>`select start_price, created_at from paper_coins where id = ${id}`)[0];
  if (!coin) return [];
  const rows = await sql<{ price_after: number; usd: number; created_at: unknown }>`
    select price_after, usd, created_at from paper_coin_trades where coin_id = ${id} and price_after > 0 order by created_at desc, id desc limit 5000
  `;
  const ticks: Tick[] = rows.reverse().map((row) => ({ at: Math.floor(ms(row.created_at) / 1000), price: n(row.price_after), usd: n(row.usd) }));
  if (rows.length < 5000) ticks.unshift({ at: Math.floor(ms(coin.created_at) / 1000), price: n(coin.start_price), usd: 0 });
  return ticksToCandles(ticks, spec);
}

/* ---------- real launches ---------- */

export async function createLaunchRow(sql: Sql, userId: string, draft: CoinDraft, wallet: string): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  const made = await sql<{ n: number }>`
    select count(*)::int as n from coin_launches where owner_id = ${userId} and created_at > now() - interval '1 day'
  `;
  if (n(made[0]?.n) >= LAUNCHES_PER_DAY) return { ok: false, reason: `You can prepare ${LAUNCHES_PER_DAY} launches a day. Try again tomorrow.` };
  const id = randomId(10);
  await sql`
    insert into coin_launches (id, owner_id, name, symbol, description, image, website, x_url, telegram, wallet)
    values (${id}, ${userId}, ${draft.name}, ${draft.symbol}, ${draft.description}, ${draft.image}, ${draft.website}, ${draft.xUrl}, ${draft.telegram}, ${wallet})
  `;
  return { ok: true, id };
}

/** What the owner's browser says happened. Only shown back to the owner. A settled launch doesn't change. */
export async function noteLaunch(sql: Sql, userId: string, input: { id: string; mint: string; signature: string; status: LaunchStatus }) {
  await sql`
    update coin_launches set mint = ${input.mint}, signature = ${input.signature}, status = ${input.status}
    where id = ${input.id} and owner_id = ${userId} and status in ('draft', 'sent')
  `;
}

export async function launchesOf(sql: Sql, userId: string): Promise<MyLaunch[]> {
  const rows = await sql<Omit<MyLaunch, "at"> & { created_at: unknown }>`
    select id, name, symbol, mint, signature, status, created_at from coin_launches
    where owner_id = ${userId} and status <> 'draft' order by created_at desc limit 50
  `;
  return rows.map(({ created_at, ...row }) => ({ ...row, at: ms(created_at) }));
}
