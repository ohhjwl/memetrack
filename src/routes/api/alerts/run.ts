import { createFileRoute } from "@tanstack/react-router";

/**
 * Scheduled alert check, plus weekly contest settlement, copy trading, the launch sniper and watched wallet orders. Call it every minute or two from a scheduler.
 * Protected by CRON_SECRET, sent as `Authorization: Bearer <secret>` (what
 * Vercel Cron sends) or as `?key=<secret>` for schedulers that only take a URL.
 */
async function handle(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return Response.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  const url = new URL(request.url);
  const header = request.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7).trim() : (url.searchParams.get("key") ?? "");
  if (!safeEqual(given, secret)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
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
    return Response.json({ ok: true, ...report, contests, copy, sniper, walletOrders, status });
  } catch (err) {
    console.error("[alerts] run failed", err);
    return Response.json({ ok: false, error: "run failed" }, { status: 500 });
  }
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const Route = createFileRoute("/api/alerts/run")({
  server: {
    handlers: {
      GET: ({ request }) => handle(request),
      POST: ({ request }) => handle(request),
    },
  },
});
