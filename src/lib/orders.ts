import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { cleanNewOrder, type PaperOrder } from "@/lib/orders-core";

export type { PaperOrder, NewOrder } from "@/lib/orders-core";

/** Per-user throttle for desk-driven order checks, so a busy tab can't hammer DexScreener. */
const lastCheck = new Map<string, number>();
const CHECK_EVERY_MS = 4_000;

async function banned(userId: string) {
  const sql = await getSql();
  const rows = await sql<{ banned: boolean }>`select banned from profiles where user_id = ${userId}`;
  return rows[0]?.banned === true;
}

/** Place a paper limit / stop / take-profit order (with an optional stop-loss bracket). */
export const placeOrder = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => cleanNewOrder(input))
  .handler(async ({ context, data }): Promise<{ ok: true; orders: PaperOrder[] } | { ok: false; reason: string }> => {
    if (!data) return { ok: false, reason: "That order isn't valid" };
    if (await banned(context.userId)) return { ok: false, reason: "This account can't place orders" };
    const sql = await getSql();
    const { placePaperOrder } = await import("@/lib/paper-orders.server");
    return placePaperOrder(sql, context.userId, data);
  });

export const cancelOrder = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { id?: unknown; tokenId?: unknown; all?: unknown }) => ({
    id: typeof input?.id === "string" ? input.id.slice(0, 64) : "",
    tokenId: typeof input?.tokenId === "string" && /^[a-z0-9-]{2,20}:[A-Za-z0-9]{20,64}$/.test(input.tokenId) ? input.tokenId : null,
    all: input?.all === true,
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { cancelAllPaperOrders, cancelPaperOrder, listPaperOrders } = await import("@/lib/paper-orders.server");
    if (data.all) await cancelAllPaperOrders(sql, context.userId, data.tokenId);
    else if (data.id) await cancelPaperOrder(sql, context.userId, data.id);
    return { orders: await listPaperOrders(sql, context.userId) };
  });

/**
 * The desk calls this every few seconds while it is open: it checks the caller's
 * own open orders against fresh prices (so fills don't wait for the scheduler),
 * then returns the order list, including recent fills for the desk to mirror.
 */
export const syncOrders = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<{ orders: PaperOrder[] }> => {
    const sql = await getSql();
    const { listPaperOrders, runPaperOrders } = await import("@/lib/paper-orders.server");
    const now = Date.now();
    if (now - (lastCheck.get(context.userId) ?? 0) >= CHECK_EVERY_MS && !(await banned(context.userId))) {
      lastCheck.set(context.userId, now);
      if (lastCheck.size > 5000) lastCheck.clear();
      await runPaperOrders(sql, context.userId).catch((err) => console.error("[orders] desk check failed", err));
    }
    return { orders: await listPaperOrders(sql, context.userId) };
  });
