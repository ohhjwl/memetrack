/**
 * The copy.top trade feed for copied pump.fun and Fomo traders (server-only). Rules in
 * copy-feed-core.ts; copy-trade.server.ts turns what this reads into copies.
 */
import type { Sql } from "@/lib/db";
import { env } from "@/lib/env.server";
import { copyTopHeaders } from "@/lib/platform-board.server";
import { parseTape, type TapeTrade } from "@/lib/platform-profile-core";
import { memo, upstreamFetch } from "@/lib/upstream";
import { FEED_CALLS, FEED_OFF, FEED_ROWS, feedStatusOf, readFeedState, type CopyFeed, type FeedStatus } from "@/lib/copy-feed-core";

/** The feed's own row in copy_cursors: its checked_at is the shared read's lease, its last_ref the state. */
export const FEED_ROW = "*";

export function feedOn() {
  return Boolean(env("COPYTOP_API_KEY"));
}

export type FeedWant = { handle: string; since: number };
export type FeedRead = { status: FeedStatus; /** Trades per handle, oldest first. A trader that couldn't be read is missing. */ trades: Map<string, TapeTrade[]> };

/** Read the new trades of up to 25 traders, usually in one call. Never throws. */
export async function readFeed(wants: FeedWant[]): Promise<FeedRead> {
  const trades = new Map<string, TapeTrade[]>();
  const queue = wants.length ? [wants] : [];
  let status: FeedStatus = "ok";
  let calls = 0;
  while (queue.length) {
    const group = queue.shift()!;
    calls += 1;
    const params = new URLSearchParams({
      traders: group.map((want) => want.handle).join(","),
      since: new Date(Math.min(...group.map((want) => want.since))).toISOString(),
      limit: String(FEED_ROWS),
    });
    let answer: unknown = null;
    try {
      // Unpaced: this is a couple of calls a minute, and people browsing profiles must not hold it up.
      const res = await upstreamFetch(`https://copy.top/v1/trades?${params}`, { headers: { accept: "application/json", ...copyTopHeaders() }, timeoutMs: 9_000, pace: false });
      status = feedStatusOf(res.status);
      if (status === "ok") answer = await res.json();
      else console.warn(`[copy] trade feed answered ${res.status}`);
    } catch (err) {
      status = "down";
      console.warn("[copy] trade feed failed", err instanceof Error ? err.message : err);
    }
    if (status !== "ok") break;
    const rows = (answer as { trades?: unknown } | null)?.trades;
    // A full page may be hiding older trades: ask again for half the traders at a time.
    if (Array.isArray(rows) && rows.length >= FEED_ROWS && group.length > 1 && calls + queue.length + 2 <= FEED_CALLS) {
      const half = Math.ceil(group.length / 2);
      queue.push(group.slice(0, half), group.slice(half));
      continue;
    }
    for (const want of group) trades.set(want.handle, parseTape(answer, want.handle, want.since));
  }
  return { status, trades };
}

export async function saveFeedState(sql: Sql, status: FeedStatus, before: CopyFeed, now: number) {
  const state = JSON.stringify({ status, readAt: status === "ok" ? now : before.readAt });
  await sql`update copy_cursors set last_ref = ${state} where source_kind = 'platform' and source_id = ${FEED_ROW}`;
}

/** Whether copying pump.fun and Fomo traders is working right now. */
export async function copyFeed(sql: Sql): Promise<CopyFeed> {
  if (!feedOn()) return FEED_OFF;
  return memo("copy-feed-state", 5_000, 60_000, async () => {
    const rows = await sql<{ last_ref: string }>`select last_ref from copy_cursors where source_kind = 'platform' and source_id = ${FEED_ROW}`;
    return readFeedState(rows[0]?.last_ref);
  });
}
