/**
 * Backup for the minute scheduler. `/api/alerts/run` should be called every
 * minute by cron-job.org (or Vercel Cron). If nobody calls it, alerts, paper
 * orders, copy trades, the sniper and contest settlement all stop. While any
 * signed-in desk is open, it nudges the server; the server runs the same job
 * only when the scheduler has been quiet, and only one instance at a time.
 * Pure rules + tests.
 */

/** Scheduler counts as quiet after this long without a run. */
export const STALE_MS = 100_000;
/** One backup run per this window across all instances (the lease). */
export const LEASE_MS = 55_000;
/** How often an open desk nudges. */
export const NUDGE_MS = 60_000;

export const LAST_RUN_KEY = "last_run";
export const LEASE_KEY = "backup_run_lease";
export const LAST_BACKUP_KEY = "last_backup_run";

function at(value: string | null | undefined): number {
  const t = value ? Date.parse(value) : NaN;
  return Number.isFinite(t) ? t : 0;
}

/** True when the scheduler hasn't run for STALE_MS (or never ran). */
export function schedulerQuiet(lastRun: string | null | undefined, now = Date.now()): boolean {
  return now - at(lastRun) >= STALE_MS;
}

/** A lease value at or before this time may be taken. */
export function leaseCutoff(now = Date.now()): string {
  return new Date(now - LEASE_MS).toISOString();
}

/** Seconds since the last scheduled run, for the log line. Null if it never ran. */
export function quietFor(lastRun: string | null | undefined, now = Date.now()): number | null {
  const t = at(lastRun);
  return t ? Math.round((now - t) / 1000) : null;
}
