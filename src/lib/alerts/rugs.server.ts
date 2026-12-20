/**
 * Rug warnings (server-only), run by /api/alerts/run. For everyone with rug warnings on, looks at the
 * Solana coins they starred or hold in paper, reads the live rug watch for each (shared with the desk:
 * one chain read per coin every 15 s), and sends a push / Telegram note when the dev sells or moves
 * coins, the liquidity is drained, or the bundle wallets dump. Each event is sent once (alert_log).
 */
import { getSql } from "@/lib/db";
import { rugEvents } from "@/lib/rug-watch-core";
import { recordRugFlags } from "@/lib/rug-flags.server";
import type { Message } from "./engine.server";

/** Coins read per run. The rest rotate in over the next runs. */
const COINS_PER_RUN = 30;
/** Coins worth more than this are not followed (a rug watch is for small, young coins). */
const MAX_MC = 50_000_000;

type Pref = { user_id: string; watch: unknown; rug_on?: boolean | null };
type Send = (userId: string, key: string, message: Message) => Promise<boolean>;

function solanaIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((id): id is string => typeof id === "string" && id.startsWith("solana:"));
}

export async function runRugAlerts(prefs: Pref[], send: Send, now = Date.now()): Promise<{ coins: number; sent: number }> {
  const on = prefs.filter((pref) => pref.rug_on !== false);
  if (on.length === 0) return { coins: 0, sent: 0 };
  const sql = await getSql();
  const held = await sql<{ user_id: string; token_id: string; symbol: string }>`
    select user_id, token_id, symbol from paper_positions
    where user_id = any(${on.map((pref) => pref.user_id)}) and qty > 0 and chain = 'solana'
  `;
  const users = new Map<string, Set<string>>();
  const symbols = new Map<string, string>();
  const add = (id: string, userId: string) => users.set(id, (users.get(id) ?? new Set()).add(userId));
  for (const pref of on) solanaIds(pref.watch).forEach((id) => add(id, pref.user_id));
  for (const row of held) {
    add(row.token_id, row.user_id);
    symbols.set(row.token_id, row.symbol);
  }
  if (users.size === 0) return { coins: 0, sent: 0 };

  // Coins followed by the most people first; the tail rotates each minute so every coin gets a turn.
  const ranked = [...users.entries()].sort((a, b) => b[1].size - a[1].size).map(([id]) => id);
  const head = ranked.slice(0, Math.ceil(COINS_PER_RUN / 2));
  const tail = ranked.slice(head.length);
  const offset = tail.length ? Math.floor(now / 60_000) % tail.length : 0;
  const picked = [...head, ...[...tail.slice(offset), ...tail.slice(0, offset)].slice(0, COINS_PER_RUN - head.length)];

  const { fetchQuotes } = await import("./engine.server");
  const quotes = await fetchQuotes(picked).catch(() => new Map());
  const { rugWatch } = await import("@/lib/rug-watch.server");
  let sent = 0;
  for (const id of picked) {
    const quote = quotes.get(id);
    if (quote && quote.marketCap > MAX_MC) continue;
    const mint = id.split(":")[1];
    if (!mint) continue;
    const watch = await rugWatch(mint).catch(() => null);
    const events = rugEvents(watch, quote?.symbol ?? symbols.get(id) ?? `${mint.slice(0, 4)}…`, now);
    // The public track record keeps every flag, whether or not anyone's alert goes out for it.
    if (events.length) {
      await recordRugFlags(
        sql,
        events.map((event) => ({
          key: event.key,
          mint,
          symbol: quote?.symbol ?? symbols.get(id) ?? "",
          kind: event.kind,
          price: quote?.price ?? null,
          marketCap: quote?.marketCap ?? null,
          liquidity: watch?.liquidity ?? null,
        })),
      ).catch((err) => console.error("[track-record] save failed", err));
    }
    for (const event of events) {
      for (const userId of users.get(id) ?? []) {
        if (await send(userId, event.key, { title: event.title, body: event.body, tokenId: id })) sent += 1;
      }
    }
  }
  return { coins: picked.length, sent };
}
