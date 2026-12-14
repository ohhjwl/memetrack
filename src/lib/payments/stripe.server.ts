import { createHmac, timingSafeEqual } from "node:crypto";
import { getRequest } from "@tanstack/react-start/server";
import { env } from "@/lib/env.server";
import { getSql } from "@/lib/db";
import { isPlanId, isTermId, type PlanId, type TermId } from "@/lib/pricing";
import { endPaidPlan, grantPaidPlan, planPrice } from "./grant.server";

/**
 * Stripe over plain fetch (no SDK, so no new dependency). Needs two server
 * env vars in Vercel: STRIPE_SECRET_KEY (sk_live_… / sk_test_…) and
 * STRIPE_WEBHOOK_SECRET (whsec_…). Prices are built inline from PLANS, so
 * nothing has to be created in the Stripe dashboard first.
 */

type Json = Record<string, unknown>;

export function stripeReady() {
  return Boolean(env("STRIPE_SECRET_KEY"));
}

function form(data: Record<string, string | number | undefined>) {
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(data)) if (value !== undefined && value !== "") body.append(key, String(value));
  return body;
}

export async function stripe(method: "GET" | "POST" | "DELETE", path: string, data?: Record<string, string | number | undefined>): Promise<Json> {
  const key = env("STRIPE_SECRET_KEY");
  if (!key) throw new Error("Card payments are not set up yet.");
  // STRIPE_API_BASE is only for local tests against a mock; leave it unset in Vercel.
  const url = new URL(`${env("STRIPE_API_BASE") || "https://api.stripe.com"}/v1/${path}`);
  if (method === "GET" && data) url.search = form(data).toString();
  const res = await fetch(url, {
    method,
    headers: {
      authorization: `Bearer ${key}`,
      ...(method === "POST" ? { "content-type": "application/x-www-form-urlencoded" } : {}),
    },
    body: method === "POST" && data ? form(data) : undefined,
  });
  const body = (await res.json().catch(() => ({}))) as Json;
  if (!res.ok) {
    const message = (body.error as Json | undefined)?.message;
    console.error("[stripe]", path, res.status, message);
    throw new Error("Stripe did not accept that request.");
  }
  return body;
}

export function siteOrigin() {
  const configured = env("BETTER_AUTH_URL") || env("SITE_URL");
  if (configured) return configured.replace(/\/+$/, "");
  const request = getRequest();
  if (request) return new URL(request.url).origin;
  return "https://www.memetrack.lol";
}

export async function createCheckout(input: { userId: string; email: string; plan: PlanId; term: TermId; origin: string }) {
  const { plan, term, usd } = planPrice(input.plan, input.term);
  const sql = await getSql();
  const rows = await sql<{ stripe_customer_id: string; stripe_subscription_id: string; plan_expires_at: unknown }>`
    select stripe_customer_id, stripe_subscription_id, plan_expires_at from profiles where user_id = ${input.userId}
  `;
  const row = rows[0];
  const meta = { userId: input.userId, plan: input.plan, term: input.term };
  const session = await stripe("POST", "checkout/sessions", {
    mode: "subscription",
    client_reference_id: input.userId,
    customer: row?.stripe_customer_id || undefined,
    customer_email: row?.stripe_customer_id ? undefined : input.email || undefined,
    "line_items[0][quantity]": 1,
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": Math.round(usd * 100),
    "line_items[0][price_data][recurring][interval]": "month",
    "line_items[0][price_data][recurring][interval_count]": term.months,
    "line_items[0][price_data][product_data][name]": `MemeTrack ${plan.name} · ${term.label}`,
    "metadata[userId]": meta.userId,
    "metadata[plan]": meta.plan,
    "metadata[term]": meta.term,
    "subscription_data[metadata][userId]": meta.userId,
    "subscription_data[metadata][plan]": meta.plan,
    "subscription_data[metadata][term]": meta.term,
    allow_promotion_codes: "true",
    success_url: `${input.origin}/pricing?paid=card&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${input.origin}/pricing?canceled=1`,
  });
  return String(session.url ?? "");
}

export async function createPortal(userId: string, origin: string) {
  const sql = await getSql();
  const rows = await sql<{ stripe_customer_id: string }>`select stripe_customer_id from profiles where user_id = ${userId}`;
  const customer = rows[0]?.stripe_customer_id;
  if (!customer) throw new Error("No card subscription on this account.");
  const portal = await stripe("POST", "billing_portal/sessions", { customer, return_url: `${origin}/pricing` });
  return String(portal.url ?? "");
}

/** Verifies the Stripe-Signature header (HMAC-SHA256 over "t.payload", 5 minute tolerance). */
export function verifySignature(payload: string, header: string | null, secret: string, now = Date.now()) {
  if (!header) return false;
  const parts = header.split(",").map((part) => part.split("="));
  const t = parts.find(([k]) => k === "t")?.[1];
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v ?? "");
  if (!t || sigs.length === 0) return false;
  if (Math.abs(now / 1000 - Number(t)) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex");
  const a = Buffer.from(expected, "hex");
  return sigs.some((sig) => {
    const b = Buffer.from(sig, "hex");
    return b.length === a.length && timingSafeEqual(a, b);
  });
}

function periodEnd(sub: Json): Date | null {
  // Newer API versions keep the period on each item; older ones on the subscription.
  const items = ((sub.items as Json | undefined)?.data as Json[] | undefined) ?? [];
  const end = Number(sub.current_period_end ?? items[0]?.current_period_end ?? 0);
  return end > 0 ? new Date(end * 1000) : null;
}

function metaOf(obj: Json) {
  const meta = (obj.metadata as Record<string, string> | undefined) ?? {};
  const plan = meta.plan ?? "";
  const term = meta.term ?? "";
  if (!meta.userId || !isPlanId(plan) || plan === "free" || !isTermId(term)) return null;
  return { userId: meta.userId, plan, term };
}

/** Grants the current period of a subscription. Safe to call repeatedly with the same ref. */
async function grantFromSubscription(subId: string, ref: string, amountUsd: number) {
  const sub = await stripe("GET", `subscriptions/${subId}`);
  const meta = metaOf(sub);
  if (!meta) return { granted: false, reason: "subscription has no MemeTrack metadata" };
  const status = String(sub.status ?? "");
  if (status !== "active" && status !== "trialing") return { granted: false, reason: `subscription is ${status}` };
  const sql = await getSql();
  await sql`
    update profiles set stripe_customer_id = ${String(sub.customer ?? "")}, stripe_subscription_id = ${subId}
    where user_id = ${meta.userId}
  `;
  const until = periodEnd(sub) ?? undefined;
  const result = await grantPaidPlan({ ref, userId: meta.userId, provider: "stripe", plan: meta.plan, term: meta.term, amountUsd, until });
  return { ...result, userId: meta.userId };
}

/** Return-page check, so the plan shows up even if the webhook is slow or not set up yet. */
export async function confirmCheckout(sessionId: string, userId: string) {
  const session = await stripe("GET", `checkout/sessions/${encodeURIComponent(sessionId)}`);
  if (session.client_reference_id !== userId) throw new Error("That checkout belongs to another account.");
  if (session.payment_status !== "paid" && session.status !== "complete") return { granted: false, pending: true };
  const subId = String(session.subscription ?? "");
  if (!subId) return { granted: false, pending: true };
  const invoiceId = String(session.invoice ?? "") || `cs:${session.id}`;
  return grantFromSubscription(subId, invoiceId, Number(session.amount_total ?? 0) / 100);
}

function invoiceSubscription(invoice: Json) {
  const parent = invoice.parent as Json | undefined;
  const details = parent?.subscription_details as Json | undefined;
  return String(invoice.subscription ?? details?.subscription ?? "");
}

/** Handles one verified webhook event. Returns a short note for the logs. */
export async function handleEvent(event: Json): Promise<string> {
  const type = String(event.type ?? "");
  const obj = ((event.data as Json | undefined)?.object as Json | undefined) ?? {};
  if (type === "checkout.session.completed") {
    if (obj.mode !== "subscription" || !obj.subscription) return "ignored non-subscription checkout";
    const ref = String(obj.invoice ?? "") || `cs:${obj.id}`;
    await grantFromSubscription(String(obj.subscription), ref, Number(obj.amount_total ?? 0) / 100);
    return "granted from checkout";
  }
  if (type === "invoice.paid" || type === "invoice.payment_succeeded") {
    const subId = invoiceSubscription(obj);
    if (!subId) return "invoice without subscription";
    await grantFromSubscription(subId, String(obj.id), Number(obj.amount_paid ?? 0) / 100);
    return "granted from invoice";
  }
  if (type === "customer.subscription.deleted") {
    const meta = metaOf(obj);
    if (!meta) return "deleted subscription without metadata";
    const sql = await getSql();
    const rows = await sql<{ stripe_subscription_id: string }>`
      select stripe_subscription_id from profiles where user_id = ${meta.userId}
    `;
    // Only end access if this is still the subscription on file (not an older one).
    if (rows[0]?.stripe_subscription_id === String(obj.id)) {
      await endPaidPlan(meta.userId);
      await sql`update profiles set stripe_subscription_id = '' where user_id = ${meta.userId}`;
    }
    return "ended plan";
  }
  if (type === "charge.refunded") {
    // A full refund on a subscription charge ends access now. Partial refunds keep it.
    if (obj.refunded !== true) return "partial refund kept";
    const customer = String(obj.customer ?? "");
    if (!customer) return "refund without customer";
    const sql = await getSql();
    const rows = await sql<{ user_id: string }>`select user_id from profiles where stripe_customer_id = ${customer}`;
    if (rows[0]) {
      await endPaidPlan(rows[0].user_id);
      // Refunded friends don't keep earning their inviter a reward.
      const { reverseUpgradeReward } = await import("@/lib/referrals.server");
      await reverseUpgradeReward(rows[0].user_id);
    }
    return "ended plan after refund";
  }
  return `ignored ${type}`;
}
