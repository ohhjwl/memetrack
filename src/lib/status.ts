import { createServerFn } from "@tanstack/react-start";
import type { StatusReport } from "@/lib/status.server";

export type { StatusReport, StatusRow } from "@/lib/status.server";

/** Public status for /status. Same answer for everyone, so the CDN keeps it 30 s. */
export const loadStatus = createServerFn({ method: "GET" }).handler(async (): Promise<StatusReport> => {
  const [{ statusReport }, { cdnCache }] = await Promise.all([import("./status.server"), import("./edge-cache.server")]);
  cdnCache(30, 60);
  return statusReport();
});
