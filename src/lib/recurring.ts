import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { cleanNewRecurring } from "@/lib/recurring-core";
import type { RecurringState } from "@/lib/recurring.server";

/** Per-user throttle for desk-driven checks. */
const lastCheck = new Map<string, number>();
const CHECK_EVERY_MS = 10_000;

const SIGNATURE = /^[1-9A-HJ-NP-Za-km-z]{60,100}$/;
const cleanId = (value: unknown) => (typeof value === "string" ? value.slice(0, 64) : "");
const positive = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null);

async function banned(userId: string) {
  const sql = await getSql();
  const rows = await sql<{ banned: boolean }>`select banned from profiles where user_id = ${userId}`;
  return rows[0]?.banned === true;
}

async function check(userId: string) {
  const sql = await getSql();
  const [{ runRecurring }, { notifyCopies }] = await Promise.all([import("@/lib/recurring.server"), import("@/lib/copy-trade.server")]);
  await runRecurring(sql, userId)
    .then((report) => notifyCopies(sql, report.notes))
    .catch((err) => console.error("[recurring] desk check failed", err));
}

/** Plans, prompts and recent buys. An open desk calls this, which also runs the caller's own due buys. */
export const syncRecurring = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<RecurringState> => {
    const now = Date.now();
    if (now - (lastCheck.get(context.userId) ?? 0) >= CHECK_EVERY_MS && !(await banned(context.userId))) {
      if (lastCheck.size > 5000) lastCheck.clear();
      lastCheck.set(context.userId, now);
      await check(context.userId);
    }
    const { listRecurring } = await import("@/lib/recurring.server");
    return listRecurring(await getSql(), context.userId);
  });

export const addRecurring = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => cleanNewRecurring(input))
  .handler(async ({ context, data }): Promise<{ ok: true; state: RecurringState } | { ok: false; reason: string }> => {
    if (!data) return { ok: false, reason: "That recurring buy isn't valid" };
    if (await banned(context.userId)) return { ok: false, reason: "This account can't set up recurring buys" };
    const sql = await getSql();
    const { createRecurring, listRecurring } = await import("@/lib/recurring.server");
    const result = await createRecurring(sql, context.userId, data);
    if (!result.ok) return result;
    // A plan that starts now makes its first buy (or asks for it) straight away.
    if (data.startAt == null) await check(context.userId);
    return { ok: true, state: await listRecurring(sql, context.userId) };
  });

export const editRecurring = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { id?: unknown; action?: unknown }) => ({
    id: cleanId(input?.id),
    action: input?.action === "pause" || input?.action === "resume" || input?.action === "delete" ? (input.action as "pause" | "resume" | "delete") : null,
  }))
  .handler(async ({ context, data }): Promise<RecurringState> => {
    const sql = await getSql();
    const { changeRecurring, listRecurring } = await import("@/lib/recurring.server");
    if (data.id && data.action) await changeRecurring(sql, context.userId, data.id, data.action);
    return listRecurring(sql, context.userId);
  });

/** Claim a due buy before asking the wallet to sign. ok:false means another device has it, or it closed. */
export const claimRecurringBuy = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { id?: unknown }) => ({ id: cleanId(input?.id) }))
  .handler(async ({ context, data }): Promise<{ ok: boolean }> => {
    const { claimRecurring } = await import("@/lib/recurring.server");
    return { ok: data.id ? await claimRecurring(await getSql(), context.userId, data.id) : false };
  });

export const answerRecurringBuy = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { id?: unknown; answer?: unknown; signature?: unknown; price?: unknown; usd?: unknown; reason?: unknown }) => ({
    id: cleanId(input?.id),
    answer: input?.answer === "sent" ? ("sent" as const) : input?.answer === "failed" ? ("failed" as const) : ("skipped" as const),
    signature: typeof input?.signature === "string" && SIGNATURE.test(input.signature) ? input.signature : null,
    price: positive(input?.price),
    usd: positive(input?.usd),
    reason: typeof input?.reason === "string" ? input.reason.replace(/[<>]/g, "").slice(0, 140) : null,
  }))
  .handler(async ({ context, data }): Promise<RecurringState> => {
    const sql = await getSql();
    const { answerRecurring, listRecurring } = await import("@/lib/recurring.server");
    if (data.id) await answerRecurring(sql, context.userId, data);
    return listRecurring(sql, context.userId);
  });
