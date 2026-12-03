import { createFileRoute } from "@tanstack/react-router";
import { isPublicId } from "@/lib/leaderboard-core";
import { isTradeId } from "@/lib/share-card-core";

/**
 * PNG for a closed-trade link's preview. Same privacy rule as the results card:
 * hidden or banned traders, and trades that aren't theirs, get a plain MemeTrack card.
 */
export const Route = createFileRoute("/api/share-image/trade/$id/$trade")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const id = String(params.id ?? "");
        const tradeId = String(params.trade ?? "").replace(/\.png$/, "");
        const { renderTradeImage } = await import("@/lib/share-image.server");
        let png: Uint8Array;
        try {
          if (!isPublicId(id) || !isTradeId(tradeId)) throw new Error("bad id");
          const { getSql } = await import("@/lib/db");
          const { buildShareTrade } = await import("@/lib/paper-ledger.server");
          png = await renderTradeImage(await buildShareTrade(await getSql(), id, tradeId, null));
        } catch {
          png = await renderTradeImage(null);
        }
        return new Response(png as BodyInit, {
          headers: {
            "content-type": "image/png",
            // A closed trade doesn't change, but hiding yourself should take effect quickly.
            "cache-control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
          },
        });
      },
    },
  },
});
