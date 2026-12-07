import { createFileRoute } from "@tanstack/react-router";
import { API_CHAINS, isApiChain, isTokenAddress } from "@/lib/public-api-core";

/** `/api/v1/coins/solana/<mint>`: one coin's price, market cap, liquidity, volume and moves. */
export const Route = createFileRoute("/api/v1/coins/$chain/$address")({
  server: {
    handlers: {
      OPTIONS: async () => (await import("@/lib/public-api.server")).apiOptions(),
      GET: async ({ request, params }) => {
        const { runApi, coinById, ApiError } = await import("@/lib/public-api.server");
        const chain = String(params.chain ?? "").toLowerCase();
        const address = String(params.address ?? "");
        return runApi(
          request,
          async () => {
            if (!isApiChain(chain)) throw new ApiError(400, "bad_chain", `Chain must be one of: ${API_CHAINS.join(", ")}.`);
            if (!isTokenAddress(chain, address)) throw new ApiError(400, "bad_address", "That isn't a token address on this chain.");
            return { cacheSeconds: 10, data: await coinById(chain, address) };
          },
          2,
        );
      },
    },
  },
});
