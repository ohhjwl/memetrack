import { useEffect } from "react";
import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { LAST_BACKUP_KEY, LAST_RUN_KEY, LEASE_KEY, NUDGE_MS, leaseCutoff, quietFor, schedulerQuiet } from "@/lib/scheduled-run-core";

/** See scheduled-run-core.ts. */

let checkedAt = 0;
let quietCache = false;

/**
 * Signed-in desks call this every minute. Cheap when the scheduler is healthy
 * (one read, cached 20 s per instance). When it's quiet, the first caller to take
 * the lease runs the scheduled jobs; everyone else returns at once.
 */
export const nudgeScheduler = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async (): Promise<{ ran: boolean }> => {
    const now = Date.now();
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    let lastRun: string | undefined;
    if (now - checkedAt < 20_000 && !quietCache) return { ran: false };
    try {
      const rows = await sql<{ value: string }>`select value from alert_state where key = ${LAST_RUN_KEY}`;
      lastRun = rows[0]?.value;
    } catch {
      return { ran: false };
    }
    checkedAt = now;
    quietCache = schedulerQuiet(lastRun, now);
    if (!quietCache) return { ran: false };
    // Take the lease: insert, or overwrite only a lease older than LEASE_MS. One winner.
    const stamp = new Date(now).toISOString();
    const won = await sql<{ key: string }>`
      insert into alert_state (key, value) values (${LEASE_KEY}, ${stamp})
      on conflict (key) do update set value = excluded.value
      where alert_state.value <= ${leaseCutoff(now)}
      returning key
    `.catch(() => []);
    if (!won.length) return { ran: false };
    console.log("[alerts] backup run", JSON.stringify({ quietSec: quietFor(lastRun, now) }));
    try {
      const { runScheduledJobs } = await import("@/lib/scheduled-run.server");
      await runScheduledJobs();
      await sql`
        insert into alert_state (key, value) values (${LAST_BACKUP_KEY}, ${stamp})
        on conflict (key) do update set value = excluded.value
      `.catch(() => undefined);
      quietCache = false;
      return { ran: true };
    } catch (err) {
      console.error("[alerts] backup run failed", err);
      return { ran: false };
    }
  });

/** Desk hook: nudge once a minute while the tab is visible and someone is signed in. */
export function useSchedulerNudge(signedIn: boolean) {
  useEffect(() => {
    if (!signedIn) return;
    let stopped = false;
    const tick = () => {
      if (stopped || document.visibilityState !== "visible") return;
      void nudgeScheduler().catch(() => undefined);
    };
    // A little jitter so many desks opened at once don't all call together.
    const first = window.setTimeout(tick, 5_000 + Math.random() * 10_000);
    const id = window.setInterval(tick, NUDGE_MS);
    return () => {
      stopped = true;
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [signedIn]);
}
