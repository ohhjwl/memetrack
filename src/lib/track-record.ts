import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import type { TrackRecord } from "@/lib/rug-flags.server";

export type { TrackRecord, TrackFlag } from "@/lib/rug-flags.server";

/** Public: how the rug watch's flags turned out. No sign-in, same for everyone. */
export const getTrackRecord = createServerFn({ method: "GET" }).handler(async (): Promise<TrackRecord> => {
  const { cdnCache } = await import("@/lib/edge-cache.server");
  const { buildTrackRecord } = await import("@/lib/rug-flags.server");
  cdnCache(120, 600);
  return buildTrackRecord(await getSql(), 30);
});
