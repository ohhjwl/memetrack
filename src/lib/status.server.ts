import { getSql } from "@/lib/db";
import { env } from "@/lib/env.server";
import { rpc } from "@/lib/payments/solana.server";
import { memo, upstreamFetch, upstreamHealth } from "@/lib/upstream";
import type { SourceId } from "@/lib/upstream-core";
import {
  COMPONENTS,
  bucketOf,
  dailyHistory,
  overall,
  probeHealth,
  runnerHealth,
  worse,
  type ComponentId,
  type DayCell,
  type Health,
  type Overall,
  type Probe,
  type Sample,
} from "@/lib/status-core";

/**
 * Public status: a live probe of every outside service the site leans on, plus the database and
 * the alerts runner, merged with what this server instance has seen from real traffic in the
 * last 10 minutes (so rate limits show even when a single probe gets through). Each check is
 * saved as a 5-minute sample for the 7-day history. Nothing here is user data, and no URL,
 * key or config value is ever returned.
 */

const SOL = "So11111111111111111111111111111111111111112";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const PROBE_TIMEOUT_MS = 6_000;
const STATUS_TTL_MS = 30_000;
const HISTORY_DAYS = 7;

export type StatusRow = {
  id: ComponentId;
  name: string;
  powers: string;
  health: Health;
  ms: number | null;
  note: string | null;
  uptime: number | null;
  days: DayCell[];
};

export type StatusReport = {
  overall: Overall;
  checkedAt: number;
  rows: StatusRow[];
  /** False when the history table can't be read (no database): the page hides the bars. */
  history: boolean;
};

async function timed(url: string, init: Parameters<typeof upstreamFetch>[1] = {}): Promise<Probe> {
  const started = Date.now();
  try {
    const res = await upstreamFetch(url, { timeoutMs: PROBE_TIMEOUT_MS, retry: 0, maxWaitMs: 1_500, ...init });
    const ms = Date.now() - started;
    await res.body?.cancel().catch(() => undefined);
    const cooled = res.headers.get("x-upstream-cooldown") === "1";
    return { health: probeHealth(res.ok, ms, res.status), ms: cooled ? null : ms, note: res.ok ? undefined : cooled ? "Backing off after a rate limit" : `HTTP ${res.status}` };
  } catch (error) {
    return { health: "down", ms: null, note: error instanceof Error && /Timed out/.test(error.message) ? "Timed out" : "No answer" };
  }
}

async function probeDatabase(): Promise<Probe> {
  const started = Date.now();
  try {
    const sql = await getSql();
    await sql`select 1 as ok`;
    const ms = Date.now() - started;
    return { health: probeHealth(true, ms, 200, 1_500), ms };
  } catch {
    return { health: "down", ms: null, note: "Not answering" };
  }
}

async function probeRpc(): Promise<Probe> {
  const started = Date.now();
  try {
    await rpc<number>("getSlot", []);
    const ms = Date.now() - started;
    return { health: probeHealth(true, ms), ms };
  } catch {
    return { health: "down", ms: null, note: "No RPC answered" };
  }
}

async function probeRunner(): Promise<Probe> {
  try {
    const sql = await getSql();
    const rows = await sql<{ value: string }>`select value from alert_state where key = 'last_run'`;
    return runnerHealth(rows[0]?.value ?? null, Date.now(), !!env("CRON_SECRET"));
  } catch {
    return { health: "unknown", ms: null };
  }
}

async function probeAll(): Promise<Record<ComponentId, Probe>> {
  const [database, dexscreener, geckoterminal, jupiter, solanaRpc, rugcheck, alerts] = await Promise.all([
    probeDatabase(),
    timed(`https://api.dexscreener.com/tokens/v1/solana/${SOL}`),
    timed("https://api.geckoterminal.com/api/v2/networks?page=1"),
    timed(`https://lite-api.jup.ag/price/v3?ids=${SOL}`),
    probeRpc(),
    timed(`https://api.rugcheck.xyz/v1/tokens/${BONK}/report/summary`),
    probeRunner(),
  ]);
  return {
    site: { health: "up", ms: null },
    database,
    dexscreener,
    geckoterminal,
    jupiter,
    "solana-rpc": solanaRpc,
    rugcheck,
    alerts,
  };
}

/** Real traffic on this instance can be worse than one probe (a 429 an hour of polling earned). */
function withTraffic(id: ComponentId, probe: Probe): Probe {
  const live = upstreamHealth()[id as SourceId];
  if (!live || live.calls < 5 || live.health === "unknown") return probe;
  const merged = worse(probe.health, live.health);
  if (merged === probe.health) return probe;
  const note = live.health === "limited" ? "Rate limited at times, serving cached data" : live.health === "slow" ? "Slow or failing at times" : live.lastErrorText || probe.note;
  return { ...probe, health: merged, note };
}

async function saveSamples(probes: Record<ComponentId, Probe>, now: number) {
  const sql = await getSql();
  const bucket = new Date(bucketOf(now)).toISOString();
  for (const spec of COMPONENTS) {
    const probe = probes[spec.id];
    if (probe.health === "unknown") continue;
    // Keep the worst result seen in the bucket.
    await sql`
      insert into status_samples (bucket, component, health, ms)
      values (${bucket}, ${spec.id}, ${probe.health}, ${probe.ms})
      on conflict (bucket, component) do update set
        health = case
          when array_position(array['up','slow','limited','down'], excluded.health)
             > array_position(array['up','slow','limited','down'], status_samples.health)
          then excluded.health else status_samples.health end,
        ms = greatest(status_samples.ms, excluded.ms)
    `;
  }
  await sql`delete from status_samples where bucket < now() - interval '8 days'`;
}

async function readSamples(): Promise<Sample[] | null> {
  try {
    const sql = await getSql();
    const rows = await sql<{ bucket: string | Date; component: string; health: string }>`
      select bucket, component, health from status_samples
      where bucket >= now() - interval '7 days'
    `;
    return rows.map((row) => ({
      at: new Date(row.bucket).getTime(),
      component: row.component as ComponentId,
      health: row.health as Health,
    }));
  } catch {
    return null;
  }
}

async function build(): Promise<StatusReport> {
  const now = Date.now();
  const raw = await probeAll();
  const probes = Object.fromEntries(COMPONENTS.map((c) => [c.id, withTraffic(c.id, raw[c.id])])) as Record<ComponentId, Probe>;
  // The database itself being down is shown, not hidden behind a failed history write.
  await saveSamples(probes, now).catch((err: unknown) => console.error("[status] sample write failed", err));
  const samples = await readSamples();
  const rows: StatusRow[] = COMPONENTS.map((spec) => {
    const probe = probes[spec.id];
    const history = samples ? dailyHistory(samples, spec.id, now, HISTORY_DAYS) : { cells: [], uptime: null };
    return {
      id: spec.id,
      name: spec.name,
      powers: spec.powers,
      health: probe.health,
      ms: probe.ms,
      note: probe.note ?? null,
      uptime: history.uptime,
      days: history.cells,
    };
  });
  return { overall: overall(rows), checkedAt: now, rows, history: samples !== null };
}

/** Shared by the page, /api/health and the scheduler; one probe round per 30 s per instance. */
export function statusReport(): Promise<StatusReport> {
  return memo("status", STATUS_TTL_MS, 5 * 60_000, build);
}
