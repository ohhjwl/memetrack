import { createFileRoute } from "@tanstack/react-router";
import { isTokenAddress } from "@/lib/public-api-core";
import { isSafetyChain } from "@/lib/safety-api-core";

/**
 * `/api/v1/safety/solana/<mint or pair>`: the MemeTrack safety score with its four parts, top
 * holders, the dev wallet (holdings, sells, past coins), bundles and snipers, and live rug flags.
 * Read by the MemeTrack browser extension.
 */
export const Route = createFileRoute("/api/v1/safety/$chain/$address")({
  server: {
    handlers: {
      OPTIONS: async () => (await import("@/lib/public-api.server")).apiOptions(),
      GET: async ({ request, params }) => {
        const { runApi, safetyById, ApiError } = await import("@/lib/public-api.server");
        const chain = String(params.chain ?? "").toLowerCase();
        const address = String(params.address ?? "");
        return runApi(
          request,
          async () => {
            if (!isSafetyChain(chain)) throw new ApiError(400, "bad_chain", "Safety is read on solana, base and bsc.");
            if (!isTokenAddress(chain, address)) throw new ApiError(400, "bad_address", "That isn't a token or pair address on this chain.");
            const data = await safetyById(chain, address);
            // Unfinished reads are worth asking again for soon; finished ones hold a little longer.
            return { cacheSeconds: data.pending.length > 0 ? 5 : 15, data };
          },
          3,
        );
      },
    },
  },
});
