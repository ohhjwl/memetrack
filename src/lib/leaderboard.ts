import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { cleanSyncFills, isPublicId, publicName, type Board, type BoardWindow, type TradePage, type TraderCard } from "@/lib/leaderboard-core";

export type { Board, BoardWindow, CardTrade, CoinRecord, LeaderRow, ProfileStats, TradePage, TraderCard, SyncFill } from "@/lib/leaderboard-core";

/** Send new paper fills to the server ledger. Safe to resend: each id counts once. */
export const syncPaperFills = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => cleanSyncFills(input))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const banned = await sql<{ banned: boolean }>`select banned from profiles where user_id = ${context.userId}`;
    if (banned[0]?.banned) return { accepted: data.map((fill) => fill.id), skipped: [] };
    const { applyFills } = await import("@/lib/paper-ledger.server");
    return applyFills(sql, context.userId, data);
  });

/** Start the caller's leaderboard record over at $10,000 (used by "Reset paper account"). */
export const resetPaperLedger = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const { resetLedger } = await import("@/lib/paper-ledger.server");
    await resetLedger(sql, context.userId);
    const { resetMadeCoins } = await import("@/lib/paper-coins.server");
    await resetMadeCoins(sql, context.userId);
    return { ok: true as const };
  });

export const getLeaderboard = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((window: unknown): BoardWindow => (window === "7d" ? "7d" : "all"))
  .handler(async ({ context, data }): Promise<Board> => {
    const sql = await getSql();
    const { buildBoard } = await import("@/lib/paper-ledger.server");
    const board = await buildBoard(sql, data, context.userId);
    const { badgesForIds } = await import("@/lib/invites.server");
    const badges = await badgesForIds(board.rows.map((row) => row.id));
    return badges.size ? { ...board, rows: board.rows.map((row) => ({ ...row, badge: badges.get(row.id) ?? null })) } : board;
  });

export const getTraderCard = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((id: unknown) => (isPublicId(id) ? id : ""))
  .handler(async ({ context, data }): Promise<TraderCard> => {
    const sql = await getSql();
    const { buildCard } = await import("@/lib/paper-ledger.server");
    return buildCard(sql, data, context.userId);
  });

/** Older trades for the profile viewer's Trades tab ("Load more"). */
export const getTraderTrades = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: { id?: unknown; before?: unknown }) => {
    const before = Number(input?.before);
    return { id: isPublicId(input?.id) ? input.id : "", before: Number.isSafeInteger(before) && before > 0 ? before : 0 };
  })
  .handler(async ({ context, data }): Promise<TradePage> => {
    const sql = await getSql();
    const { buildTradePage } = await import("@/lib/paper-ledger.server");
    return buildTradePage(sql, data.id, data.before, context.userId);
  });

export const getLeaderboardPrivacy = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const rows = await sql<{ hidden: boolean; tid: string; display_name: string }>`
      select leaderboard_hidden as hidden, left(md5(user_id), 12) as tid, display_name from profiles where user_id = ${context.userId}
    `;
    const row = rows[0];
    return {
      hidden: row?.hidden === true,
      named: Boolean((row?.display_name || "").trim()),
      shownAs: row ? publicName(row.display_name, row.tid) : "",
    };
  });

export const setLeaderboardHidden = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((hidden: unknown) => hidden === true)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await sql`update profiles set leaderboard_hidden = ${data} where user_id = ${context.userId}`;
    const { forgetBoards } = await import("@/lib/paper-ledger.server");
    forgetBoards();
    return { hidden: data };
  });

/** Follow or unfollow a trader from the board. Uses the public id, so handles stay private. */
export const followTrader = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { id?: unknown; on?: unknown }) => ({ id: isPublicId(input?.id) ? input.id : "", on: input?.on === true }))
  .handler(async ({ context, data }) => {
    if (!data.id) return { ok: false as const, following: false };
    const sql = await getSql();
    const { setFollowById } = await import("@/lib/paper-ledger.server");
    return setFollowById(sql, data.id, data.on, context.userId);
  });
