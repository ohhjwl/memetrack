import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";

/**
 * Admin revenue view. Everything is read from tables the app already writes
 * (user, profiles, payments, crypto_checkouts). Refunds come live from Stripe
 * and the swap fee from the chain, because neither is stored in the database.
 * Server code lives in payments/revenue.server.ts so it never reaches the browser.
 */

export type RevenueRange = "30d" | "90d" | "12m" | "all";

export function isRevenueRange(value: unknown): value is RevenueRange {
  return value === "30d" || value === "90d" || value === "12m" || value === "all";
}

export type RevenueBucket = {
  /** ISO start of the bucket. */
  at: string;
  label: string;
  signups: number;
  card: number;
  sol: number;
  usdc: number;
};

export type PlanTierRow = { plan: string; card: number; crypto: number; manual: number };

export type RefundRow = {
  id: string;
  at: string;
  amountUsd: number;
  status: string;
  who: string;
  reason: string;
};

export type SwapFeeInfo =
  | { state: "off"; reason: string }
  | { state: "error"; wallet: string; account: string; reason: string }
  | {
      state: "missing";
      wallet: string;
      account: string;
    }
  | {
      state: "ready";
      wallet: string;
      account: string;
      /** wSOL sitting in the fee account right now. */
      balanceSol: number;
      /** Successful transactions on the fee account in the range. */
      transactions: number;
      /** Fee deposits found in the range and what they added up to. */
      deposits: number;
      collectedSol: number;
      /** True when the range had more transactions than were read. */
      capped: boolean;
      solUsd: number;
    };

export type Revenue = {
  range: RevenueRange;
  bucket: "day" | "week" | "month";
  since: string;
  buckets: RevenueBucket[];
  totals: {
    users: number;
    signups: number;
    gross: number;
    card: number;
    sol: number;
    usdc: number;
    payments: number;
    payingUsers: number;
    allTimeGross: number;
  };
  plans: PlanTierRow[];
  activePaid: number;
  activeManual: number;
  runRate: number;
  renewingCard: number;
  expiringSoon: number;
  checkouts: { started: number; paid: number; expired: number; open: number };
  recent: {
    ref: string;
    at: string;
    who: string;
    provider: string;
    plan: string;
    term: string;
    amountUsd: number;
    amountNative: string;
    currency: string;
  }[];
  refunds:
    | { state: "off"; reason: string }
    | { state: "error"; reason: string }
    | { state: "ready"; total: number; count: number; capped: boolean; rows: RefundRow[] };
  swapFee: SwapFeeInfo;
};

export const getRevenue = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: { range?: string } | undefined) => ({
    range: isRevenueRange(input?.range) ? input.range : ("30d" as RevenueRange),
  }))
  .handler(async ({ context, data }): Promise<Revenue> => {
    const sql = await getSql();
    const me = await sql<{
      role: string;
    }>`select role from profiles where user_id = ${context.userId}`;
    if (me[0]?.role !== "admin") throw new Error("Forbidden");
    const { buildRevenue } = await import("@/lib/payments/revenue.server");
    return buildRevenue(data.range);
  });
