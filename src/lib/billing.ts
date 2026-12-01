import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { isPlanId, isTermId, type PlanId, type TermId } from "@/lib/pricing";
import { isCryptoCurrency, type CryptoCurrency } from "@/lib/payments/shared";

/**
 * Plan checkout server functions. Server-only payment code lives in
 * src/lib/payments/*.server.ts and is imported inside handlers so it never
 * reaches the browser bundle.
 */

export type Billing = {
  plan: PlanId;
  /** ISO time paid access ends (includes a short grace period). Empty for free or a manual admin grant. */
  until: string;
  source: "" | "stripe" | "crypto" | "referral" | "admin";
  cardSubscription: boolean;
  cardReady: boolean;
  cryptoRecipient: string;
  payments: { ref: string; provider: string; plan: string; term: string; amountUsd: number; amountNative: string; currency: string; at: string }[];
};

function planInput(input: { plan?: string; term?: string }): { plan: PlanId; term: TermId } {
  const plan = String(input?.plan ?? "");
  const term = String(input?.term ?? "month");
  if (!isPlanId(plan) || plan === "free" || !isTermId(term)) throw new Error("Pick a plan and a billing period.");
  return { plan, term };
}

async function assertNotBanned(userId: string) {
  const sql = await getSql();
  const rows = await sql<{ banned: boolean }>`select banned from profiles where user_id = ${userId}`;
  if (!rows[0]) throw new Error("Open the desk once before buying a plan.");
  if (rows[0].banned) throw new Error("This account cannot buy a plan.");
}

export const getBilling = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<Billing> => {
    const { stripeReady } = await import("@/lib/payments/stripe.server");
    const { treasury } = await import("@/lib/payments/solana.server");
    const sql = await getSql();
    const rows = await sql<{ plan: string; plan_expires_at: unknown; plan_source: string; stripe_subscription_id: string; learn_grant: boolean; role: string }>`
      select plan, plan_expires_at, plan_source, stripe_subscription_id, learn_grant, role from profiles where user_id = ${context.userId}
    `;
    const row = rows[0];
    const until = row?.plan_expires_at ? new Date(String(row.plan_expires_at)) : null;
    const live = !until || until.getTime() > Date.now();
    let plan: PlanId = row && live && isPlanId(row.plan) ? row.plan : "free";
    if (row?.learn_grant || row?.role === "admin") plan = "unlimited";
    const history = await sql<{ ref: string; provider: string; plan: string; term: string; amount_usd: string | number; amount_native: string; currency: string; created_at: unknown }>`
      select ref, provider, plan, term, amount_usd, amount_native, currency, created_at from payments
      where user_id = ${context.userId} order by created_at desc limit 20
    `;
    return {
      plan,
      until: until && live && plan !== "free" ? until.toISOString() : "",
      source: plan === "free" ? "" : until ? (row?.plan_source === "stripe" ? "stripe" : row?.plan_source === "referral" ? "referral" : "crypto") : "admin",
      cardSubscription: Boolean(row?.stripe_subscription_id) && live,
      cardReady: stripeReady(),
      cryptoRecipient: treasury(),
      payments: history.map((p) => ({
        ref: p.ref,
        provider: p.provider,
        plan: p.plan,
        term: p.term,
        amountUsd: Number(p.amount_usd),
        amountNative: p.amount_native,
        currency: p.currency,
        at: p.created_at instanceof Date ? p.created_at.toISOString() : String(p.created_at),
      })),
    };
  });

export const startCardCheckout = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(planInput)
  .handler(async ({ context, data }) => {
    await assertNotBanned(context.userId);
    const { createCheckout, createPortal, siteOrigin } = await import("@/lib/payments/stripe.server");
    const sql = await getSql();
    const rows = await sql<{ stripe_subscription_id: string; plan_expires_at: unknown; email: string }>`
      select p.stripe_subscription_id, p.plan_expires_at, u.email from profiles p join "user" u on u.id = p.user_id
      where p.user_id = ${context.userId}
    `;
    const row = rows[0];
    const active = row?.stripe_subscription_id && row.plan_expires_at && new Date(String(row.plan_expires_at)).getTime() > Date.now();
    // One card subscription at a time: changing plan or cancelling goes through Stripe's billing portal.
    if (active) return { url: await createPortal(context.userId, siteOrigin()), portal: true };
    const { planSwitchBlocked } = await import("@/lib/payments/grant.server");
    const blocked = await planSwitchBlocked(context.userId, data.plan);
    if (blocked) throw new Error(blocked);
    const url = await createCheckout({ userId: context.userId, email: row?.email ?? "", plan: data.plan, term: data.term, origin: siteOrigin() });
    return { url, portal: false };
  });

export const confirmCardCheckout = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((sessionId: string) => {
    const id = String(sessionId ?? "");
    if (!/^cs_[A-Za-z0-9_]{8,200}$/.test(id)) throw new Error("Bad checkout id");
    return id;
  })
  .handler(async ({ context, data }) => {
    const { confirmCheckout } = await import("@/lib/payments/stripe.server");
    const result = await confirmCheckout(data, context.userId);
    return { granted: Boolean((result as { granted?: boolean }).granted), until: String((result as { until?: string }).until ?? "") };
  });

export const openBillingPortal = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { createPortal, siteOrigin } = await import("@/lib/payments/stripe.server");
    return { url: await createPortal(context.userId, siteOrigin()) };
  });

export const startCryptoCheckout = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { plan?: string; term?: string; currency?: string }) => {
    const currency = String(input?.currency ?? "");
    if (!isCryptoCurrency(currency)) throw new Error("Pick SOL or USDC.");
    return { ...planInput(input), currency: currency as CryptoCurrency };
  })
  .handler(async ({ context, data }) => {
    await assertNotBanned(context.userId);
    const { planSwitchBlocked } = await import("@/lib/payments/grant.server");
    const blocked = await planSwitchBlocked(context.userId, data.plan);
    if (blocked) throw new Error(blocked);
    const { openCryptoCheckout } = await import("@/lib/payments/solana.server");
    return openCryptoCheckout(context.userId, data.plan, data.term, data.currency);
  });

export const checkCryptoPayment = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { id?: string; signature?: string }) => ({
    id: String(input?.id ?? "").slice(0, 64),
    signature: String(input?.signature ?? "").slice(0, 100),
  }))
  .handler(async ({ context, data }) => {
    const { checkCryptoCheckout } = await import("@/lib/payments/solana.server");
    return checkCryptoCheckout(context.userId, data.id, data.signature || undefined);
  });
