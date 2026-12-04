import { createFileRoute } from "@tanstack/react-router";

/**
 * `/api/v1/leaderboard?window=all|7d&limit=10`: MemeTrack's paper-trading board. Same ranking and
 * privacy as the desk: display names only, hidden and banned traders left out.
 */
export const Route = createFileRoute("/api/v1/leaderboard")({
  server: {
    handlers: {
      OPTIONS: async () => (await import("@/lib/public-api.server")).apiOptions(),
      GET: async ({ request }) => {
        const { runApi, clampInt, parseWindow, leaderboard } = await import("@/lib/public-api.server");
        return runApi(request, async (url) => ({
          cacheSeconds: 60,
          data: await leaderboard(parseWindow(url.searchParams.get("window")), clampInt(url.searchParams.get("limit"), 1, 50, 10)),
        }));
      },
    },
  },
});
