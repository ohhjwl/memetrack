import { createFileRoute } from "@tanstack/react-router";

/** `/robots.txt`: lets search engines index public pages and points them at the sitemap. */
export const Route = createFileRoute("/robots.txt")({
  server: {
    handlers: {
      GET: async () => {
        const { robotsTxt } = await import("@/lib/seo-core");
        const { siteOrigin } = await import("@/lib/share.server");
        return new Response(robotsTxt(siteOrigin()), {
          headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" },
        });
      },
    },
  },
});
