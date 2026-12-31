import { createServerFn } from "@tanstack/react-start";
import type { LandingMarket } from "@/lib/landing-live-core";

/** The landing page's market table and totals. Null when there is no live list to show. */
export const loadLandingMarket = createServerFn({ method: "GET" }).handler(async (): Promise<LandingMarket | null> => {
  const { cdnCache } = await import("@/lib/edge-cache.server");
  const { sharedTrending } = await import("@/lib/trending");
  const { toLandingMarket } = await import("@/lib/landing-live-core");
  try {
    const market = toLandingMarket(await sharedTrending());
    if (market) cdnCache(30, 120);
    return market;
  } catch {
    return null;
  }
});
