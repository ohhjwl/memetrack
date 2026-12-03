import { createFileRoute } from "@tanstack/react-router";
import { isPublicId } from "@/lib/leaderboard-core";
import { parsePeriod } from "@/lib/share-card-core";

/**
 * PNG for a share link's preview (og:image). Public, so it only draws traders
 * who show on the leaderboard; anyone else gets a plain MemeTrack card.
 */
export const Route = createFileRoute("/api/share-image/$id")({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const id = String(params.id ?? "").replace(/\.png$/, "");
        const period = parsePeriod(new URL(request.url).searchParams.get("p"));
        const { renderShareImage } = await import("@/lib/share-image.server");
        let png: Uint8Array;
        try {
          if (!isPublicId(id)) throw new Error("bad id");
          const { getSql } = await import("@/lib/db");
          const { buildShareStats } = await import("@/lib/paper-ledger.server");
          png = await renderShareImage(await buildShareStats(await getSql(), id, null, period));
        } catch {
          png = await renderShareImage(null);
        }
        return new Response(png as BodyInit, {
          headers: {
            "content-type": "image/png",
            // Short edge cache: results move, and hiding yourself should take effect quickly.
            "cache-control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
          },
        });
      },
    },
  },
});
