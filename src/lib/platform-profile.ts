import { createServerFn } from "@tanstack/react-start";
import type { CopyFeed } from "@/lib/copy-feed-core";
import { parseRef, type ProfileAnswer, type TraderHit } from "@/lib/platform-profile-core";

/** One pump.fun / Fomo / Axiom / Hyperliquid trader, from public data providers (shared cache). */
export const loadPlatformProfile = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const ref = parseRef(input);
    if (!ref) throw new Error("That isn't a trader we can open");
    return ref;
  })
  .handler(async ({ data }): Promise<ProfileAnswer & { /** Is the live trade feed behind pump.fun / Fomo copying working? */ feed?: CopyFeed }> => {
    const { platformProfile } = await import("@/lib/platform-profile.server");
    if (data.platform !== "pumpfun" && data.platform !== "fomo") return platformProfile(data.platform, data.id);
    const { copyFeed } = await import("@/lib/copy-feed.server");
    const { getSql } = await import("@/lib/db");
    const [answer, feed] = await Promise.all([platformProfile(data.platform, data.id), getSql().then(copyFeed).catch(() => undefined)]);
    return { ...answer, feed };
  });

/** Find pump.fun and Fomo traders by name. */
export const searchPlatformTraders = createServerFn({ method: "GET" })
  .validator((input: unknown) => String(input ?? "").replace(/\s+/g, " ").trim().slice(0, 60))
  .handler(async ({ data }): Promise<TraderHit[]> => {
    if (data.length < 2) return [];
    const { searchTraders } = await import("@/lib/platform-profile.server");
    return searchTraders(data).catch(() => []);
  });
