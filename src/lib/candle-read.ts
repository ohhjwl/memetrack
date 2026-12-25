/**
 * Reading candles from GeckoTerminal. Runs on the server (shared by every visitor) and, when the
 * server can't get through, straight from the browser. See candles.ts and candle-client.ts.
 */
import { upstreamFetch } from "@/lib/upstream";
import { CHAINS, DESK_CHAINS } from "@/lib/chains";

import {
  frameSpec,
  needsRollup,
  parseTicks,
  rollup,
  ticksToCandles,
  type Candle,
  type FrameSpec,
  type FrameStatus,
  type TickBody,
} from "@/lib/chart-core";

/** DexScreener chain id → GeckoTerminal network, from the chain catalog. */
export const NET: Record<string, string> = Object.fromEntries(DESK_CHAINS.map((chain) => [chain, CHAINS[chain].gecko]));

function num(value: unknown) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function parseList(raw: unknown): Candle[] {
  if (!Array.isArray(raw)) return [];
  const rows: Candle[] = [];
  for (const item of raw) {
    if (!Array.isArray(item) || item.length < 5) continue;
    const time = Math.floor(num(item[0]));
    const open = num(item[1]);
    const high = num(item[2]);
    const low = num(item[3]);
    const close = num(item[4]);
    const volume = num(item[5]);
    if (time <= 0 || close <= 0 || open <= 0) continue;
    rows.push({ time, open, high: Math.max(high, open, close), low: Math.min(low || open, open, close), close, volume });
  }
  rows.sort((a, b) => a.time - b.time);
  const unique: Candle[] = [];
  for (const row of rows) {
    if (unique.length && unique[unique.length - 1].time === row.time) unique[unique.length - 1] = row;
    else unique.push(row);
  }
  return unique;
}

type GeckoBody = {
  data?: { attributes?: Record<string, unknown> } | { attributes?: Record<string, unknown> }[];
};

async function getJson(url: string): Promise<GeckoBody> {
  // upstreamFetch paces GeckoTerminal, retries a 429 once (honouring Retry-After) and times out.
  const res = await upstreamFetch(url, { headers: { accept: "application/json" }, timeoutMs: 6000 });
  // 400/401/404: it answered, and has nothing for this pool (not indexed yet, or older than it keeps).
  if (res.status === 400 || res.status === 401 || res.status === 404) return {};
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as GeckoBody;
}

async function ohlcv(network: string, pool: string, spec: FrameSpec, before: number) {
  const params = new URLSearchParams({ aggregate: String(spec.aggregate), limit: String(spec.limit), currency: "usd" });
  if (before > 0) params.set("before_timestamp", String(before));
  const body = await getJson(
    `https://api.geckoterminal.com/api/v2/networks/${network}/pools/${encodeURIComponent(pool)}/ohlcv/${spec.timeframe}?${params}`,
  );
  const list = body.data && !Array.isArray(body.data) ? body.data.attributes?.ohlcv_list : undefined;
  return parseList(list);
}

/** The pool's latest swaps (GeckoTerminal gives up to 300 from the last day) as seconds candles. */
async function swapCandles(network: string, pool: string, token: string, spec: FrameSpec) {
  const body = await getJson(`https://api.geckoterminal.com/api/v2/networks/${network}/pools/${encodeURIComponent(pool)}/trades`);
  const list = Array.isArray(body.data) ? body.data : [];
  return ticksToCandles(parseTicks({ data: list as TickBody["data"] }, token), spec);
}

async function poolByToken(network: string, address: string) {
  const body = await getJson(`https://api.geckoterminal.com/api/v2/networks/${network}/tokens/${encodeURIComponent(address)}/pools?page=1`);
  const list = Array.isArray(body.data) ? body.data : [];
  const first = list[0]?.attributes?.address;
  return typeof first === "string" ? first : "";
}

async function readPool(network: string, pool: string, token: string, spec: FrameSpec, before: number) {
  if (spec.source === "trades") return swapCandles(network, pool, token, spec);
  const rows = await ohlcv(network, pool, spec, before);
  return needsRollup(spec) ? rollup(rows, spec) : rows;
}

export type FrameQuery = { chain: string; pair: string; address: string; frame: string; before: number };
export type FrameResult = { status: FrameStatus; candles: Candle[] };

/**
 * One frame of candles: from the coin's pool, else from its biggest pool on GeckoTerminal.
 * "none" only when GeckoTerminal answered and has nothing; any failure on the way is "down".
 */
export async function readCandles(query: FrameQuery): Promise<FrameResult> {
  const spec = frameSpec(query.frame);
  const network = NET[query.chain];
  if (!network) return { status: "none", candles: [] };
  // Seconds frames are built from the latest swaps; there's no older page to read.
  if (spec.source === "trades" && query.before > 0) return { status: "none", candles: [] };
  let failed = false;
  if (query.pair) {
    try {
      const candles = await readPool(network, query.pair, query.address, spec, query.before);
      if (candles.length) return { status: "ok", candles };
    } catch {
      failed = true;
    }
  }
  // A failed read says nothing about the pool, so don't spend a second call looking for another one.
  if (!failed && query.address && !query.before) {
    try {
      const looked = await poolByToken(network, query.address);
      if (looked && looked !== query.pair) {
        const candles = await readPool(network, looked, query.address, spec, 0);
        if (candles.length) return { status: "ok", candles };
      }
    } catch {
      failed = true;
    }
  }
  return { status: failed ? "down" : "none", candles: [] };
}
