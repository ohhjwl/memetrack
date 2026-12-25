import { createFileRoute } from "@tanstack/react-router";

/**
 * Scheduled alert check, plus weekly contest settlement, copy trading, the launch sniper and watched wallet orders. Call it every minute or two from a scheduler.
 * Protected by CRON_SECRET, sent as `Authorization: Bearer <secret>` (what
 * Vercel Cron sends) or as `?key=<secret>` for schedulers that only take a URL.
 * This repository's Alerts workflow on GitHub sends its signed identity token instead.
 */
async function handle(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  const url = new URL(request.url);
  const header = request.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7).trim() : (url.searchParams.get("key") ?? "");
  const byKey = !!secret && safeEqual(given, secret);
  if (!byKey) {
    const { verifyGithubRun } = await import("@/lib/github-run.server");
    if (!(await verifyGithubRun(given))) {
      if (!secret) return Response.json({ error: "CRON_SECRET is not set" }, { status: 503 });
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
  }
  try {
    const { runIfQuiet, runScheduledJobs } = await import("@/lib/scheduled-run.server");
    if (!byKey) return Response.json({ ok: true, ran: await runIfQuiet() });
    return Response.json(await runScheduledJobs());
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
