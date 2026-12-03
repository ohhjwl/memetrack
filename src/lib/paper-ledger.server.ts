import type { Sql } from "@/lib/db";
import {
  BOARD_START_CASH,
  MAX_FILL_AGE_MS,
  dailyBuckets,
  equityOf,
  pricesFromPairs,
  profileStats,
  publicName,
  rankBoard,
  type Board,
  type BoardWindow,
  type PairLike,
  type StandingInput,
  type CardTrade,
  type SyncFill,
  type TradePage,
  type TraderCard,
} from "@/lib/leaderboard-core";
import { emptyShare, tradePct, type ShareStats } from "@/lib/share-card-core";
import { upstreamFetch } from "@/lib/upstream";

/**
 * Server-side paper ledger. The browser keeps its own book for the UI; this one
 * re-prices every fill from DexScreener so leaderboard numbers can't be typed in
 * from the browser.
 */

/** Leaderboard marks may be this old. Fills are always priced fresh. */
const MARK_TTL_MS = 30_000;
const BOARD_TTL_MS = 60_000;
const CHAINS = new Set(["solana", "bsc", "base", "ethereum"]);

type Cache = {
  prices: Map<string, { price: number; at: number }>;
  boards: Map<BoardWindow, { at: number; people: StandingInput[]; marks: Map<string, number> }>;
};
const globalRef = globalThis as typeof globalThis & { __paperLedgerCache__?: Cache };
const cache: Cache = (globalRef.__paperLedgerCache__ ??= { prices: new Map(), boards: new Map() });

function num(value: unknown) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function ms(value: unknown) {
  if (value instanceof Date) return value.getTime();
  const t = Date.parse(String(value ?? ""));
  return Number.isFinite(t) ? t : 0;
}

/**
 * Live USD prices for `chain:address` ids, 30 per DexScreener call. `maxAgeMs`
 * 0 always asks DexScreener (used for fills, so nobody trades on a stale quote).
 */
export async function livePrices(tokenIds: string[], maxAgeMs = MARK_TTL_MS): Promise<Map<string, number>> {
  const now = Date.now();
  const out = new Map<string, number>();
  const byChain = new Map<string, string[]>();
  for (const id of new Set(tokenIds)) {
    const hit = cache.prices.get(id);
    if (hit && maxAgeMs > 0 && now - hit.at < maxAgeMs) {
      if (hit.price > 0) out.set(id, hit.price);
      continue;
    }
    const [chain, address] = id.split(":");
    if (!chain || !address || !CHAINS.has(chain)) continue;
    const list = byChain.get(chain) ?? [];
    list.push(address);
    byChain.set(chain, list);
  }
  const calls: Promise<void>[] = [];
  for (const [chain, addresses] of byChain) {
    for (let i = 0; i < addresses.length && i < 300; i += 30) {
      const slice = addresses.slice(i, i + 30);
      calls.push(
        (async () => {
          try {
            const res = await upstreamFetch(`https://api.dexscreener.com/tokens/v1/${chain}/${slice.join(",")}`, {
              timeoutMs: 6000,
            });
            if (!res.ok) return;
            const pairs = (await res.json()) as PairLike[];
            const prices = pricesFromPairs(Array.isArray(pairs) ? pairs : []);
            for (const address of slice) {
              const id = `${chain}:${address}`;
              const price = prices.get(id) ?? 0;
              cache.prices.set(id, { price, at: now });
              if (price > 0) out.set(id, price);
            }
          } catch {
            /* leave these unpriced; callers fall back or skip */
          }
        })(),
      );
    }
  }
  await Promise.all(calls);
  if (cache.prices.size > 5000) cache.prices.clear();
  return out;
}

export function forgetBoards() {
  cache.boards.clear();
}

async function ensureAccount(sql: Sql, userId: string) {
  await sql`insert into paper_accounts (user_id, cash) values (${userId}, ${BOARD_START_CASH}) on conflict (user_id) do nothing`;
}

/** Copy an accepted fill into this week's contest book. A contest problem never fails the fill. */
async function mirrorToContest(sql: Sql, userId: string, fill: import("@/lib/contest.server").ContestFill) {
  try {
    const { recordContestFill } = await import("@/lib/contest.server");
    await recordContestFill(sql, userId, fill);
  } catch (err) {
    console.error("[contest] mirror failed", err);
  }
}

export type SyncResult = { accepted: string[]; skipped: { id: string; reason: string }[] };

/**
 * Apply browser fills to the server ledger at the server's price. Each fill id is
 * applied at most once per user; a repeat is acknowledged without changing anything.
 */
export async function applyFills(sql: Sql, userId: string, fills: SyncFill[]): Promise<SyncResult> {
  const result: SyncResult = { accepted: [], skipped: [] };
  if (!fills.length) return result;
  await ensureAccount(sql, userId);

  const ids = fills.map((fill) => fill.id);
  const done = await sql<{ client_id: string }>`
    select client_id from paper_trades where user_id = ${userId} and client_id = any(${ids})
  `;
  const seen = new Set(done.map((row) => row.client_id));
  const now = Date.now();
  const todo = fills.filter((fill) => {
    if (seen.has(fill.id)) {
      result.accepted.push(fill.id);
      return false;
    }
    if (fill.time > 0 && now - fill.time > MAX_FILL_AGE_MS) {
      result.skipped.push({ id: fill.id, reason: "too old" });
      return false;
    }
    return true;
  });
  if (!todo.length) return result;

  const prices = await livePrices(
    todo.map((fill) => fill.tokenId),
    0,
  );

  for (const fill of todo) {
    const price = prices.get(fill.tokenId) ?? 0;
    // Without a live price the fill can't be valued fairly. Acknowledge it so the
    // browser stops resending, but don't count it.
    if (!(price > 0)) {
      result.skipped.push({ id: fill.id, reason: "no price" });
      continue;
    }
    const done = await applyPricedFill(sql, userId, fill, price);
    if (done.ok) result.accepted.push(fill.id);
    else result.skipped.push({ id: fill.id, reason: done.reason });
  }
  cache.boards.clear();
  return result;
}

export type PricedFill =
  | { ok: true; duplicate: boolean; qty: number; usd: number; pnl: number }
  | { ok: false; reason: string };

/**
 * Apply one paper fill at a price the server got itself. Used for browser fills
 * (after re-pricing) and for server-side order fills. The fill id is claimed
 * first, so the same id can never debit or credit twice.
 */
export async function applyPricedFill(sql: Sql, userId: string, fill: SyncFill, price: number): Promise<PricedFill> {
  if (!(price > 0)) return { ok: false, reason: "no price" };
  await ensureAccount(sql, userId);
  if (fill.side === "buy") {
    const spend = fill.usd;
    if (!(spend >= 5)) return { ok: false, reason: "under $5" };
    const qty = spend / price;
    const claimed = await sql<{ id: number }>`
      insert into paper_trades (user_id, client_id, side, token_id, chain, address, symbol, price, qty, usd, pnl, source)
      values (${userId}, ${fill.id}, 'buy', ${fill.tokenId}, ${fill.chain}, ${fill.address}, ${fill.symbol}, ${price}, ${qty}, ${spend}, 0, ${fill.source})
      on conflict (user_id, client_id) do nothing
      returning id
    `;
    if (!claimed.length) return { ok: true, duplicate: true, qty: 0, usd: 0, pnl: 0 };
    const debited = await sql<{ cash: number }>`
      update paper_accounts set cash = cash - ${spend}, updated_at = now()
      where user_id = ${userId} and cash >= ${spend - 0.001}
      returning cash
    `;
    if (!debited.length) {
      await sql`delete from paper_trades where id = ${claimed[0].id}`;
      return { ok: false, reason: "not enough cash" };
    }
    await sql`
      insert into paper_positions (user_id, token_id, chain, address, symbol, qty, cost, last_price)
      values (${userId}, ${fill.tokenId}, ${fill.chain}, ${fill.address}, ${fill.symbol}, ${qty}, ${spend}, ${price})
      on conflict (user_id, token_id) do update
        set qty = paper_positions.qty + excluded.qty,
            cost = paper_positions.cost + excluded.cost,
            last_price = excluded.last_price
    `;
    await mirrorToContest(sql, userId, { side: "buy", tokenId: fill.tokenId, price, usd: spend });
    cache.boards.clear();
    return { ok: true, duplicate: false, qty, usd: spend, pnl: 0 };
  }

  const held = await sql<{ qty: number; cost: number }>`
    select qty, cost from paper_positions where user_id = ${userId} and token_id = ${fill.tokenId}
  `;
  const position = held[0];
  // Bought before the server ledger existed, or on another device.
  if (!position || !(num(position.qty) > 0)) return { ok: false, reason: "no server position" };
  const part = fill.fraction >= 0.999 ? 1 : fill.fraction;
  if (!(part > 0)) return { ok: false, reason: "empty sell" };
  const qty = num(position.qty) * part;
  const cost = num(position.cost) * part;
  const proceeds = qty * price;
  const pnl = proceeds - cost;
  const claimed = await sql<{ id: number }>`
    insert into paper_trades (user_id, client_id, side, token_id, chain, address, symbol, price, qty, usd, pnl, source)
    values (${userId}, ${fill.id}, 'sell', ${fill.tokenId}, ${fill.chain}, ${fill.address}, ${fill.symbol}, ${price}, ${qty}, ${proceeds}, ${pnl}, ${fill.source})
    on conflict (user_id, client_id) do nothing
    returning id
  `;
  if (!claimed.length) return { ok: true, duplicate: true, qty: 0, usd: 0, pnl: 0 };
  if (part === 1) {
    await sql`delete from paper_positions where user_id = ${userId} and token_id = ${fill.tokenId}`;
  } else {
    await sql`
      update paper_positions set qty = qty - ${qty}, cost = cost - ${cost}, last_price = ${price}
      where user_id = ${userId} and token_id = ${fill.tokenId}
    `;
  }
  await sql`update paper_accounts set cash = cash + ${proceeds}, updated_at = now() where user_id = ${userId}`;
  await mirrorToContest(sql, userId, { side: "sell", tokenId: fill.tokenId, price, fraction: part });
  cache.boards.clear();
  return { ok: true, duplicate: false, qty, usd: proceeds, pnl };
}

export async function resetLedger(sql: Sql, userId: string) {
  await sql`delete from paper_positions where user_id = ${userId}`;
  // Open orders belong to the old account.
  await sql`update paper_orders set status = 'cancelled', reason = 'paper account reset', updated_at = now() where user_id = ${userId} and status = 'open'`;
  await sql`delete from paper_trades where user_id = ${userId}`;
  await sql`
    insert into paper_accounts (user_id, cash, started_at, updated_at) values (${userId}, ${BOARD_START_CASH}, now(), now())
    on conflict (user_id) do update set cash = ${BOARD_START_CASH}, started_at = now(), updated_at = now()
  `;
  cache.boards.clear();
}

async function loadPeople(sql: Sql): Promise<StandingInput[]> {
  const accounts = await sql<{
    user_id: string;
    tid: string;
    cash: number;
    display_name: string | null;
    hidden: boolean | null;
    trades: number;
    sells: number;
    wins: number;
    realized7d: number;
    trades7d: number;
    sells7d: number;
    wins7d: number;
  }>`
    select a.user_id, left(md5(a.user_id), 12) as tid, a.cash, p.display_name, p.leaderboard_hidden as hidden,
      count(t.id)::int as trades,
      count(t.id) filter (where t.side = 'sell')::int as sells,
      count(t.id) filter (where t.side = 'sell' and t.pnl > 0)::int as wins,
      coalesce(sum(t.pnl) filter (where t.side = 'sell' and t.created_at > now() - interval '7 days'), 0)::float8 as realized7d,
      count(t.id) filter (where t.created_at > now() - interval '7 days')::int as trades7d,
      count(t.id) filter (where t.side = 'sell' and t.created_at > now() - interval '7 days')::int as sells7d,
      count(t.id) filter (where t.side = 'sell' and t.pnl > 0 and t.created_at > now() - interval '7 days')::int as wins7d
    from paper_accounts a
    join profiles p on p.user_id = a.user_id and p.banned = false
    left join paper_trades t on t.user_id = a.user_id
    group by a.user_id, a.cash, p.display_name, p.leaderboard_hidden
    having count(t.id) > 0
  `;
  if (!accounts.length) return [];
  const positions = await sql<{ user_id: string; token_id: string; qty: number; last_price: number }>`
    select pp.user_id, pp.token_id, pp.qty, pp.last_price
    from paper_positions pp
    join profiles p on p.user_id = pp.user_id and p.banned = false
    where pp.qty > 0
  `;
  const byUser = new Map<string, StandingInput["positions"]>();
  for (const row of positions) {
    const list = byUser.get(row.user_id) ?? [];
    list.push({ tokenId: row.token_id, qty: num(row.qty), lastPrice: num(row.last_price) });
    byUser.set(row.user_id, list);
  }
  return accounts.map((row) => ({
    userId: row.user_id,
    id: row.tid,
    name: publicName(row.display_name, row.tid),
    hidden: row.hidden === true,
    cash: num(row.cash),
    positions: byUser.get(row.user_id) ?? [],
    trades: num(row.trades),
    sells: num(row.sells),
    wins: num(row.wins),
    realized7d: num(row.realized7d),
    trades7d: num(row.trades7d),
    sells7d: num(row.sells7d),
    wins7d: num(row.wins7d),
  }));
}

async function boardEntry(sql: Sql, window: BoardWindow) {
  const now = Date.now();
  let entry = cache.boards.get(window);
  if (!entry || now - entry.at > BOARD_TTL_MS) {
    const people = await loadPeople(sql);
    const marks =
      window === "all" ? await livePrices(people.flatMap((person) => person.positions.map((position) => position.tokenId))) : new Map<string, number>();
    entry = { at: now, people, marks };
    cache.boards.set(window, entry);
  }
  return entry;
}

export async function buildBoard(sql: Sql, window: BoardWindow, viewerId: string): Promise<Board> {
  const entry = await boardEntry(sql, window);
  const marks = entry.marks;
  return rankBoard(entry.people, window, (tokenId) => marks.get(tokenId) ?? 0, viewerId);
}

/**
 * Numbers for a shareable results card, from the same server-priced ledger and
 * ranking as the board. A hidden trader is only found when `viewerId` is them,
 * so a public link to a hidden trader shows nothing.
 */
export async function buildShareStats(sql: Sql, id: string, viewerId: string | null): Promise<ShareStats> {
  const empty = emptyShare(id);
  if (!id) return empty;
  const profiles = await sql<{ user_id: string; display_name: string; hidden: boolean }>`
    select user_id, display_name, leaderboard_hidden as hidden from profiles
    where left(md5(user_id), 12) = ${id} and banned = false
    limit 1
  `;
  const profile = profiles[0];
  if (!profile) return empty;
  const me = profile.user_id === viewerId;
  if (profile.hidden && !me) return empty;

  const entry = await boardEntry(sql, "all");
  const marks = entry.marks;
  const board = rankBoard(entry.people, "all", (tokenId) => marks.get(tokenId) ?? 0, profile.user_id, Number.MAX_SAFE_INTEGER);
  const mine = board.mine;
  if (!mine) return { ...empty, found: true, name: publicName(profile.display_name, id), hidden: profile.hidden === true, ranked: board.rows.length, updatedAt: entry.at };

  const totals = await sql<{ sells: number; wins: number }>`
    select count(*) filter (where side = 'sell')::int as sells,
      count(*) filter (where side = 'sell' and pnl > 0)::int as wins
    from paper_trades where user_id = ${profile.user_id}
  `;
  const bestRows = await sql<{ symbol: string; pnl: number; usd: number }>`
    select symbol, pnl, usd from paper_trades
    where user_id = ${profile.user_id} and side = 'sell'
    order by pnl desc, id desc
    limit 1
  `;
  const sells = num(totals[0]?.sells);
  const best = bestRows[0];
  return {
    found: true,
    id,
    name: publicName(profile.display_name, id),
    rank: mine.rank,
    ranked: board.rows.length,
    pnl: mine.pnl,
    returnPct: mine.returnPct,
    trades: mine.trades,
    winRate: sells > 0 ? Math.round((num(totals[0]?.wins) / sells) * 100) : null,
    best: best ? { symbol: best.symbol, pnl: num(best.pnl), pct: tradePct(num(best.pnl), num(best.usd)) } : null,
    hidden: profile.hidden === true,
    updatedAt: entry.at,
  };
}

/** The caller's own board id, so they can open their own card. */
export async function ownPublicId(sql: Sql, userId: string) {
  const rows = await sql<{ tid: string }>`select left(md5(user_id), 12) as tid from profiles where user_id = ${userId}`;
  return rows[0]?.tid ?? "";
}

export async function buildCard(sql: Sql, id: string, viewerId: string): Promise<TraderCard> {
  const empty: TraderCard = {
    found: false,
    id,
    name: "",
    avatar: "",
    bio: "",
    me: false,
    followingThem: false,
    startedAt: 0,
    equity: BOARD_START_CASH,
    pnl: 0,
    returnPct: 0,
    realized: 0,
    unrealized: 0,
    trades: 0,
    sells: 0,
    winRate: null,
    bestTrade: 0,
    worstTrade: 0,
    days: dailyBuckets([]),
    open: [],
    recent: [],
  };
  if (!id) return empty;
  const profiles = await sql<{ user_id: string; display_name: string; avatar: string; bio: string; hidden: boolean }>`
    select user_id, display_name, avatar, bio, leaderboard_hidden as hidden from profiles
    where left(md5(user_id), 12) = ${id} and banned = false
    limit 1
  `;
  const profile = profiles[0];
  if (!profile) return empty;
  const me = profile.user_id === viewerId;
  // A hidden trader's results are only shown to themselves.
  if (profile.hidden && !me) return empty;

  const accounts = await sql<{ cash: number; started_at: unknown }>`
    select cash, started_at from paper_accounts where user_id = ${profile.user_id}
  `;
  const positions = await sql<{ token_id: string; chain: string; address: string; symbol: string; qty: number; cost: number; last_price: number }>`
    select token_id, chain, address, symbol, qty, cost, last_price from paper_positions
    where user_id = ${profile.user_id} and qty > 0
  `;
  const totals = await sql<{ trades: number; sells: number; wins: number; realized: number; best: number; worst: number; volume: number }>`
    select count(*)::int as trades,
      count(*) filter (where side = 'sell')::int as sells,
      count(*) filter (where side = 'sell' and pnl > 0)::int as wins,
      coalesce(sum(pnl) filter (where side = 'sell'), 0)::float8 as realized,
      coalesce(max(pnl) filter (where side = 'sell'), 0)::float8 as best,
      coalesce(min(pnl) filter (where side = 'sell'), 0)::float8 as worst,
      coalesce(sum(usd), 0)::float8 as volume
    from paper_trades where user_id = ${profile.user_id}
  `;
  const sells = await sql<{ pnl: number; usd: number; created_at: unknown }>`
    select pnl, usd, created_at from paper_trades
    where user_id = ${profile.user_id} and side = 'sell'
    order by created_at desc, id desc
    limit 2000
  `;
  const recent = await sql<TradeRow>`
    select id, side, symbol, chain, address, usd, pnl, price, source, created_at from paper_trades
    where user_id = ${profile.user_id}
    order by id desc
    limit ${CARD_TRADES + 1}
  `;
  const coinRows = await sql<{
    symbol: string;
    chain: string;
    address: string;
    trades: number;
    sells: number;
    wins: number;
    bought: number;
    sold: number;
    realized: number;
    last_at: unknown;
  }>`
    select (array_agg(symbol order by created_at desc))[1] as symbol, chain, address,
      count(*)::int as trades,
      count(*) filter (where side = 'sell')::int as sells,
      count(*) filter (where side = 'sell' and pnl > 0)::int as wins,
      coalesce(sum(usd) filter (where side = 'buy'), 0)::float8 as bought,
      coalesce(sum(usd) filter (where side = 'sell'), 0)::float8 as sold,
      coalesce(sum(pnl) filter (where side = 'sell'), 0)::float8 as realized,
      max(created_at) as last_at
    from paper_trades where user_id = ${profile.user_id}
    group by chain, address
    order by max(created_at) desc
    limit 60
  `;
  const social = await sql<{ followers: number; following: number }>`
    select (select count(*)::int from follows where following_id = ${profile.user_id}) as followers,
      (select count(*)::int from follows where follower_id = ${profile.user_id}) as following
  `;
  const follows = me
    ? []
    : await sql<{ n: number }>`select count(*)::int as n from follows where follower_id = ${viewerId} and following_id = ${profile.user_id}`;

  const marks = await livePrices(positions.map((row) => row.token_id));
  const cash = accounts[0] ? num(accounts[0].cash) : BOARD_START_CASH;
  const held = positions.map((row) => ({ tokenId: row.token_id, qty: num(row.qty), lastPrice: num(row.last_price) }));
  const mark = (tokenId: string) => marks.get(tokenId) ?? 0;
  const equity = equityOf(cash, held, mark);
  const total = totals[0];
  const open = positions.map((row) => {
    const px = mark(row.token_id) || num(row.last_price);
    const value = num(row.qty) * px;
    return { symbol: row.symbol, chain: row.chain, address: row.address, value, pnl: value - num(row.cost), cost: num(row.cost) };
  });
  const pnlTotal = equity - BOARD_START_CASH;
  const sellList = sells.map((row) => ({ pnl: num(row.pnl), usd: num(row.usd), time: ms(row.created_at) }));

  // Rank from the same cached board the Traders list shows, so the two agree.
  let rank: number | null = null;
  let ranked = 0;
  try {
    const entry = await boardEntry(sql, "all");
    const board = rankBoard(entry.people, "all", (tokenId) => entry.marks.get(tokenId) ?? 0, profile.user_id, Number.MAX_SAFE_INTEGER);
    rank = board.mine?.rank ?? null;
    ranked = board.rows.length;
  } catch {
    // Rank is a nice-to-have; the card still loads without it.
  }

  return {
    found: true,
    id,
    name: publicName(profile.display_name, id),
    avatar: profile.avatar || "",
    bio: profile.bio || "",
    me,
    followingThem: (follows[0]?.n ?? 0) > 0,
    startedAt: accounts[0] ? ms(accounts[0].started_at) : 0,
    equity,
    pnl: pnlTotal,
    returnPct: (pnlTotal / BOARD_START_CASH) * 100,
    realized: num(total?.realized),
    unrealized: open.reduce((sum, row) => sum + row.pnl, 0),
    trades: num(total?.trades),
    sells: num(total?.sells),
    winRate: num(total?.sells) > 0 ? Math.round((num(total?.wins) / num(total?.sells)) * 100) : null,
    bestTrade: num(total?.best),
    worstTrade: num(total?.worst),
    days: dailyBuckets(sellList),
    open: open.sort((a, b) => b.value - a.value).slice(0, 20),
    recent: recent.slice(0, CARD_TRADES).map(cardTrade),
    moreTrades: recent.length > CARD_TRADES,
    rank,
    ranked,
    followers: num(social[0]?.followers),
    following: num(social[0]?.following),
    volume: num(total?.volume),
    stats: profileStats(sellList),
    coins: coinRows.map((row) => ({
      symbol: row.symbol,
      chain: row.chain,
      address: row.address,
      trades: num(row.trades),
      sells: num(row.sells),
      wins: num(row.wins),
      bought: num(row.bought),
      sold: num(row.sold),
      realized: num(row.realized),
      lastTime: ms(row.last_at),
    })),
  };
}

const CARD_TRADES = 30;
const PAGE_TRADES = 40;

type TradeRow = {
  id: number;
  side: string;
  symbol: string;
  chain: string;
  address: string;
  usd: number;
  pnl: number;
  price: number;
  source: string;
  created_at: unknown;
};

function cardTrade(row: TradeRow): CardTrade {
  return {
    id: String(row.id),
    side: row.side === "sell" ? "sell" : "buy",
    symbol: row.symbol,
    chain: row.chain,
    address: row.address,
    usd: num(row.usd),
    pnl: num(row.pnl),
    price: num(row.price),
    source: row.source || "quick",
    time: ms(row.created_at),
  };
}

/**
 * Older paper trades for a profile, newest first, before trade id `before`.
 * Same privacy rule as the card: a hidden trader is only visible to themselves.
 */
export async function buildTradePage(sql: Sql, id: string, before: number, viewerId: string): Promise<TradePage> {
  if (!id) return { trades: [], more: false };
  const profiles = await sql<{ user_id: string; hidden: boolean }>`
    select user_id, leaderboard_hidden as hidden from profiles
    where left(md5(user_id), 12) = ${id} and banned = false
    limit 1
  `;
  const profile = profiles[0];
  if (!profile || (profile.hidden && profile.user_id !== viewerId)) return { trades: [], more: false };
  const rows =
    before > 0
      ? await sql<TradeRow>`
          select id, side, symbol, chain, address, usd, pnl, price, source, created_at from paper_trades
          where user_id = ${profile.user_id} and id < ${before}
          order by id desc
          limit ${PAGE_TRADES + 1}
        `
      : await sql<TradeRow>`
          select id, side, symbol, chain, address, usd, pnl, price, source, created_at from paper_trades
          where user_id = ${profile.user_id}
          order by id desc
          limit ${PAGE_TRADES + 1}
        `;
  return { trades: rows.slice(0, PAGE_TRADES).map(cardTrade), more: rows.length > PAGE_TRADES };
}

/** Follow or unfollow a trader by their public board id. */
export async function setFollowById(sql: Sql, id: string, on: boolean, viewerId: string) {
  const rows = await sql<{ user_id: string; hidden: boolean }>`
    select user_id, leaderboard_hidden as hidden from profiles where left(md5(user_id), 12) = ${id} and banned = false limit 1
  `;
  const target = rows[0];
  if (!target || target.hidden) return { ok: false as const, following: false };
  if (target.user_id === viewerId) return { ok: false as const, following: false };
  if (!on) {
    await sql`delete from follows where follower_id = ${viewerId} and following_id = ${target.user_id}`;
    return { ok: true as const, following: false };
  }
  await sql`insert into follows (follower_id, following_id) values (${viewerId}, ${target.user_id}) on conflict do nothing`;
  return { ok: true as const, following: true };
}
