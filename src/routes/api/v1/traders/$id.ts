import { createFileRoute } from "@tanstack/react-router";

/** `/api/v1/traders/<board id>?period=all|30d|7d|1d`: the numbers on a public /s/<id> profile. */
export const Route = createFileRoute("/api/v1/traders/$id")({
  server: {
    handlers: {
      OPTIONS: async () => (await import("@/lib/public-api.server")).apiOptions(),
      GET: async ({ request, params }) => {
        const { runApi, trader } = await import("@/lib/public-api.server");
        return runApi(request, async (url) => ({
          cacheSeconds: 60,
          data: await trader(String(params.id ?? ""), url.searchParams.get("period") ?? "all"),
        }));
      },
    },
  },
});
