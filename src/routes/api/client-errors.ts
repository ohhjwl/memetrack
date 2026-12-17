import { createFileRoute } from "@tanstack/react-router";
import { MAX_BODY, fingerprint, parseCspReport, parseReport } from "@/lib/client-errors-core";
import { RateLimiter, clientKey } from "@/lib/public-api-core";

/** Crash reports from the browser (see src/lib/client-errors.ts). Always 204 so pages never retry. */
const limiter = new RateLimiter({ capacity: 20, refillPerSec: 20 / 60 });
let lastPrune = 0;
/** Distinct crash reports kept at once: a script posting endless unique messages can't fill the table. */
const MAX_ROWS = 5000;
let fullCheckedAt = 0;
let full = false;

async function receive(request: Request): Promise<Response> {
  const done = new Response(null, { status: 204 });
  if (!limiter.take(clientKey(request.headers)).ok) return done;
  const text = await request.text().catch(() => "");
  if (!text || text.length > MAX_BODY) return done;
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return done;
  }
  // The same endpoint takes the browser's Content-Security-Policy violation reports (report-uri).
  const type = request.headers.get("content-type") ?? "";
  const report = /csp-report|reports\+json/i.test(type) ? parseCspReport(body) : parseReport(body);
  if (!report) return done;
  const ua = (request.headers.get("user-agent") ?? "").slice(0, 300);
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    if (Date.now() - fullCheckedAt > 60_000) {
      fullCheckedAt = Date.now();
      const rows = await sql<{ n: number }>`select count(*)::int as n from (select 1 from client_errors limit ${MAX_ROWS + 1}) t`;
      full = (rows[0]?.n ?? 0) > MAX_ROWS;
    }
    if (full) {
      // Full: only known reports keep counting; new ones wait until old rows age out.
      await sql`update client_errors set count = least(count + 1, 1000000000), last_seen = now() where fingerprint = ${fingerprint(report)}`;
      return done;
    }
    await sql`
      insert into client_errors (fingerprint, message, stack, source, url, user_agent, release)
      values (${fingerprint(report)}, ${report.message}, ${report.stack}, ${report.source}, ${report.url}, ${ua}, ${report.release})
      on conflict (fingerprint) do update set
        count = least(client_errors.count + 1, 1000000000),
        last_seen = now(),
        url = excluded.url,
        user_agent = excluded.user_agent,
        release = excluded.release,
        stack = case when excluded.stack <> '' then excluded.stack else client_errors.stack end
    `;
    if (Date.now() - lastPrune > 6 * 3600_000) {
      lastPrune = Date.now();
      await sql`delete from client_errors where last_seen < now() - interval '30 days'`;
    }
  } catch (error) {
    console.error("[client-errors] could not save", error instanceof Error ? error.message : error);
  }
  return done;
}

export const Route = createFileRoute("/api/client-errors")({
  server: {
    handlers: {
      POST: ({ request }) => receive(request),
    },
  },
});
