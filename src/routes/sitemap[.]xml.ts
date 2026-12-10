import { createFileRoute } from "@tanstack/react-router";

/**
 * `/sitemap.xml`: public pages plus the top public trader profiles (`/s/<id>`) from the
 * all-time board. Hidden and banned traders are already left out of the board. If the
 * database can't be read the static pages are still served.
 */
export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        const { PUBLIC_PAGES, sitemapXml, traderEntries } = await import("@/lib/seo-core");
        const { siteOrigin } = await import("@/lib/share.server");
        let ids: string[] = [];
        try {
          const { getSql } = await import("@/lib/db");
          const { buildBoard } = await import("@/lib/paper-ledger.server");
          const board = await buildBoard(await getSql(), "all", "");
          ids = board.rows.map((row) => row.id);
        } catch {
          /* static pages only */
        }
        const body = sitemapXml(siteOrigin(), [...PUBLIC_PAGES, ...traderEntries(ids, 200)]);
        return new Response(body, {
          headers: {
            "content-type": "application/xml; charset=utf-8",
            "cache-control": "public, max-age=600",
            "vercel-cdn-cache-control": "public, s-maxage=3600, stale-while-revalidate=86400",
          },
        });
      },
    },
  },
});
