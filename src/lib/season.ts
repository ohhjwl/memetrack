import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { cleanCardParam, type SeasonCard } from "@/lib/season-card-core";
import { isWeekKey } from "@/lib/contest-core";
import { isRewardStatus, parseSeasonParam } from "@/lib/season-core";
import type { SeasonAdmin, SeasonDetail, SeasonsOverview } from "@/lib/season.server";

export type { SeasonAdmin, SeasonDetail, SeasonsOverview, SeasonRow, AwardRecord } from "@/lib/season.server";

/** Public: live season, past seasons and hall of fame. No sign-in, same for everyone. */
export const getSeasons = createServerFn({ method: "GET" }).handler(async (): Promise<SeasonsOverview> => {
  const sql = await getSql();
  const { cdnCache } = await import("@/lib/edge-cache.server");
  const { buildSeasonsOverview } = await import("@/lib/season.server");
  cdnCache(30, 120);
  return buildSeasonsOverview(sql);
});

/** Public: one season's standings ("12" = Season 12, or a week key). */
export const getSeason = createServerFn({ method: "GET" })
  .validator((input: unknown) => ({
    week: parseSeasonParam((input as { season?: unknown } | null)?.season ?? input),
    t: cleanCardParam((input as { t?: unknown } | null)?.t),
  }))
  .handler(async ({ data }): Promise<SeasonDetail & { origin: string; card: SeasonCard | null }> => {
    const sql = await getSql();
    const { cdnCache } = await import("@/lib/edge-cache.server");
    const { siteOrigin } = await import("@/lib/share.server");
    const { buildSeasonDetail } = await import("@/lib/season.server");
    const detail = await buildSeasonDetail(sql, data.week);
    cdnCache(detail.state === "final" ? 300 : 30, 600);
    // A shared result link: the trader's card, only when they're visible.
    let card: SeasonCard | null = null;
    if (data.t && detail.state === "final") {
      const found = await (await import("@/lib/season.server")).buildSeasonCard(sql, { week: data.week, id: data.t });
      card = found.found ? found : null;
    }
    return { ...detail, origin: siteOrigin(), card };
  });

async function requireAdmin(userId: string) {
  const sql = await getSql();
  const me = await sql<{ role: string }>`select role from profiles where user_id = ${userId}`;
  if (me[0]?.role !== "admin") throw new Error("Forbidden");
  return sql;
}

/** Admin: prize schedule for this and next week, plus every winner record. */
export const getSeasonAdmin = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<SeasonAdmin> => {
    const sql = await requireAdmin(context.userId);
    const { buildSeasonAdmin } = await import("@/lib/season.server");
    return buildSeasonAdmin(sql);
  });

/** Admin: set prize places from this week or next week on. */
export const updateSeasonPrizes = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { prizes?: unknown; from?: unknown }) => ({
    prizes: Array.isArray(input?.prizes) ? input.prizes : [],
    from: input?.from === "this" ? ("this" as const) : ("next" as const),
  }))
  .handler(async ({ context, data }) => {
    const sql = await requireAdmin(context.userId);
    const { saveSeasonPrizes } = await import("@/lib/season.server");
    return saveSeasonPrizes(sql, data.prizes, data.from);
  });

/** Admin: mark a hand-paid reward owed / sent (with an optional Solana signature) / void. */
export const markSeasonReward = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { week?: unknown; userId?: unknown; status?: unknown; tx?: unknown }) => {
    if (!isWeekKey(input?.week) || typeof input?.userId !== "string" || !input.userId || !isRewardStatus(input?.status)) {
      throw new Error("Bad request");
    }
    return { week: input.week, userId: input.userId.slice(0, 64), status: input.status, tx: input.tx };
  })
  .handler(async ({ context, data }) => {
    const sql = await requireAdmin(context.userId);
    const { setRewardStatus } = await import("@/lib/season.server");
    return { ok: await setRewardStatus(sql, data.week, data.userId, data.status, data.tx) };
  });
