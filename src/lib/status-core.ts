/**
 * Pure rules for the public status page (/status) and /api/health. No I/O, tested with node --test.
 */
import { worst, type Health } from "./upstream-core.ts";

export type { Health };

export type ComponentId =
  | "site"
  | "database"
  | "dexscreener"
  | "geckoterminal"
  | "jupiter"
  | "solana-rpc"
  | "rugcheck"
  | "alerts";

export type ComponentSpec = { id: ComponentId; name: string; powers: string; core: boolean };

/** In page order. `core` ones decide the headline; the rest can only make it "degraded". */
export const COMPONENTS: ComponentSpec[] = [
  { id: "site", name: "Website and desk", powers: "Pages, sign-in, paper trading", core: true },
  { id: "database", name: "Accounts database", powers: "Accounts, leaderboard, orders, saved wallets", core: true },
  { id: "dexscreener", name: "Market data (DexScreener)", powers: "Coin list, prices, search, paper fills", core: true },
  { id: "jupiter", name: "Swaps (Jupiter)", powers: "Real wallet buys and sells", core: true },
  { id: "solana-rpc", name: "Solana network", powers: "Balances, wallet history, payments", core: true },
  { id: "geckoterminal", name: "Charts and launches (GeckoTerminal)", powers: "Candles, Launches, Chain tracker", core: false },
  { id: "rugcheck", name: "Safety checks (RugCheck)", powers: "Safety scores", core: false },
  { id: "alerts", name: "Alerts and orders runner", powers: "Push/Telegram alerts, paper orders, copy trades", core: false },
];

export type Probe = { health: Health; ms: number | null; note?: string };

/** Turn a timed probe into a verdict. `ok` false with status 429 = limited. */
export function probeHealth(ok: boolean, ms: number, status = 0, slowMs = 2_500): Health {
  if (ok) return ms > slowMs ? "slow" : "up";
  if (status === 429) return "limited";
  return "down";
}

/** The alerts runner is healthy when a scheduler called it recently (Vercel calls every 15 minutes, up to 15 minutes late). */
export function runnerHealth(lastRunIso: string | null, now: number, configured: boolean): Probe {
  if (!configured) return { health: "unknown", ms: null, note: "Not set up" };
  if (!lastRunIso) return { health: "down", ms: null, note: "Has not run yet" };
  const at = Date.parse(lastRunIso);
  if (!Number.isFinite(at)) return { health: "unknown", ms: null };
  const age = now - at;
  const note = `Last run ${ago(age)}`;
  if (age <= 10 * 60_000) return { health: "up", ms: null, note };
  if (age <= 35 * 60_000) return { health: "slow", ms: null, note };
  return { health: "down", ms: null, note };
}

export function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

export type Overall = "operational" | "degraded" | "outage";

/** Headline: a core component down = outage; anything else not up = degraded. Unknown is ignored. */
export function overall(rows: { id: ComponentId; health: Health }[]): Overall {
  const core = new Set(COMPONENTS.filter((c) => c.core).map((c) => c.id));
  if (rows.some((row) => core.has(row.id) && row.health === "down")) return "outage";
  const level = worst(rows.map((row) => row.health));
  return level === "up" || level === "unknown" ? "operational" : "degraded";
}

export const OVERALL_TEXT: Record<Overall, string> = {
  operational: "All systems normal",
  degraded: "Some parts are slow or limited",
  outage: "Part of MemeTrack is down",
};

export const HEALTH_TEXT: Record<Health, string> = {
  up: "Normal",
  slow: "Slow",
  limited: "Rate limited",
  down: "Down",
  unknown: "No data",
};

/* ---------- history ---------- */

export const BUCKET_MS = 5 * 60_000;

export function bucketOf(at: number): number {
  return Math.floor(at / BUCKET_MS) * BUCKET_MS;
}

const SEVERITY: Record<Health, number> = { unknown: 0, up: 1, slow: 2, limited: 3, down: 4 };

/** The worse of two results, for keeping one row per bucket. */
export function worse(a: Health, b: Health): Health {
  return SEVERITY[a] >= SEVERITY[b] ? a : b;
}

export type Sample = { at: number; component: ComponentId; health: Health };

export type DayCell = { day: string; health: Health; uptime: number | null; samples: number };

/**
 * Per-component daily cells for the last `days` UTC days (oldest first), and uptime % over them.
 * A day's colour is its worst hour that had a real problem: one "down" 5-minute bucket alone is
 * shown as "slow" so a single blip doesn't paint the day red; 3+ down buckets (or half the day's
 * checks) make it "down".
 * Uptime counts "down" buckets as down and everything else (slow, limited) as up.
 */
export function dailyHistory(samples: Sample[], component: ComponentId, now: number, days = 7) {
  const today = Math.floor(now / 86_400_000);
  const cells: DayCell[] = [];
  let up = 0;
  let total = 0;
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const dayNo = today - offset;
    const rows = samples.filter((s) => s.component === component && Math.floor(s.at / 86_400_000) === dayNo && s.health !== "unknown");
    const downs = rows.filter((s) => s.health === "down").length;
    let health: Health = "unknown";
    if (rows.length) {
      health = "up";
      for (const row of rows) if (row.health !== "down") health = worse(health, row.health);
      if (downs >= 3 || downs * 2 >= rows.length) health = "down";
      else if (downs > 0) health = worse(health, "slow");
    }
    up += rows.length - downs;
    total += rows.length;
    cells.push({
      day: new Date(dayNo * 86_400_000).toISOString().slice(0, 10),
      health,
      uptime: rows.length ? (rows.length - downs) / rows.length : null,
      samples: rows.length,
    });
  }
  return { cells, uptime: total ? up / total : null };
}

/** "99.95%" style, never rounding a real outage up to 100%. */
export function uptimeLabel(rate: number | null): string {
  if (rate === null) return "—";
  if (rate >= 1) return "100%";
  const pct = Math.floor(rate * 10_000) / 100;
  return `${pct.toFixed(pct >= 99 ? 2 : 1)}%`;
}
