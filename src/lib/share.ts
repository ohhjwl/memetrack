import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { isPublicId, type TraderCard } from "@/lib/leaderboard-core";
import { seasonCardPath, seasonCardText, type SeasonCard } from "@/lib/season-card-core";
import { parseSeasonParam } from "@/lib/season-core";
import {
  emptyShare,
  emptyTrade,
  isTradeId,
  parsePeriod,
  periodSharePath,
  periodShareText,
  sharePath,
  tradePath,
  tradeShareText,
  type SharePeriod,
  type ShareStats,
  type ShareTrade,
} from "@/lib/share-card-core";

export type { ShareStats, ShareTrade, SharePeriod } from "@/lib/share-card-core";

/**
 * What the share sheet needs for any card: the PNG, the public link (empty when
 * the trader is hidden or there's nothing to show) and the post text.
 */
export type ShareBundle = {
  kind: "results" | "trade" | "position" | "season";
  /** "empty": nothing to show yet (no trades, or the fill isn't on the server). */
  state: "ok" | "empty";
  hidden: boolean;
  image: string;
  /** Absolute public link, or "" when off. */
  link: string;
  text: string;
  /** Public profile link, or "" when hidden. */
  profile: string;
  stats?: ShareStats;
  trade?: ShareTrade;
  season?: SeasonCard;
};

function dataUrl(png: Uint8Array) {
  return `data:image/png;base64,${Buffer.from(png).toString("base64")}`;
}

/**
 * Public profile behind a share link: the period's results plus the same card
 * the in-app profile viewer shows. No sign-in needed, so hidden or banned
 * traders come back empty.
 */
export const getPublicShare = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const raw = typeof input === "string" ? { id: input } : ((input ?? {}) as { id?: unknown; period?: unknown });
    return { id: isPublicId(raw.id) ? raw.id : "", period: parsePeriod(raw.period) };
  })
  .handler(async ({ data }): Promise<{ stats: ShareStats; card: TraderCard | null; origin: string }> => {
    const { siteOrigin } = await import("@/lib/share.server");
    const origin = siteOrigin();
    if (!data.id) return { stats: emptyShare(""), card: null, origin };
    const sql = await getSql();
    const { buildShareStats, buildCard } = await import("@/lib/paper-ledger.server");
    const stats = await buildShareStats(sql, data.id, null, data.period);
    if (!stats.found) return { stats, card: null, origin };
    // An empty viewer id: never "me", never following, and hidden traders never resolve.
    const card = await buildCard(sql, data.id, "");
    return { stats, card: card.found ? card : null, origin };
  });

/** One closed trade behind a public trade link. */
export const getPublicTrade = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const raw = (input ?? {}) as { id?: unknown; trade?: unknown };
    return { id: isPublicId(raw.id) ? raw.id : "", trade: isTradeId(raw.trade) ? raw.trade : "" };
  })
  .handler(async ({ data }): Promise<{ trade: ShareTrade; origin: string }> => {
    const { siteOrigin } = await import("@/lib/share.server");
    const origin = siteOrigin();
    if (!data.id || !data.trade) return { trade: emptyTrade(data.id, data.trade), origin };
    const { buildShareTrade } = await import("@/lib/paper-ledger.server");
    return { trade: await buildShareTrade(await getSql(), data.id, data.trade, null), origin };
  });

/**
 * The caller's own results card for a period, including the PNG, even when they
 * hide from the board (they can still download the image; only the link is off).
 */
export const getMyShare = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: unknown) => ({ period: parsePeriod((input as { period?: unknown } | undefined)?.period) }))
  .handler(async ({ context, data }): Promise<ShareBundle> => {
    const sql = await getSql();
    const { buildShareStats, ownPublicId } = await import("@/lib/paper-ledger.server");
    const { siteOrigin } = await import("@/lib/share.server");
    const { renderShareImage } = await import("@/lib/share-image.server");
    const id = await ownPublicId(sql, context.userId);
    const stats = await buildShareStats(sql, id, context.userId, data.period);
    const origin = siteOrigin();
    const has = stats.found && stats.trades > 0;
    const pub = has && !stats.hidden;
    return {
      kind: "results",
      state: has ? "ok" : "empty",
      hidden: stats.hidden,
      image: dataUrl(await renderShareImage(stats)),
      link: pub ? `${origin}${periodSharePath(stats.id, data.period as SharePeriod)}` : "",
      text: periodShareText(stats, data.period),
      profile: stats.found && !stats.hidden ? `${origin}${sharePath(stats.id)}` : "",
      stats,
    };
  });

/** The caller's closed sell as a flex card, by the desk's fill id or the server trade id. */
export const getMyTradeShare = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = (input ?? {}) as { fillId?: unknown; tradeId?: unknown };
    const fillId = typeof raw.fillId === "string" ? raw.fillId.slice(0, 120) : "";
    const tradeId = isTradeId(raw.tradeId) ? raw.tradeId : "";
    return { fillId, tradeId };
  })
  .handler(async ({ context, data }): Promise<ShareBundle> => {
    const sql = await getSql();
    const { buildOwnTradeShare } = await import("@/lib/paper-ledger.server");
    const { siteOrigin } = await import("@/lib/share.server");
    const { renderTradeImage } = await import("@/lib/share-image.server");
    const trade = data.fillId || data.tradeId ? await buildOwnTradeShare(sql, context.userId, data) : emptyTrade("");
    return tradeBundle("trade", trade, siteOrigin(), trade.found ? dataUrl(await renderTradeImage(trade)) : "");
  });

/** The caller's open paper position on a coin, marked to the live price. Image only; the link is their profile. */
export const getMyPositionShare = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const tokenId = String((input as { tokenId?: unknown } | undefined)?.tokenId ?? "");
    return { tokenId: /^[a-z]+:[A-Za-z0-9]{20,64}$/.test(tokenId) ? tokenId : "" };
  })
  .handler(async ({ context, data }): Promise<ShareBundle> => {
    const sql = await getSql();
    const { buildOwnPositionShare } = await import("@/lib/paper-ledger.server");
    const { siteOrigin } = await import("@/lib/share.server");
    const { renderTradeImage } = await import("@/lib/share-image.server");
    const trade = data.tokenId ? await buildOwnPositionShare(sql, context.userId, data.tokenId) : emptyTrade("");
    return tradeBundle("position", trade, siteOrigin(), trade.found ? dataUrl(await renderTradeImage(trade)) : "");
  });

function tradeBundle(kind: "trade" | "position", trade: ShareTrade, origin: string, image: string): ShareBundle {
  const pub = trade.found && !trade.hidden;
  const profile = pub ? `${origin}${sharePath(trade.id)}` : "";
  return {
    kind,
    state: trade.found ? "ok" : "empty",
    hidden: trade.hidden,
    image,
    // Closed trades get their own page; an open position moves, so it links the profile.
    link: pub ? (kind === "trade" ? `${origin}${tradePath(trade.id, trade.tradeId)}` : profile) : "",
    text: trade.found ? tradeShareText(trade) : "",
    profile,
    trade,
  };
}

/** The caller's finished season as a card ("12" = Season 12, or a week key). Image works even when hidden; the link doesn't. */
export const getMySeasonShare = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: unknown) => ({ week: parseSeasonParam((input as { season?: unknown } | undefined)?.season) }))
  .handler(async ({ context, data }): Promise<ShareBundle> => {
    const sql = await getSql();
    const { buildSeasonCard } = await import("@/lib/season.server");
    const { siteOrigin } = await import("@/lib/share.server");
    const { renderSeasonImage } = await import("@/lib/share-image.server");
    const { emptySeasonCard } = await import("@/lib/season-card-core");
    const card = data.week ? await buildSeasonCard(sql, { week: data.week, userId: context.userId }) : emptySeasonCard();
    const origin = siteOrigin();
    const pub = card.found && !card.hidden;
    return {
      kind: "season",
      state: card.found ? "ok" : "empty",
      hidden: card.hidden,
      image: card.found ? dataUrl(await renderSeasonImage(card)) : "",
      link: pub ? `${origin}${seasonCardPath(card.id, card.season || card.week)}` : "",
      text: card.found ? seasonCardText(card) : "",
      profile: pub ? `${origin}${sharePath(card.id)}` : "",
      season: card,
    };
  });
