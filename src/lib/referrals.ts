import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { claimMessage, cleanRefCode, type ReferralStats } from "@/lib/referrals-core";

/**
 * Referral server functions. Database work lives in referrals.server.ts and is
 * imported inside handlers so it never reaches the browser bundle.
 */

export type { ReferralStats } from "@/lib/referrals-core";

/** localStorage key holding an invite code from /r/<code> until the new account claims it. */
export const PENDING_REF_KEY = "mt-ref";

export const getReferrals = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<ReferralStats> => {
    const { referralStats } = await import("@/lib/referrals.server");
    return referralStats(context.userId);
  });

export const claimInvite = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((code: unknown) => cleanRefCode(code))
  .handler(async ({ context, data }) => {
    if (!data) return { status: "invalid" as const, message: claimMessage("invalid", "") };
    const { claimReferral } = await import("@/lib/referrals.server");
    const result = await claimReferral(context.userId, data);
    return { status: result.status, message: claimMessage(result.status, result.inviter) };
  });

/** Public: who an invite code belongs to, for the sign-up page. */
export const lookupInvite = createServerFn({ method: "GET" })
  .validator((code: unknown) => cleanRefCode(code))
  .handler(async ({ data }) => {
    const { inviterName } = await import("@/lib/referrals.server");
    return { name: await inviterName(data) };
  });
