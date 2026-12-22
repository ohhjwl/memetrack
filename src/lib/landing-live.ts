import { createServerFn } from "@tanstack/react-start";
import type { LandingMarket, PreviewRow } from "@/lib/landing-live-core";

/**
 * Five real trending coins for the landing page preview. Kept tiny on purpose:
 * the landing bundle only gets this stub, and the answer is a few hundred bytes.
 */
export const loadLandingPreview = createServerFn({ method: "GET" }).handler(async (): Promise<PreviewRow[]> => {
  const { cdnCache } = await import("@/lib/edge-cache.server");
  const { sharedTrending } = await import("@/lib/trending");
  const { toPreviewRows } = await import("@/lib/landing-live-core");
  try {
    const rows = toPreviewRows(await sharedTrending());
    cdnCache(30, 120);
    return rows;
  } catch {
    return [];
  }
});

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
