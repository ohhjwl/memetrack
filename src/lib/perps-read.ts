/**
 * Reads Hyperliquid's public market data. No key, no account, nothing is ever sent but questions.
 * Runs in the browser (each trader on their own connection) and on the server, which fills paper
 * orders at its own prices.
 */
import { parseBook, parseFunding, parseMarkets, parsePerpCandles, type FundingRate, type OrderBook, type PerpMarket } from "@/lib/perps-core";
import type { Candle } from "@/lib/chart-core";
import { upstreamFetch } from "@/lib/upstream";

const URL_INFO = "https://api.hyperliquid.xyz/info";

async function info(body: unknown): Promise<unknown> {
  const res = await upstreamFetch(URL_INFO, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), timeoutMs: 6_000, retry: 1 });
  if (!res.ok) throw new Error(`Hyperliquid ${res.status}`);
  return res.json();
}

export async function readMarkets(): Promise<PerpMarket[]> {
  const rows = parseMarkets(await info({ type: "metaAndAssetCtxs" }));
  if (!rows.length) throw new Error("No perp markets");
  return rows;
}

/** Intervals the perps chart offers. Named as the rest of the desk names them. */
export const PERP_FRAMES = { "1m": ["1m", 60], "5m": ["5m", 300], "15m": ["15m", 900], "1H": ["1h", 3_600], "4H": ["4h", 14_400], "1D": ["1d", 86_400] } as const;
export type PerpFrame = keyof typeof PERP_FRAMES;
export const isPerpFrame = (id: unknown): id is PerpFrame => typeof id === "string" && Object.hasOwn(PERP_FRAMES, id);

export async function readRawCandles(coin: string, interval: string, startTime: number, endTime: number) {
  return parsePerpCandles(await info({ type: "candleSnapshot", req: { coin, interval, startTime, endTime } }));
}

/** Chart candles: seconds, and volume in dollars like every other chart here. */
export async function readPerpCandles(coin: string, frame: PerpFrame, bars = 500): Promise<Candle[]> {
  const [interval, seconds] = PERP_FRAMES[frame];
  const now = Date.now();
  const rows = await readRawCandles(coin, interval, now - bars * seconds * 1000, now);
  return rows.map((row) => ({ time: Math.floor(row.t / 1000), open: row.o, high: row.h, low: row.l, close: row.c, volume: row.v * row.c }));
}

export async function readOrderBook(coin: string): Promise<OrderBook> {
  const book = parseBook(await info({ type: "l2Book", coin }));
  if (!book) throw new Error("Empty order book");
  return book;
}

/** Hourly funding since `since`, oldest first. One answer holds 500 hours, so long gaps take a few reads. */
export async function readFunding(coin: string, since: number): Promise<FundingRate[]> {
  const out: FundingRate[] = [];
  let from = since + 1;
  for (let page = 0; page < 6; page += 1) {
    const rows = parseFunding(await info({ type: "fundingHistory", coin, startTime: from }));
    out.push(...rows);
    if (rows.length < 500) break;
    from = rows[rows.length - 1].t + 1;
  }
  return out;
}
