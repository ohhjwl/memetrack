/**
 * Public rug-watch track record (server-only). `recordRugFlags` saves each flag the rug watch raises,
 * `settleRugFlags` re-checks flags a day old and grades them, `buildTrackRecord` is what the public page shows.
 * Rules live in track-record-core.ts.
 */
import type { Sql } from "@/lib/db";
import { upstreamFetch } from "@/lib/upstream";
import {
  GIVE_UP_MS,
  GRADE_AFTER_MS,
  change,
  gradeFlag,
  isFlagKind,
  summarize,
  type FlagKind,
  type FlagRow,
  type TrackSummary,
} from "@/lib/track-record-core";

const num = (value: unknown) => {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
};
const orNull = (value: unknown) => {
  const n = value == null ? NaN : Number(value);
  return Number.isFinite(n) ? n : null;
};

export type FlagInput = {
  key: string;
  mint: string;
  symbol: string;
  kind: string;
  price: number | null;
  marketCap: number | null;
  liquidity: number | null;
};

/** Save new flags. The same rug-watch event is never saved twice (event_key), and a coin gets at most one flag of each kind a day. Returns how many were new. */
export async function recordRugFlags(sql: Sql, flags: FlagInput[]): Promise<number> {
  let added = 0;
  for (const flag of flags) {
    if (!isFlagKind(flag.kind) || !flag.mint) continue;
    const rows = await sql<{ event_key: string }>`
      insert into rug_flags (event_key, mint, symbol, kind, price_at_flag, mc_at_flag, liq_at_flag)
      select ${flag.key.slice(0, 200)}, ${flag.mint}, ${flag.symbol.slice(0, 24)}, ${flag.kind}, ${flag.price}, ${flag.marketCap}, ${flag.liquidity}
      -- One flag per coin and kind a day: ten dev sells in an hour are one call, not ten, so a single coin
      -- can't swing the public rate.
      where not exists (
        select 1 from rug_flags where mint = ${flag.mint} and kind = ${flag.kind} and flagged_at > now() - interval '24 hours'
      )
      on conflict (event_key) do nothing returning event_key
    `;
    added += rows.length;
  }
  return added;
}

type Pair = { baseToken?: { address?: string }; priceUsd?: string; liquidity?: { usd?: number } };

/** Price and total liquidity per mint now, from DexScreener (30 mints a call). Mints it doesn't know are left out. */
async function snapshots(mints: string[]): Promise<Map<string, { price: number; liq: number }>> {
  const out = new Map<string, { price: number; liq: number; best: number }>();
  for (let i = 0; i < mints.length; i += 30) {
    const chunk = mints.slice(i, i + 30);
    const res = await upstreamFetch(`https://api.dexscreener.com/tokens/v1/solana/${chunk.map(encodeURIComponent).join(",")}`, { maxWaitMs: 20_000 }).catch(() => null);
    if (!res?.ok) continue;
    const pairs = (await res.json().catch(() => [])) as Pair[];
    if (!Array.isArray(pairs)) continue;
    for (const pair of pairs) {
      const mint = pair.baseToken?.address;
      if (!mint) continue;
      const liq = num(pair.liquidity?.usd);
      const prev = out.get(mint);
      // Price from the deepest pool, liquidity summed over every pool.
      if (!prev) out.set(mint, { price: num(pair.priceUsd), liq, best: liq });
      else {
        prev.liq += liq;
        if (liq > prev.best) {
          prev.best = liq;
          prev.price = num(pair.priceUsd);
        }
      }
    }
  }
  return new Map([...out].map(([mint, value]) => [mint, { price: value.price, liq: value.liq }]));
}

/** Grade up to `limit` flags that are a day old. Flags nobody could re-check in three days close as unknown. */
export async function settleRugFlags(sql: Sql, now = Date.now(), limit = 40): Promise<{ graded: number; unknown: number }> {
  const due = await sql<{ event_key: string; mint: string; flagged_at: Date | string; price_at_flag: number | null; liq_at_flag: number | null }>`
    select event_key, mint, flagged_at, price_at_flag, liq_at_flag from rug_flags
    where checked_at is null and flagged_at <= ${new Date(now - GRADE_AFTER_MS).toISOString()}
    order by tried_at asc nulls first, flagged_at asc limit ${limit}
  `;
  if (!due.length) return { graded: 0, unknown: 0 };
  const snaps = await snapshots([...new Set(due.map((row) => row.mint))]).catch(() => new Map<string, { price: number; liq: number }>());
  let graded = 0;
  let unknown = 0;
  for (const row of due) {
    const snap = snaps.get(row.mint) ?? null;
    const age = now - (row.flagged_at instanceof Date ? row.flagged_at.getTime() : Date.parse(String(row.flagged_at)));
    // DexScreener not knowing the coin is not proof of a rug (pairs also vanish for other reasons):
    // try again next run, and after three days close the flag as "unknown", counted neither way.
    if (!snap && age < GIVE_UP_MS) {
      // Not found this time: move it to the back of the queue so newer flags still get graded.
      await sql`update rug_flags set tried_at = ${new Date(now).toISOString()} where event_key = ${row.event_key}`;
      continue;
    }
    const after = snap ?? { price: null, liq: null };
    const outcome = snap ? gradeFlag({ price: orNull(row.price_at_flag), liq: orNull(row.liq_at_flag) }, snap) : "unknown";
    await sql`
      update rug_flags set checked_at = ${new Date(now).toISOString()}, price_after = ${after.price}, liq_after = ${after.liq}, outcome = ${outcome}
      where event_key = ${row.event_key} and checked_at is null
    `;
    if (outcome === "unknown") unknown += 1;
    else graded += 1;
  }
  return { graded, unknown };
}

export type TrackFlag = {
  symbol: string;
  mint: string;
  kind: FlagKind;
  flaggedAt: number;
  mcAtFlag: number | null;
  outcome: string;
  priceChange: number | null;
  liqChange: number | null;
};

export type TrackRecord = {
  days: number;
  summary: TrackSummary;
  recent: TrackFlag[];
  updatedAt: number;
};

/** Everything the public page shows for the last `days` days. */
export async function buildTrackRecord(sql: Sql, days = 30, now = Date.now()): Promise<TrackRecord> {
  const since = new Date(now - days * 86_400_000).toISOString();
  const rows = await sql<{
    mint: string;
    symbol: string;
    kind: string;
    flagged_at: Date | string;
    price_at_flag: number | null;
    mc_at_flag: number | null;
    liq_at_flag: number | null;
    price_after: number | null;
    liq_after: number | null;
    outcome: string;
  }>`
    select mint, symbol, kind, flagged_at, price_at_flag, mc_at_flag, liq_at_flag, price_after, liq_after, outcome
    from rug_flags where flagged_at >= ${since} order by flagged_at desc limit 2000
  `;
  const flags = rows
    .filter((row) => isFlagKind(row.kind))
    .map((row): TrackFlag => ({
      symbol: row.symbol || `${row.mint.slice(0, 4)}…`,
      mint: row.mint,
      kind: row.kind as FlagKind,
      flaggedAt: row.flagged_at instanceof Date ? row.flagged_at.getTime() : Date.parse(String(row.flagged_at)),
      mcAtFlag: orNull(row.mc_at_flag),
      outcome: row.outcome,
      priceChange: row.outcome === "pending" || row.outcome === "unknown" ? null : change(orNull(row.price_at_flag), orNull(row.price_after)),
      liqChange: row.outcome === "pending" || row.outcome === "unknown" ? null : change(orNull(row.liq_at_flag), orNull(row.liq_after)),
    }));
  const input: FlagRow[] = flags.map((flag) => ({ kind: flag.kind, outcome: flag.outcome, priceChange: flag.priceChange }));
  return { days, summary: summarize(input), recent: flags.slice(0, 25), updatedAt: now };
}
