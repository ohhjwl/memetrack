import { getSql } from "@/lib/db";
import { PLANS, TERMS, isPlanId, isTermId, type PlanId, type TermId } from "@/lib/pricing";

/**
 * The one place a payment turns into plan time. Idempotent on `ref`: a Stripe
 * webhook retry, a return-page confirm and a crypto re-check can all land for
 * the same payment and only the first one grants.
 */
export type Grant = {
  ref: string;
  userId: string;
  provider: "stripe" | "sol" | "usdc";
  plan: PlanId;
  term: TermId;
  amountUsd: number;
  amountNative?: string;
  currency?: string;
  /** Exact end of the paid period (Stripe gives one). Otherwise term months from now, stacked on unexpired time for the same plan. */
  until?: Date;
};

/** Days of access kept after a period ends, so a late renewal webhook never locks someone out. */
export const GRACE_DAYS = 2;

export function addMonths(from: Date, months: number) {
  const next = new Date(from.getTime());
  next.setUTCMonth(next.getUTCMonth() + months);
  return next;
}

export async function grantPaidPlan(grant: Grant): Promise<{ granted: boolean; until: string }> {
  if (!isPlanId(grant.plan) || grant.plan === "free" || !isTermId(grant.term)) throw new Error("Bad plan");
  const sql = await getSql();
  const inserted = await sql<{ ref: string }>`
    insert into payments (ref, user_id, provider, plan, term, amount_usd, amount_native, currency)
    values (${grant.ref}, ${grant.userId}, ${grant.provider}, ${grant.plan}, ${grant.term},
      ${grant.amountUsd}, ${grant.amountNative ?? ""}, ${grant.currency ?? "usd"})
    on conflict (ref) do nothing
    returning ref
  `;
  if (inserted.length === 0) {
    const rows = await sql<{ plan_expires_at: unknown }>`select plan_expires_at from profiles where user_id = ${grant.userId}`;
    return { granted: false, until: iso(rows[0]?.plan_expires_at) };
  }
  const rows = await sql<{ plan: string; plan_expires_at: unknown; plan_source: string }>`
    select plan, plan_expires_at, plan_source from profiles where user_id = ${grant.userId}
  `;
  const now = new Date();
  let until: Date;
  const prior = rows[0]?.plan_expires_at ? new Date(String(rows[0].plan_expires_at)) : null;
  // Free days earned from referrals carry over onto any plan bought while they run.
  const referralLeft = rows[0]?.plan_source === "referral" && prior && prior > now ? prior.getTime() - now.getTime() : 0;
  if (grant.until) {
    until = new Date(grant.until.getTime() + GRACE_DAYS * 86_400_000 + referralLeft);
    // Never shorten time already paid for on the same plan.
    if (prior && prior > until && rows[0]?.plan === grant.plan) until = prior;
  } else {
    const term = TERMS.find((t) => t.id === grant.term) ?? TERMS[0];
    // Paying again for the same plan before it runs out adds time on top.
    const base = prior && prior > now && (rows[0]?.plan === grant.plan || referralLeft > 0) ? prior : now;
    until = addMonths(base, term.months);
  }
  await sql`
    update profiles
    set plan = ${grant.plan}, learn_grant = false, plan_expires_at = ${until.toISOString()},
      plan_source = ${grant.provider === "stripe" ? "stripe" : "crypto"}, requested_plan = '', requested_term = ''
    where user_id = ${grant.userId}
  `;
  // A referred friend's first payment earns their inviter plan time.
  const { rewardFirstPayment } = await import("@/lib/referrals.server");
  await rewardFirstPayment(grant.userId, grant.ref, grant.plan, grant.amountUsd);
  return { granted: true, until: until.toISOString() };
}

/** Ends paid access now (subscription deleted, refund). Manual admin grants are left alone. */
export async function endPaidPlan(userId: string) {
  const sql = await getSql();
  await sql`
    update profiles set plan = 'free', plan_expires_at = now()
    where user_id = ${userId} and plan_expires_at is not null
  `;
}

export function planPrice(plan: PlanId, term: TermId) {
  const p = PLANS.find((row) => row.id === plan);
  const t = TERMS.find((row) => row.id === term);
  if (!p || !t) throw new Error("Bad plan");
  return { plan: p, term: t, usd: Math.round(p.monthly * t.months * (1 - t.off) * 100) / 100 };
}

/**
 * Paid time on one plan can't be swapped for another mid-period (it would
 * throw away what they paid). Returns a message when that would happen.
 */
export async function planSwitchBlocked(userId: string, plan: PlanId) {
  const sql = await getSql();
  const rows = await sql<{ plan: string; plan_expires_at: unknown; plan_source: string }>`
    select plan, plan_expires_at, plan_source from profiles where user_id = ${userId}
  `;
  const row = rows[0];
  if (!row?.plan_expires_at || row.plan === plan || row.plan === "free") return "";
  // Free referral days never block buying a plan: they carry over onto it.
  if (row.plan_source === "referral") return "";
  const until = new Date(String(row.plan_expires_at));
  if (until.getTime() <= Date.now()) return "";
  const name = PLANS.find((p) => p.id === row.plan)?.name ?? row.plan;
  return `Your ${name} plan is paid until ${until.toDateString().slice(4)}. You can add more ${name} time now, or pick another plan after it ends.`;
}

function iso(value: unknown) {
  if (!value) return "";
  return value instanceof Date ? value.toISOString() : new Date(String(value)).toISOString();
}
