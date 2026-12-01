import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { isPublicId } from "@/lib/leaderboard-core";
import { emptyShare, type ShareStats } from "@/lib/share-card-core";

export type { ShareStats } from "@/lib/share-card-core";

/**
 * Public results for a share link. No sign-in needed, so it only ever returns
 * traders who show on the leaderboard: hidden or banned traders come back empty.
 */
export const getPublicShare = createServerFn({ method: "GET" })
  .validator((id: unknown) => (isPublicId(id) ? id : ""))
  .handler(async ({ data }): Promise<{ stats: ShareStats; origin: string }> => {
    const { siteOrigin } = await import("@/lib/share.server");
    const origin = siteOrigin();
    if (!data) return { stats: emptyShare(""), origin };
    const sql = await getSql();
    const { buildShareStats } = await import("@/lib/paper-ledger.server");
    return { stats: await buildShareStats(sql, data, null), origin };
  });

/**
 * The caller's own card, including the PNG, even when they hide from the board
 * (they can still download the image; only the public link is off).
 */
export const getMyShare = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<{ stats: ShareStats; origin: string; image: string }> => {
    const sql = await getSql();
    const { buildShareStats, ownPublicId } = await import("@/lib/paper-ledger.server");
    const { siteOrigin } = await import("@/lib/share.server");
    const { renderShareImage } = await import("@/lib/share-image.server");
    const id = await ownPublicId(sql, context.userId);
    const stats = await buildShareStats(sql, id, context.userId);
    const png = await renderShareImage(stats);
    return { stats, origin: siteOrigin(), image: `data:image/png;base64,${Buffer.from(png).toString("base64")}` };
  });
