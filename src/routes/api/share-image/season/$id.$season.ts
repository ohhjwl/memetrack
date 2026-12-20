import { createFileRoute } from "@tanstack/react-router";
import { isPublicId } from "@/lib/leaderboard-core";
import { parseSeasonParam } from "@/lib/season-core";

/**
 * PNG for a season result link preview (`?t=<board id>` on /seasons/<n>). Same privacy rule as the
 * other cards: hidden or banned traders, and results that don't exist, get a plain MemeTrack card.
 */
export const Route = createFileRoute("/api/share-image/season/$id/$season")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const id = String(params.id ?? "");
        const week = parseSeasonParam(String(params.season ?? "").replace(/\.png$/, ""));
        const { renderSeasonImage } = await import("@/lib/share-image.server");
        let png: Uint8Array;
        try {
          if (!isPublicId(id) || !week) throw new Error("bad id");
          const { getSql } = await import("@/lib/db");
          const { buildSeasonCard } = await import("@/lib/season.server");
          png = await renderSeasonImage(await buildSeasonCard(await getSql(), { week, id }));
        } catch {
          png = await renderSeasonImage(null);
        }
        return new Response(png as BodyInit, {
          headers: {
            "content-type": "image/png",
            // A finished season doesn't change, but hiding yourself should take effect quickly.
            "cache-control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
          },
        });
      },
    },
  },
});
