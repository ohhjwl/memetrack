import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { cleanNewWalletOrder, type WalletOrder } from "@/lib/wallet-orders-core";

export type { WalletOrder, NewWalletOrder } from "@/lib/wallet-orders-core";

/** Per-user throttle for desk-driven checks, so a busy tab can't hammer DexScreener. */
const lastCheck = new Map<string, number>();
const CHECK_EVERY_MS = 4_000;

async function banned(userId: string) {
  const sql = await getSql();
  const rows = await sql<{ banned: boolean }>`select banned from profiles where user_id = ${userId}`;
  return rows[0]?.banned === true;
}

const TOKEN_ID = /^solana:[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SIGNATURE = /^[1-9A-HJ-NP-Za-km-z]{60,100}$/;

/** Place a watched wallet order (or several, when moving this device's old stops to the account). */
export const placeWalletOrders = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { orders?: unknown }) => (Array.isArray(input?.orders) ? input.orders.slice(0, 20).map(cleanNewWalletOrder) : []))
  .handler(async ({ context, data }): Promise<{ ok: true; orders: WalletOrder[] } | { ok: false; reason: string }> => {
    const list = data.filter((row): row is NonNullable<typeof row> => row != null);
    if (!list.length) return { ok: false, reason: "That order isn't valid" };
    if (await banned(context.userId)) return { ok: false, reason: "This account can't place orders" };
    const sql = await getSql();
    const { listWalletOrders, placeWalletOrder } = await import("@/lib/wallet-orders.server");
    let last: { ok: false; reason: string } | null = null;
    for (const input of list) {
      const result = await placeWalletOrder(sql, context.userId, input);
      if (!result.ok) last = result;
    }
    if (last && list.length === 1) return last;
    return { ok: true, orders: await listWalletOrders(sql, context.userId) };
  });

export const cancelWalletOrder = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { id?: unknown; tokenId?: unknown; all?: unknown }) => ({
    id: typeof input?.id === "string" ? input.id.slice(0, 64) : "",
    tokenId: typeof input?.tokenId === "string" && TOKEN_ID.test(input.tokenId) ? input.tokenId : null,
    all: input?.all === true,
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { cancelWalletOrders, listWalletOrders } = await import("@/lib/wallet-orders.server");
    await cancelWalletOrders(sql, context.userId, data);
    return { orders: await listWalletOrders(sql, context.userId) };
  });

/**
 * The desk calls this every few seconds while it is open: it checks the caller's
 * own orders against fresh prices (so a hit doesn't wait for the scheduler),
 * sends the alert for any that hit, and returns the list.
 */
export const syncWalletOrders = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<{ orders: WalletOrder[] }> => {
    const sql = await getSql();
    const [{ listWalletOrders, runWalletOrders }, { notifyCopies }] = await Promise.all([import("@/lib/wallet-orders.server"), import("@/lib/copy-trade.server")]);
    const now = Date.now();
    if (now - (lastCheck.get(context.userId) ?? 0) >= CHECK_EVERY_MS && !(await banned(context.userId))) {
      lastCheck.set(context.userId, now);
      if (lastCheck.size > 5000) lastCheck.clear();
      await runWalletOrders(sql, context.userId)
        .then((report) => notifyCopies(sql, report.notes))
        .catch((err) => console.error("[wallet-orders] desk check failed", err));
    }
    return { orders: await listWalletOrders(sql, context.userId) };
  });

/** Claim a triggered order before asking the wallet to sign. ok:false means another device has it, or it's gone. */
export const claimWalletOrder = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { id?: unknown }) => ({ id: typeof input?.id === "string" ? input.id.slice(0, 64) : "" }))
  .handler(async ({ context, data }): Promise<{ ok: boolean; order: WalletOrder | null }> => {
    const sql = await getSql();
    const { claimWalletOrder: claim } = await import("@/lib/wallet-orders.server");
    const order = data.id ? await claim(sql, context.userId, data.id) : null;
    return { ok: order != null, order };
  });

export const answerWalletOrder = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { id?: unknown; answer?: unknown; signature?: unknown; price?: unknown; reason?: unknown }) => ({
    id: typeof input?.id === "string" ? input.id.slice(0, 64) : "",
    answer: input?.answer === "sent" ? ("sent" as const) : input?.answer === "failed" ? ("failed" as const) : ("dismissed" as const),
    signature: typeof input?.signature === "string" && SIGNATURE.test(input.signature) ? input.signature : null,
    price: Number.isFinite(Number(input?.price)) && Number(input?.price) > 0 ? Number(input?.price) : null,
    reason: typeof input?.reason === "string" ? input.reason.replace(/[<>]/g, "").slice(0, 120) : null,
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { answerWalletOrder: answer, listWalletOrders } = await import("@/lib/wallet-orders.server");
    // "sent" needs a real signature, so a stray call can't mark an order filled.
    if (data.id && !(data.answer === "sent" && !data.signature)) await answer(sql, context.userId, data);
    return { orders: await listWalletOrders(sql, context.userId) };
  });
