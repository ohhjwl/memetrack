import { createFileRoute } from "@tanstack/react-router";

/** `/api/v1/trending?limit=20`: the desk's trending list (DexScreener boosts + profiles), by 24h volume. */
export const Route = createFileRoute("/api/v1/trending")({
  server: {
    handlers: {
      OPTIONS: async () => (await import("@/lib/public-api.server")).apiOptions(),
      GET: async ({ request }) => {
        const { runApi, clampInt, trendingCoins } = await import("@/lib/public-api.server");
        return runApi(request, async (url) => ({
          cacheSeconds: 20,
          data: await trendingCoins(clampInt(url.searchParams.get("limit"), 1, 48, 20)),
        }));
      },
    },
  },
});
