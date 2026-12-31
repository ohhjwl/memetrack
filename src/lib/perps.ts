import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import type { OrderBook, PerpInput, PerpMarket } from "@/lib/perps-core";
import type { Candle } from "@/lib/chart-core";
import { isPerpFrame, readMarkets, readOrderBook, readPerpCandles, type PerpFrame } from "@/lib/perps-read";
import type { PerpAction, PerpResult, PerpState } from "@/lib/perps.server";
import { memo } from "@/lib/upstream";

export type { PerpAction, PerpState };

const COIN = /^[A-Za-z0-9]{1,20}$/;
const cleanCoin = (value: unknown) => (typeof value === "string" && COIN.test(value) ? value : "");
const cleanId = (value: unknown) => (typeof value === "string" ? value.slice(0, 64) : "");
const amount = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 && value < 1e12 ? value : null);

function needCoin(input: { coin?: unknown }) {
  const coin = cleanCoin(input?.coin);
  if (!coin) throw new Error("Unknown market");
  return coin;
}

/* Market data for browsers that can't reach Hyperliquid themselves. Shared by everyone. */

export const loadPerpMarkets = createServerFn({ method: "GET" }).handler(async (): Promise<PerpMarket[]> => {
  const rows = await memo("perp:markets", 2_000, 60_000, readMarkets);
  const { cdnCache } = await import("./edge-cache.server");
  cdnCache(3, 3);
  return rows;
});

export const loadPerpCandles = createServerFn({ method: "GET" })
  .validator((input: { coin?: string; frame?: string }): { coin: string; frame: PerpFrame } => ({ coin: needCoin(input), frame: isPerpFrame(input?.frame) ? input.frame : "15m" }))
  .handler(async ({ data }): Promise<Candle[]> => {
    const rows = await memo(`perp:chart:${data.coin}:${data.frame}`, 5_000, 300_000, () => readPerpCandles(data.coin, data.frame));
    const { cdnCache } = await import("./edge-cache.server");
    cdnCache(5, 10);
    return rows;
  });

export const loadPerpBook = createServerFn({ method: "GET" })
  .validator((input: { coin?: string }) => ({ coin: needCoin(input) }))
  .handler(async ({ data }): Promise<OrderBook> => {
    const book = await memo(`perp:view:${data.coin}`, 1_500, 0, () => readOrderBook(data.coin));
    const { cdnCache } = await import("./edge-cache.server");
    cdnCache(2, 2);
    return book;
  });

/* The signed-in trader's paper account. */

function cleanAction(raw: unknown): PerpAction | null {
  const row = (raw ?? {}) as Record<string, unknown>;
  const id = cleanId(row.id);
  switch (row.kind) {
    case "place": {
      const input = (row.input ?? {}) as Record<string, unknown>;
      const coin = cleanCoin(input.coin);
      const margin = amount(input.margin);
      const leverage = amount(input.leverage);
      if (!coin || !margin || !leverage || leverage > 100) return null;
      const clean: PerpInput = { coin, side: input.side === "short" ? "short" : "long", type: input.type === "limit" ? "limit" : "market", margin, leverage, price: amount(input.price), tp: amount(input.tp), sl: amount(input.sl) };
      return { kind: "place", input: clean };
    }
    case "close":
      return id ? { kind: "close", id, fraction: Math.min(1, amount(row.fraction) ?? 1) } : null;
    case "exits":
      return id ? { kind: "exits", id, tp: amount(row.tp), sl: amount(row.sl) } : null;
    case "margin":
      return id ? { kind: "margin", id, usd: amount(row.usd) ?? 0 } : null;
    case "cancel":
      return id ? { kind: "cancel", id } : null;
    default:
      return null;
  }
}

async function finish(result: PerpResult) {
  if (!result.notes.length) return;
  const { notifyCopies } = await import("@/lib/copy-trade.server");
  await notifyCopies(await getSql(), result.notes).catch((err) => console.error("[perps] alerts failed", err));
}

/** The account, settled up to now. An open desk calls this every so often. */
export const syncPerps = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<PerpState> => {
    const { runPerpAccount } = await import("@/lib/perps.server");
    const result = await runPerpAccount(await getSql(), context.userId, null);
    await finish(result);
    return result.state;
  });

export const tradePerps = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => cleanAction(input))
  .handler(async ({ context, data }): Promise<{ ok: boolean; reason: string; state: PerpState | null }> => {
    if (!data) return { ok: false, reason: "That order isn't valid", state: null };
    const { runPerpAccount } = await import("@/lib/perps.server");
    const result = await runPerpAccount(await getSql(), context.userId, data);
    await finish(result);
    return { ok: !result.problem, reason: result.problem, state: result.state };
  });

export const restartPerps = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<PerpState> => {
    const { resetPerps, runPerpAccount } = await import("@/lib/perps.server");
    const sql = await getSql();
    await resetPerps(sql, context.userId);
    return (await runPerpAccount(sql, context.userId, null)).state;
  });
