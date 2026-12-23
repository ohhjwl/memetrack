import { createServerFn } from "@tanstack/react-start";
import { SAFE_ID, cacheSet } from "@/lib/bounded-cache";
import { upstreamFetch } from "@/lib/upstream";
import { CHAINS, DESK_CHAINS } from "@/lib/chains";
import { isPaperAddress } from "@/lib/coin-maker-core";

import {
  CHART_FRAMES,
  frameSpec,
  isFrameId,
  needsRollup,
  parseTicks,
  rollup,
  ticksToCandles,
  type Candle,
  type FrameId,
  type FrameSpec,
  type TickBody,
} from "@/lib/chart-core";

export { CHART_FRAMES, type Candle, type FrameId };

/** DexScreener chain id → GeckoTerminal network, from the chain catalog. */
const NET: Record<string, string> = Object.fromEntries(DESK_CHAINS.map((chain) => [chain, CHAINS[chain].gecko]));

const cache = new Map<string, { at: number; candles: Candle[] }>();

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
  const res = await upstreamFetch(url, { headers: { accept: "application/json" }, timeoutMs: 8000 });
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

export const loadCandles = createServerFn({ method: "POST" })
  .validator((input: { chain?: string; pair?: string; address?: string; frame?: string; before?: number }) => {
    const chain = String(input?.chain ?? "").toLowerCase();
    const pair = String(input?.pair ?? "").trim().slice(0, 80);
    const address = String(input?.address ?? "").trim().slice(0, 80);
    const frame = String(input?.frame ?? "5m");
    const before = Math.floor(Number(input?.before ?? 0));
    if (!NET[chain] && !(chain === "paper" && isPaperAddress(address))) throw new Error("Unsupported chain");
    if (!isFrameId(frame)) throw new Error("Bad frame");
    if (!pair && !address) throw new Error("Missing pool");
    if ((pair && !SAFE_ID.test(pair)) || (address && !SAFE_ID.test(address))) throw new Error("Bad pool");
    return { chain, pair, address, frame: frame as FrameId, before: Number.isFinite(before) && before > 0 ? before : 0 };
  })
  .handler(async ({ data }) => {
    const spec = frameSpec(data.frame);
    // Coins made on MemeTrack: candles come from their own trades, all in one read.
    if (data.chain === "paper") {
      const [{ coinCandles }, { getSql }] = await Promise.all([import("@/lib/paper-coins.server"), import("@/lib/db")]);
      const candles = data.before > 0 ? [] : await coinCandles(await getSql(), data.address, spec);
      return { ok: true as const, candles, live: candles.length > 0 };
    }
    // Seconds frames are built from the latest swaps; there's no older page to read.
    if (spec.source === "trades" && data.before > 0) return { ok: true as const, candles: [] as Candle[], live: false };
    const key = `${data.chain}:${data.pair || data.address}:${spec.id}:${data.before}`;
    const hit = cache.get(key);
    const ttl = data.before > 0 ? 10 * 60_000 : spec.source === "trades" ? 4_000 : spec.timeframe === "minute" ? 20_000 : 60_000;
    if (hit && Date.now() - hit.at < ttl) return { ok: true as const, candles: hit.candles, live: hit.candles.length > 0 };
    // Concurrent viewers of the same chart share one GeckoTerminal call.
    const running = inflight.get(key);
    if (running) return running;

    const job = fetchFrame(data, spec, key, hit).finally(() => inflight.delete(key));
    inflight.set(key, job);
    return job;
  });

const inflight = new Map<string, Promise<{ ok: true; candles: Candle[]; live: boolean }>>();
/** When GeckoTerminal is busy or down, keep showing the last candles for up to this long. */
const STALE_CANDLES_MS = 15 * 60_000;

async function readPool(network: string, pool: string, token: string, spec: FrameSpec, before: number) {
  if (spec.source === "trades") return swapCandles(network, pool, token, spec);
  const rows = await ohlcv(network, pool, spec, before);
  return needsRollup(spec) ? rollup(rows, spec) : rows;
}

async function fetchFrame(
  data: { chain: string; pair: string; address: string; before: number },
  spec: FrameSpec,
  key: string,
  hit: { at: number; candles: Candle[] } | undefined,
): Promise<{ ok: true; candles: Candle[]; live: boolean }> {
  const network = NET[data.chain];
  let candles: Candle[] = [];
  if (data.pair) {
    try {
      candles = await readPool(network, data.pair, data.address, spec, data.before);
    } catch {
      candles = [];
    }
  }
  if (!candles.length && data.address && !data.before) {
    try {
      const looked = await poolByToken(network, data.address);
      if (looked && looked !== data.pair) candles = await readPool(network, looked, data.address, spec, data.before);
    } catch {
      candles = [];
    }
  }
  if (candles.length) {
    cacheSet(cache, key, { at: Date.now(), candles });
  } else if (hit && Date.now() - hit.at < STALE_CANDLES_MS) {
    return { ok: true as const, candles: hit.candles, live: hit.candles.length > 0 };
  }
  return { ok: true as const, candles, live: candles.length > 0 };
}

/** Rough candles from the live price so the chart still draws if the pool feed is empty. */
export function estimateCandles(price: number, changePct: number, count = 96): Candle[] {
  if (!(price > 0)) return [];
  const start = price / (1 + changePct / 100 || 1);
  const step = 5 * 60;
  const now = Math.floor(Date.now() / 1000 / step) * step;
  const rows: Candle[] = [];
  let prev = start > 0 ? start : price;
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    const drift = start + (price - start) * t;
    const wobble = 1 + Math.sin(i * 1.7) * 0.012 + Math.cos(i * 0.45) * 0.008;
    const close = Math.max(drift * wobble, price * 0.0001);
    const open = prev;
    const high = Math.max(open, close) * (1 + 0.004);
    const low = Math.min(open, close) * (1 - 0.004);
    rows.push({
      time: now - (count - 1 - i) * step,
      open,
      high,
      low,
      close,
      volume: Math.abs(close - open) * (800 + (i % 7) * 120),
    });
    prev = close;
  }
  if (rows.length) rows[rows.length - 1].close = price;
  return rows;
}
