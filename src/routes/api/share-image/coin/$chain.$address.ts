import { createFileRoute } from "@tanstack/react-router";
import { parseCoinPage } from "@/lib/coin-page-core";

/**
 * PNG price card for a public coin page's link preview (og:image). Anyone can fetch it; it only
 * shows numbers DexScreener already shows publicly. Cached at the edge for a minute.
 */
export const Route = createFileRoute("/api/share-image/coin/$chain/$address")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const { renderCoinImage } = await import("@/lib/share-image.server");
        const { fetchCoinPage } = await import("@/lib/coin-page");
        const parsed = parseCoinPage(params.chain, params.address);
        let png: Uint8Array;
        try {
          png = await renderCoinImage(parsed ? await fetchCoinPage(parsed.chain, parsed.address) : null);
        } catch {
          png = await renderCoinImage(null);
        }
        return new Response(png as BodyInit, {
          headers: {
            "content-type": "image/png",
            "cache-control": "public, max-age=60, s-maxage=60, stale-while-revalidate=600",
          },
        });
      },
    },
  },
});
