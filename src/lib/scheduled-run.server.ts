import type { Sql } from "@/lib/db";
import { LAST_RUN_KEY, LEASE_KEY, leaseCutoff, schedulerQuiet } from "@/lib/scheduled-run-core";

/**
 * Everything the minute scheduler does, shared by `/api/alerts/run` (cron-job.org,
 * GitHub Actions, Vercel Cron) and the backup run an open desk triggers when the scheduler is quiet
 * (see scheduled-run-core.ts). Throws only if the alert run itself fails.
 */
export async function runScheduledJobs() {
  const { runAlerts } = await import("@/lib/alerts/engine.server");
  const report = await runAlerts();
  // The same scheduler settles weekly contests right after a week ends.
  let contests: unknown = null;
  try {
    const { getSql } = await import("@/lib/db");
    const { settleDueContests } = await import("@/lib/contest.server");
    contests = await settleDueContests(await getSql());
  } catch (err) {
    console.error("[contest] settle failed", err);
  }
  // Copy trading: read the sources people copy, fill paper copies, queue wallet prompts.
  let copy: unknown = null;
  try {
    const { getSql } = await import("@/lib/db");
    const { notifyCopies, runCopyTrades } = await import("@/lib/copy-trade.server");
    const sql = await getSql();
    const result = await runCopyTrades(sql);
    const sent = await notifyCopies(sql, result.notes);
    copy = { sources: result.sources, copied: result.copied, prompts: result.prompts, skipped: result.skipped, sent };
  } catch (err) {
    console.error("[copy] run failed", err);
  }
  // Launch sniper: auto-buy fresh launches that pass each rule (paper fills, wallet prompts).
  let sniper: unknown = null;
  try {
    const { getSql } = await import("@/lib/db");
    const { runSniper } = await import("@/lib/sniper.server");
    const { notifyCopies } = await import("@/lib/copy-trade.server");
    const sql = await getSql();
    const result = await runSniper(sql);
    const sent = await notifyCopies(sql, result.notes);
    sniper = { rules: result.rules, candidates: result.candidates, bought: result.bought, prompts: result.prompts, skipped: result.skipped, sent };
  } catch (err) {
    console.error("[sniper] run failed", err);
  }
  // Watched wallet orders: alert owners whose stop loss / take profit / limit hit (they approve the swap).
  let walletOrders: unknown = null;
  try {
    const { getSql } = await import("@/lib/db");
    const { runWalletOrders } = await import("@/lib/wallet-orders.server");
    const { notifyCopies } = await import("@/lib/copy-trade.server");
    const sql = await getSql();
    const result = await runWalletOrders(sql);
    const sent = await notifyCopies(sql, result.notes);
    walletOrders = { checked: result.checked, triggered: result.triggered, rearmed: result.rearmed, missed: result.missed, expired: result.expired, sent };
  } catch (err) {
    console.error("[wallet-orders] run failed", err);
  }
  // Recurring buys: fill due paper buys, ask wallet owners to approve theirs.
  let recurring: unknown = null;
  try {
    const { getSql } = await import("@/lib/db");
    const { runRecurring } = await import("@/lib/recurring.server");
    const { notifyCopies } = await import("@/lib/copy-trade.server");
    const sql = await getSql();
    const { notes, ...counts } = await runRecurring(sql);
    recurring = { ...counts, sent: await notifyCopies(sql, notes) };
  } catch (err) {
    console.error("[recurring] run failed", err);
  }
  // Paper perps: funding, liquidations, stops and limits since the last look.
  let perps: unknown = null;
  try {
    const { getSql } = await import("@/lib/db");
    const { runPerps } = await import("@/lib/perps.server");
    const { notifyCopies } = await import("@/lib/copy-trade.server");
    const sql = await getSql();
    const { notes, ...counts } = await runPerps(sql);
    perps = { ...counts, sent: await notifyCopies(sql, notes) };
  } catch (err) {
    console.error("[perps] run failed", err);
  }
  // Track record: grade rug-watch flags that are a day old.
  let trackRecord: unknown = null;
  try {
    const { getSql } = await import("@/lib/db");
    const { settleRugFlags } = await import("@/lib/rug-flags.server");
    trackRecord = await settleRugFlags(await getSql());
  } catch (err) {
    console.error("[track-record] settle failed", err);
  }
  // Status page history: one probe round per run (cached 30 s), saved as a 5-minute sample.
  let status: unknown = null;
  try {
    const { statusReport } = await import("@/lib/status.server");
    status = (await statusReport()).overall;
  } catch (err) {
    console.error("[status] check failed", err);
  }
  // One line per run, so Vercel logs show the scheduler is calling us.
  console.log("[alerts] run", JSON.stringify({ users: report.users, sent: report.sent, launches: report.launches ?? 0, wallets: report.wallets ?? 0 }));
  return { ok: true, ...report, contests, copy, sniper, walletOrders, recurring, perps, trackRecord, status };
}

/** Runs the jobs if nobody else took the lease in the last LEASE_MS. One winner across instances. */
export async function runWithLease(sql: Sql, now: number, onStart?: () => void): Promise<boolean> {
  // Insert, or overwrite only a lease older than LEASE_MS.
  const won = await sql<{ key: string }>`
    insert into alert_state (key, value) values (${LEASE_KEY}, ${new Date(now).toISOString()})
    on conflict (key) do update set value = excluded.value
    where alert_state.value <= ${leaseCutoff(now)}
    returning key
  `;
  if (!won.length) return false;
  onStart?.();
  await runScheduledJobs();
  return true;
}

/** The GitHub Actions run: does nothing when a faster scheduler or an open desk just ran. */
export async function runIfQuiet(): Promise<boolean> {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const now = Date.now();
  const rows = await sql<{ value: string }>`select value from alert_state where key = ${LAST_RUN_KEY}`;
  if (!schedulerQuiet(rows[0]?.value, now)) return false;
  return runWithLease(sql, now);
}
