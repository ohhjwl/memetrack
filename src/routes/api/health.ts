import { createFileRoute } from "@tanstack/react-router";

/**
 * Machine-readable status for uptime monitors (cron-job.org, UptimeRobot, Better Stack…).
 * 200 while MemeTrack works (even if slow or rate limited), 503 when a core part is down.
 * `?quick=1` skips the outside probes and only says the site is answering.
 */
async function handle(request: Request) {
  const url = new URL(request.url);
  const headers = { "cache-control": "no-store" };
  if (url.searchParams.get("quick") === "1") return Response.json({ ok: true, status: "operational" }, { headers });
  try {
    const { statusReport } = await import("@/lib/status.server");
    const report = await statusReport();
    const body = {
      ok: report.overall !== "outage",
      status: report.overall,
      checkedAt: new Date(report.checkedAt).toISOString(),
      components: Object.fromEntries(report.rows.map((row) => [row.id, { health: row.health, ms: row.ms }])),
    };
    return Response.json(body, { status: body.ok ? 200 : 503, headers });
  } catch {
    return Response.json({ ok: false, status: "unknown" }, { status: 503, headers });
  }
}

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: ({ request }) => handle(request),
    },
  },
});
