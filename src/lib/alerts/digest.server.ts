/**
 * Daily digest (server-only), run by /api/alerts/run. For each person who turned it on and whose send
 * window is open, builds one note (watchlist moves, rug flags on coins they follow, the paper book's
 * day, the season clock) and sends it once per day through push / Telegram. Rules: digest-core.ts.
 */
import { getSql } from "@/lib/db";
import { weekEndMs, weekOf } from "@/lib/contest-core";
import { buildDigest, digestDue, digestKey, type DigestInput } from "@/lib/digest-core";
import { seasonNumber } from "@/lib/season-core";
import type { Message, Quote } from "./engine.server";

type Pref = { user_id: string; watch: unknown; digest_on?: boolean | null; digest_hour?: number | string | null };
type Send = (userId: string, key: string, message: Message) => Promise<boolean>;

/** Most digests built in one run (the rest go out on the next run, still inside their window). */
const PER_RUN = 60;

const num = (value: unknown) => {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
};

function ids(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
}

export async function runDigests(prefs: Pref[], quotes: Map<string, Quote>, send: Send, now = Date.now()): Promise<number> {
  const due = prefs.filter((pref) => pref.digest_on && digestDue(num(pref.digest_hour), now));
  if (due.length === 0) return 0;
  const sql = await getSql();
  const userIds = due.map((pref) => pref.user_id);

  // Skip anyone whose digest for this window already went out, before doing any reads for them.
  const sentRows = await sql<{ user_id: string; key: string }>`
    select user_id, key from alert_log where key like 'digest:%' and sent_at > ${new Date(now - 30 * 3_600_000).toISOString()} and user_id = any(${userIds})
  `;
  const sentKeys = new Set(sentRows.map((row) => `${row.user_id}|${row.key}`));
  // Cap after dropping the ones already sent, or the same first 60 would fill every run and the rest never get one.
  const todo = due.filter((pref) => !sentKeys.has(`${pref.user_id}|${digestKey(num(pref.digest_hour), now)}`)).slice(0, PER_RUN);
  if (todo.length === 0) return 0;
  const todoIds = todo.map((pref) => pref.user_id);

  const [accounts, positions, trades] = await Promise.all([
    sql<{ user_id: string; cash: number }>`select user_id, cash from paper_accounts where user_id = any(${todoIds})`,
    sql<{ user_id: string; token_id: string; qty: number; last_price: number }>`
      select user_id, token_id, qty, last_price from paper_positions where user_id = any(${todoIds}) and qty > 0
    `,
    sql<{ user_id: string; pnl: number; n: number }>`
      select user_id, coalesce(sum(pnl), 0) as pnl, count(*)::int as n from paper_trades
      where user_id = any(${todoIds}) and side = 'sell' and created_at > ${new Date(now - 86_400_000).toISOString()}
      group by user_id
    `,
  ]);
  const cashBy = new Map(accounts.map((row) => [row.user_id, num(row.cash)]));
  const tradesBy = new Map(trades.map((row) => [row.user_id, { pnl: num(row.pnl), n: num(row.n) }]));
  const heldBy = new Map<string, typeof positions>();
  for (const row of positions) heldBy.set(row.user_id, [...(heldBy.get(row.user_id) ?? []), row]);

  // Prices for held coins that the alert run didn't already fetch.
  const prices = new Map<string, number>();
  for (const [id, quote] of quotes) prices.set(id, quote.price);
  const missing = [...new Set(positions.map((row) => row.token_id))].filter((id) => !prices.has(id));
  if (missing.length) {
    const { fetchQuotes } = await import("./engine.server");
    for (const [id, quote] of await fetchQuotes(missing).catch(() => new Map<string, Quote>())) prices.set(id, quote.price);
  }

  // Rug flags in the last day on any solana coin these people star or hold.
  const mintsBy = new Map<string, Set<string>>();
  for (const pref of todo) {
    const set = new Set<string>();
    for (const id of ids(pref.watch)) if (id.startsWith("solana:")) set.add(id.slice("solana:".length));
    for (const row of heldBy.get(pref.user_id) ?? []) if (row.token_id.startsWith("solana:")) set.add(row.token_id.slice("solana:".length));
    mintsBy.set(pref.user_id, set);
  }
  const allMints = [...new Set([...mintsBy.values()].flatMap((set) => [...set]))];
  const flagRows = allMints.length
    ? await sql<{ mint: string; symbol: string; kind: string }>`
        select mint, symbol, kind from rug_flags where flagged_at > ${new Date(now - 86_400_000).toISOString()} and mint = any(${allMints})
        order by flagged_at desc
      `.catch(() => [])
    : [];

  const week = weekOf(now);
  const season = { number: seasonNumber(week), msLeft: weekEndMs(week) - now };
  let sent = 0;
  for (const pref of todo) {
    const watch = ids(pref.watch);
    const held = heldBy.get(pref.user_id) ?? [];
    const mints = mintsBy.get(pref.user_id) ?? new Set<string>();
    const hasBook = cashBy.has(pref.user_id) && (held.length > 0 || tradesBy.has(pref.user_id));
    const closed = tradesBy.get(pref.user_id);
    const input: DigestInput = {
      movers: watch.flatMap((id) => {
        const quote = quotes.get(id);
        return quote ? [{ symbol: quote.symbol, change: quote.change.h24 }] : [];
      }),
      watchCount: watch.length,
      flags: flagRows.filter((row) => mints.has(row.mint)).map((row) => ({ symbol: row.symbol || `${row.mint.slice(0, 4)}…`, kind: row.kind })),
      paper: hasBook
        ? {
            equity: (cashBy.get(pref.user_id) ?? 0) + held.reduce((sum, row) => sum + num(row.qty) * (prices.get(row.token_id) ?? num(row.last_price)), 0),
            realized24h: closed?.pnl ?? 0,
            sells24h: closed?.n ?? 0,
            open: held.length,
          }
        : null,
      season: season.number > 0 ? season : null,
    };
    const note = buildDigest(input);
    if (!note) continue;
    if (await send(pref.user_id, digestKey(num(pref.digest_hour), now), { ...note, path: "/app?tab=portfolio" })) sent += 1;
  }
  return sent;
}
