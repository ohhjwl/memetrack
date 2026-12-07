import { createHash } from "node:crypto";
import { getRequest } from "@tanstack/react-start/server";
import { getSql, type Sql } from "@/lib/db";
import { env } from "@/lib/env.server";
import { PLANS, isPlanId, type PlanId } from "@/lib/pricing";
import {
  CLAIM_WINDOW_DAYS,
  REFERRAL_FREE_PLAN,
  SIGNUP_REWARD_DAYS,
  SIGNUP_REWARDS_PER_30D,
  daysToCreditUsd,
  emailIdentity,
  newRefCode,
  signupNote,
  upgradeRewardDays,
  type ClaimStatus,
  type ReferralStats,
} from "@/lib/referrals-core";

/**
 * Referral program, server side. Rewards go through the same profile columns
 * as paid plans (plan, plan_expires_at), so the rest of the app needs no
 * special cases:
 *  - inviter on a live card subscription: a Stripe balance credit that comes
 *    off their next invoice (added days would be lost when Stripe renews);
 *  - inviter on other paid time: the days are added to the end of it;
 *  - inviter on the free plan: the days become plan time (plan_source
 *    'referral'), which a later payment stacks on top of instead of losing.
 */

const DAY_MS = 86_400_000;

function monthlyOf(plan: string) {
  return PLANS.find((p) => p.id === plan)?.monthly ?? 0;
}

function asDate(value: unknown) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

function iso(value: unknown) {
  return asDate(value)?.toISOString() ?? "";
}

/** Hash of the caller's IP, salted with the auth secret so the raw address is never stored. */
function requestIpHash() {
  const request = getRequest();
  const headers = request?.headers;
  const ip = (headers?.get("x-forwarded-for")?.split(",")[0] || headers?.get("x-real-ip") || "").trim();
  if (!ip) return "";
  return createHash("sha256")
    .update(`${env("BETTER_AUTH_SECRET") ?? "memetrack"}|referral|${ip}`)
    .digest("hex")
    .slice(0, 32);
}

/** The caller's invite code, made on first use. */
export async function ensureRefCode(sql: Sql, userId: string) {
  const rows = await sql<{ ref_code: string | null }>`select ref_code from profiles where user_id = ${userId}`;
  if (!rows[0]) throw new Error("Open the desk once first.");
  if (rows[0].ref_code) return rows[0].ref_code;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = newRefCode();
    try {
      const set = await sql<{ ref_code: string }>`
        update profiles set ref_code = ${code} where user_id = ${userId} and ref_code is null returning ref_code
      `;
      if (set[0]) return set[0].ref_code;
      const again = await sql<{ ref_code: string | null }>`select ref_code from profiles where user_id = ${userId}`;
      if (again[0]?.ref_code) return again[0].ref_code;
    } catch {
      // Unique clash with another account's code: try a new one.
    }
  }
  throw new Error("Couldn't make an invite code. Try again.");
}

/** Public name shown on the sign-up page for an invite code. Empty when the code is unknown. */
export async function inviterName(code: string) {
  if (!code) return "";
  const sql = await getSql();
  const rows = await sql<{ display_name: string; handle: string; banned: boolean }>`
    select display_name, handle, banned from profiles where ref_code = ${code}
  `;
  const row = rows[0];
  if (!row || row.banned) return "";
  return row.display_name.trim() || (row.handle ? `@${row.handle}` : "a MemeTrack trader");
}

type Applied = { plan: string; days: number; creditUsd: number; appliedAs: "days" | "credit" | "none" };

/**
 * Gives `days` of plan time to the inviter. `freePlan` is the plan used when
 * they have no paid time running.
 */
async function applyReward(sql: Sql, userId: string, days: number, freePlan: PlanId, reason: string): Promise<Applied> {
  const rows = await sql<{
    plan: string;
    plan_expires_at: unknown;
    plan_source: string;
    role: string;
    learn_grant: boolean;
    stripe_customer_id: string;
    stripe_subscription_id: string;
  }>`
    select plan, plan_expires_at, plan_source, role, learn_grant, stripe_customer_id, stripe_subscription_id
    from profiles where user_id = ${userId}
  `;
  const row = rows[0];
  if (!row || days <= 0) return { plan: "", days: 0, creditUsd: 0, appliedAs: "none" };
  // Admins, Learn grants and manual (no end date) grants already have open access.
  if (row.role === "admin" || row.learn_grant || (row.plan !== "free" && !row.plan_expires_at)) {
    return { plan: row.plan, days, creditUsd: 0, appliedAs: "none" };
  }
  const until = asDate(row.plan_expires_at);
  const live = Boolean(until && until.getTime() > Date.now() && row.plan !== "free" && isPlanId(row.plan));

  if (live && row.stripe_subscription_id && row.stripe_customer_id) {
    const credit = daysToCreditUsd(days, monthlyOf(row.plan));
    try {
      const { stripe } = await import("@/lib/payments/stripe.server");
      await stripe("POST", `customers/${encodeURIComponent(row.stripe_customer_id)}/balance_transactions`, {
        amount: -Math.round(credit * 100),
        currency: "usd",
        description: `MemeTrack ${reason}`,
      });
      return { plan: row.plan, days, creditUsd: credit, appliedAs: "credit" };
    } catch (err) {
      console.error("[referrals] stripe credit failed, adding days instead", err);
    }
  }

  if (live && until) {
    const next = new Date(until.getTime() + days * DAY_MS);
    await sql`update profiles set plan_expires_at = ${next.toISOString()} where user_id = ${userId}`;
    return { plan: row.plan, days, creditUsd: 0, appliedAs: "days" };
  }

  const next = new Date(Date.now() + days * DAY_MS);
  await sql`
    update profiles set plan = ${freePlan}, plan_expires_at = ${next.toISOString()}, plan_source = 'referral'
    where user_id = ${userId}
  `;
  return { plan: freePlan, days, creditUsd: 0, appliedAs: "days" };
}

/**
 * Earned plan days (contest prizes), through the same path as referral
 * rewards: a Stripe credit for card subscribers, extra days on running paid
 * time, otherwise Desk days that a later payment stacks on top of.
 */
export function grantPlanDays(sql: Sql, userId: string, days: number, reason: string) {
  return applyReward(sql, userId, days, REFERRAL_FREE_PLAN, reason);
}

/** Records a reward once (by id) and applies it. Returns false when it was already given. */
async function giveReward(
  sql: Sql,
  input: { kind: "signup" | "upgrade"; referrerId: string; refereeId: string; days: number; freePlan: PlanId; reason: string },
) {
  const id = `${input.kind}:${input.refereeId}`;
  const inserted = await sql<{ id: string }>`
    insert into referral_rewards (id, referrer_id, referee_id, kind)
    values (${id}, ${input.referrerId}, ${input.refereeId}, ${input.kind})
    on conflict (id) do nothing returning id
  `;
  if (!inserted[0]) return false;
  const applied = await applyReward(sql, input.referrerId, input.days, input.freePlan, input.reason);
  await sql`
    update referral_rewards
    set plan = ${applied.plan}, days = ${applied.days}, credit_usd = ${applied.creditUsd}, applied_as = ${applied.appliedAs}
    where id = ${id}
  `;
  return true;
}

/** Ties a new account to an invite code and pays the signup reward when the rules allow. */
export async function claimReferral(refereeId: string, code: string): Promise<{ status: ClaimStatus; inviter: string }> {
  const sql = await getSql();
  const inviters = await sql<{ user_id: string; banned: boolean; display_name: string; handle: string; email: string }>`
    select p.user_id, p.banned, p.display_name, p.handle, u.email
    from profiles p join "user" u on u.id = p.user_id
    where p.ref_code = ${code}
  `;
  const inviter = inviters[0];
  if (!inviter) return { status: "invalid", inviter: "" };
  const name = inviter.display_name.trim() || `@${inviter.handle}`;
  if (inviter.banned) return { status: "banned", inviter: "" };
  if (inviter.user_id === refereeId) return { status: "self", inviter: name };

  const me = await sql<{ email: string; created_at: unknown; banned: boolean | null }>`
    select u.email, u."createdAt" as created_at, p.banned
    from "user" u left join profiles p on p.user_id = u.id
    where u.id = ${refereeId}
  `;
  const self = me[0];
  if (!self) return { status: "invalid", inviter: "" };
  if (emailIdentity(self.email) === emailIdentity(inviter.email)) return { status: "self", inviter: name };
  const created = asDate(self.created_at);
  if (!created || Date.now() - created.getTime() > CLAIM_WINDOW_DAYS * DAY_MS) return { status: "too_old", inviter: name };
  const paid = await sql<{ n: number }>`select count(*)::int as n from payments where user_id = ${refereeId}`;
  if ((paid[0]?.n ?? 0) > 0) return { status: "paid_before", inviter: name };

  const ipHash = requestIpHash();
  const inserted = await sql<{ referee_id: string }>`
    insert into referrals (referee_id, referrer_id, code, ip_hash)
    values (${refereeId}, ${inviter.user_id}, ${code}, ${ipHash})
    on conflict (referee_id) do nothing returning referee_id
  `;
  if (!inserted[0]) return { status: "already", inviter: name };

  let signupStatus = "rewarded";
  if (self.banned) {
    signupStatus = "banned";
  } else {
    const sameIp = ipHash
      ? await sql<{ n: number }>`
          select count(*)::int as n from referrals
          where referrer_id = ${inviter.user_id} and ip_hash = ${ipHash} and referee_id <> ${refereeId}
        `
      : [{ n: 0 }];
    const recent = await sql<{ n: number }>`
      select count(*)::int as n from referral_rewards
      where referrer_id = ${inviter.user_id} and kind = 'signup' and reversed_at is null and created_at > now() - interval '30 days'
    `;
    if ((sameIp[0]?.n ?? 0) > 0) signupStatus = "same_device";
    else if ((recent[0]?.n ?? 0) >= SIGNUP_REWARDS_PER_30D) signupStatus = "capped";
  }
  if (signupStatus === "rewarded") {
    await giveReward(sql, {
      kind: "signup",
      referrerId: inviter.user_id,
      refereeId,
      days: SIGNUP_REWARD_DAYS,
      freePlan: REFERRAL_FREE_PLAN,
      reason: "referral: a friend joined",
    });
  }
  await sql`update referrals set signup_status = ${signupStatus} where referee_id = ${refereeId}`;
  const { forgetInvites } = await import("@/lib/invites.server");
  forgetInvites();
  return { status: "claimed", inviter: name };
}

/**
 * Called once a payment has been recorded. Only a referred account's first
 * payment pays the inviter, and only once (the reward id is unique).
 * Never throws: a referral problem must not fail a payment.
 */
export async function rewardFirstPayment(payerId: string, paymentRef: string, plan: PlanId, amountUsd: number) {
  try {
    const sql = await getSql();
    const rows = await sql<{ referrer_id: string; upgraded_at: unknown }>`
      select referrer_id, upgraded_at from referrals where referee_id = ${payerId}
    `;
    const ref = rows[0];
    if (!ref || ref.upgraded_at) return;
    await sql`
      update referrals set upgraded_at = now(), upgrade_ref = ${paymentRef}, upgrade_usd = ${amountUsd}
      where referee_id = ${payerId} and upgraded_at is null
    `;
    const inviter = await sql<{ banned: boolean; plan: string; plan_expires_at: unknown }>`
      select banned, plan, plan_expires_at from profiles where user_id = ${ref.referrer_id}
    `;
    const row = inviter[0];
    if (!row || row.banned) return;
    const until = asDate(row.plan_expires_at);
    const ownPlan = row.plan !== "free" && isPlanId(row.plan) && (!until || until.getTime() > Date.now()) ? row.plan : plan;
    const days = upgradeRewardDays(amountUsd, monthlyOf(ownPlan));
    if (days <= 0) return;
    await giveReward(sql, {
      kind: "upgrade",
      referrerId: ref.referrer_id,
      refereeId: payerId,
      days,
      freePlan: plan,
      reason: "referral: a friend upgraded",
    });
  } catch (err) {
    console.error("[referrals] upgrade reward failed", err);
  }
}

/** A full refund of the friend's payment takes the inviter's upgrade reward back. */
export async function reverseUpgradeReward(payerId: string) {
  try {
    const sql = await getSql();
    const rows = await sql<{ id: string; referrer_id: string; days: number; credit_usd: string | number; applied_as: string }>`
      update referral_rewards set reversed_at = now()
      where id = ${`upgrade:${payerId}`} and reversed_at is null
      returning id, referrer_id, days, credit_usd, applied_as
    `;
    const reward = rows[0];
    if (!reward) return;
    if (reward.applied_as === "days" && reward.days > 0) {
      await sql`
        update profiles
        set plan_expires_at = greatest(now(), plan_expires_at - (${reward.days}::int * interval '1 day'))
        where user_id = ${reward.referrer_id} and plan_expires_at is not null
      `;
    } else if (reward.applied_as === "credit" && Number(reward.credit_usd) > 0) {
      const prof = await sql<{ stripe_customer_id: string }>`select stripe_customer_id from profiles where user_id = ${reward.referrer_id}`;
      const customer = prof[0]?.stripe_customer_id;
      if (customer) {
        const { stripe } = await import("@/lib/payments/stripe.server");
        await stripe("POST", `customers/${encodeURIComponent(customer)}/balance_transactions`, {
          amount: Math.round(Number(reward.credit_usd) * 100),
          currency: "usd",
          description: "MemeTrack referral: friend's payment refunded",
        });
      }
    }
  } catch (err) {
    console.error("[referrals] reversing reward failed", err);
  }
}

export async function referralStats(userId: string): Promise<ReferralStats> {
  const sql = await getSql();
  const code = await ensureRefCode(sql, userId);
  const friends = await sql<{
    referee_id: string;
    display_name: string | null;
    handle: string | null;
    created_at: unknown;
    upgraded_at: unknown;
    signup_status: string;
  }>`
    select r.referee_id, p.display_name, p.handle, r.created_at, r.upgraded_at, r.signup_status
    from referrals r left join profiles p on p.user_id = r.referee_id
    where r.referrer_id = ${userId}
    order by r.created_at desc
    limit 200
  `;
  const rewards = await sql<{ referee_id: string; days: number; credit_usd: string | number; kind: string; created_at: unknown; reversed_at: unknown }>`
    select referee_id, days, credit_usd, kind, created_at, reversed_at from referral_rewards where referrer_id = ${userId}
  `;
  const { activeFriendIds, inviteVisits } = await import("@/lib/invites.server");
  const [activeIds, visits] = await Promise.all([
    activeFriendIds(sql, userId).catch(() => new Set<string>()),
    inviteVisits(sql, code).catch(() => ({ visits: 0, visits30d: 0 })),
  ]);
  const live = rewards.filter((r) => !r.reversed_at);
  const per = new Map<string, { days: number; credit: number }>();
  for (const r of live) {
    const cur = per.get(r.referee_id) ?? { days: 0, credit: 0 };
    cur.days += Number(r.days) || 0;
    cur.credit += Number(r.credit_usd) || 0;
    per.set(r.referee_id, cur);
  }
  const monthAgo = Date.now() - 30 * DAY_MS;
  const recentSignups = live.filter((r) => r.kind === "signup" && (asDate(r.created_at)?.getTime() ?? 0) > monthAgo).length;
  return {
    code,
    invited: friends.length,
    upgraded: friends.filter((f) => f.upgraded_at).length,
    daysEarned: live.reduce((sum, r) => sum + (Number(r.days) || 0), 0),
    creditUsd: Math.round(live.reduce((sum, r) => sum + (Number(r.credit_usd) || 0), 0) * 100) / 100,
    signupRewardsLeft: Math.max(0, SIGNUP_REWARDS_PER_30D - recentSignups),
    visits: visits.visits,
    visits30d: visits.visits30d,
    active: activeIds.size,
    friends: friends.slice(0, 20).map((f) => {
      const got = per.get(f.referee_id) ?? { days: 0, credit: 0 };
      return {
        name: (f.display_name ?? "").trim() || (f.handle ? `@${f.handle}` : "Trader"),
        joinedAt: iso(f.created_at),
        upgraded: Boolean(f.upgraded_at),
        days: got.days,
        creditUsd: Math.round(got.credit * 100) / 100,
        note: signupNote(f.signup_status),
        active: activeIds.has(f.referee_id),
      };
    }),
  };
}
