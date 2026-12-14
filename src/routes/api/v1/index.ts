import { createFileRoute } from "@tanstack/react-router";
import { API_VERSION, PUBLIC_API_LIMIT } from "@/lib/public-api-core";

/** `/api/v1`: what the public API offers. Full docs at /developers. */
export const Route = createFileRoute("/api/v1/")({
  server: {
    handlers: {
      OPTIONS: async () => (await import("@/lib/public-api.server")).apiOptions(),
      GET: async ({ request }) => {
        const { runApi, siteOriginSafe } = await import("@/lib/public-api.server");
        return runApi(request, async () => {
          const origin = await siteOriginSafe();
          return {
            cacheSeconds: 300,
            data: {
              name: "MemeTrack public API",
              version: API_VERSION,
              docs: `${origin}/developers`,
              rateLimit: { requestsPerMinute: PUBLIC_API_LIMIT.refillPerSec * 60, burst: PUBLIC_API_LIMIT.capacity },
              endpoints: [
                { method: "GET", path: "/api/v1/trending", params: { limit: "1-48, default 20" } },
                { method: "GET", path: "/api/v1/coins/{chain}/{address}", params: { chain: "solana | ethereum | base | bsc | arbitrum | avalanche" } },
                { method: "GET", path: "/api/v1/safety/{chain}/{address}", params: { chain: "solana | base | bsc", address: "token or pair address" } },
                { method: "GET", path: "/api/v1/leaderboard", params: { window: "all | 7d", limit: "1-50, default 10" } },
                { method: "GET", path: "/api/v1/traders/{id}", params: { period: "all | 30d | 7d | 1d" } },
              ],
              widgets: `${origin}/embed.js`,
            },
          };
        });
      },
    },
  },
});
